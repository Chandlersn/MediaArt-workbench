"""Per-project stage schedules, attendance, scores and transactional promotions."""
from datetime import date, datetime, timezone
import hashlib
import json
from uuid import uuid4

from server.database.store import data_store
from server.database.stages import decode_stages, general_stages, stage_key, valid_stage
from server.resources.http import _json_body, _ok, _qp
from server.utils.permissions import has_permission


class EventError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def can_view_events(role):
    return all(has_permission(role, module, 'view') for module in ('projects', 'players', 'organizations'))


def _check(condition, message, status=400):
    if not condition:
        raise EventError(message, status)


def _text(data, key, limit=200):
    value = data.get(key)
    _check(isinstance(value, str) and 0 < len(value.strip()) <= limit, '缺少必要字段或字段过长')
    return value.strip()


def _number(data, key, low, high):
    value = data.get(key)
    _check(type(value) is int and low <= value <= high, '时长、间隔或成绩超出有效范围')
    return value


def _overview(conn, program=False):
    # A historical schedule remains accessible after a project is archived or removed.
    defaults = general_stages(data_store.db)
    projects = {r['id']: {'id': r['id'], 'name': r['name'], 'startDate': r['startDate'],
                          'stageNames': decode_stages(r['stage_names']), 'stages': []} for r in conn.execute("""
        SELECT id,name,COALESCE(start_date,'') AS startDate,stage_names FROM projects
        ORDER BY start_date DESC, created_at DESC, id""")}
    stages = {}
    for row in conn.execute("""SELECT project_id,COALESCE(stage,'') AS stage,COUNT(*) AS n FROM players
                               WHERE project_id IS NOT NULL AND (? OR trim(stage)!='')
                               GROUP BY project_id,COALESCE(stage,'')""", (program,)):
        if row['project_id'] in projects:
            stages[(row['project_id'], row['stage'])] = {'name': row['stage'], 'count': row['n']}
    for row in conn.execute('SELECT * FROM event_runs ORDER BY starts_at'):
        pid, stage = row['project_id'], row['stage']
        projects.setdefault(pid, {'id': pid, 'name': row['project_name'], 'removed': True, 'stages': []})
        item = stages.setdefault((pid, stage), {'name': stage, 'count': 0})
        item['startsAt'] = row['starts_at']
    for (pid, _), info in stages.items():
        projects[pid]['stages'].append(info)
    for project in projects.values():
        order = {name: i for i, name in enumerate(project.get('stageNames') or defaults)}
        project['stages'].sort(key=lambda item: order.get(item['name'], len(order)))
    return {'projects': list(projects.values()), 'stageNames': defaults, 'today': date.today().isoformat()}


def _player_records(conn, player_id):
    rows = conn.execute("""
        SELECT r.project_id AS projectId, r.project_name AS projectName, r.stage, r.venue, r.starts_at AS startsAt,
               r.slot_minutes AS slotMinutes, r.break_every AS breakEvery, r.break_minutes AS breakMinutes,
               e.position, e.attendance, e.score, e.advanced_to AS advancedTo
        FROM event_entries e JOIN event_runs r ON e.run_id=r.id
        WHERE e.player_id=? ORDER BY r.starts_at DESC, r.id
    """, (player_id,))
    return {'records': [dict(row) for row in rows]}


def _roster(conn, project, stage):
    rows = [dict(r) for r in conn.execute("""
        SELECT p.id AS playerId, p.name, COALESCE(p.category,'') AS category,
               COALESCE(p.level,'') AS level, COALESCE(p.org_id,'') AS orgId,
               COALESCE(o.name,'') AS orgName
        FROM players p LEFT JOIN organizations o ON o.id=p.org_id
        WHERE p.project_id=? AND (p.stage=? OR (?='' AND p.stage IS NULL)) ORDER BY p.id""", (project, stage, stage))]
    revision = hashlib.sha256(json.dumps(rows, ensure_ascii=False).encode()).hexdigest()
    return rows, revision


def _entry_version(row):
    # Include identity and placement as well as attendance and score. Reassigning
    # a registration must invalidate drafts, even when its score is unchanged.
    values = [row[key] for key in ('run_id', 'id', 'player_id', 'position', 'name', 'org_id', 'org_name',
                                   'category', 'level', 'attendance', 'checked_at', 'score', 'advanced_to')]
    return hashlib.sha256(json.dumps(values, ensure_ascii=False).encode()).hexdigest()


def _detail(conn, project, stage):
    roster, revision = _roster(conn, project, stage)
    row = conn.execute('SELECT * FROM event_runs WHERE project_id=? AND stage=?', (project, stage)).fetchone()
    result = {'roster': roster, 'rosterRevision': revision, 'run': None, 'entries': []}
    if row:
        run = data_store.event_runs._convert_from_db(dict(row))
        result['run'] = run
        entries = result['entries']
        result['entryVersions'] = {}
        current = {p['playerId']: p for p in roster}
        for r in conn.execute('SELECT * FROM event_entries WHERE run_id=? ORDER BY position', (run['id'],)):
            result['entryVersions'][r['id']] = _entry_version(r)
            entry = data_store.event_entries._convert_from_db(dict(r))
            player = current.get(entry['playerId'])
            entry['changed'] = not entry['advancedTo'] and (
                not player or any(player[key] != entry[key] for key in ('name', 'category', 'level', 'orgId')))
            entry.pop('historyRevision', None)
            entries.append(entry)
    return result


_PROGRAM_FIELDS = frozenset(('节目名称', '节目名', '曲目', '表演曲目', '舞台提示', '舞台备注', '参赛组别', '组别'))


def _fields(raw, kind=dict):
    try:
        value = json.loads(raw or '{}')
    except (ValueError, TypeError):
        return kind()
    return value if isinstance(value, kind) else kind()


def _program_players(conn, project, stage, run):
    """Fetch current registrations and same-project alumni in this run only."""
    rows = conn.execute("""
        SELECT p.id,p.name,p.category,p.level,p.org_id,p.stage,p.custom_fields,p.extra_fields
        FROM players p WHERE p.project_id=? AND
          (p.stage=? OR (?='' AND p.stage IS NULL) OR
           p.id IN (SELECT player_id FROM event_entries WHERE run_id=?))
        ORDER BY p.id""", (project, stage, stage, (run or {}).get('id')))
    players = []
    for row in rows:
        fields = _fields(row['custom_fields'])
        registration = {k: fields[k] for k in ('workName', 'instructor') if isinstance(fields.get(k), str)}
        if fields.get('registrationScope') is not None:
            scope = fields['registrationScope']
            registration['registrationScope'] = {
                k: scope.get(k) for k in ('projectId', 'stage') if isinstance(scope.get(k), str)
            } if isinstance(scope, dict) else {}
        players.append({
            'id': row['id'], 'projectId': project, 'name': row['name'], 'stage': row['stage'] or '',
            'category': row['category'] or '', 'level': row['level'] or '', 'orgId': row['org_id'] or '',
            'customFields': registration,
            'extraFields': [{'name': f['name'], 'value': f.get('value'), 'type': f.get('type')}
                            for f in _fields(row['extra_fields'], list)
                            if isinstance(f, dict) and isinstance(f.get('name'), str)
                            and f['name'] in _PROGRAM_FIELDS]
        })
    return players


def _run(conn, data, *, check_entries=False):
    run = conn.execute('SELECT * FROM event_runs WHERE id=?', (_text(data, 'runId'),)).fetchone()
    if check_entries:
        _text(data, 'revision')
    _check(run and (check_entries or data.get('revision') == run['revision'])
           and data.get('projectId', run['project_id']) == run['project_id']
           and data.get('stage', run['stage']) == run['stage'], '场次已变化，请刷新后重新核对', 409)
    return run


def _plan(conn, data, revision, append):
    project, stage = _text(data, 'projectId'), _text(data, 'stage')
    project_row = conn.execute('SELECT name FROM projects WHERE id=?', (project,)).fetchone()
    _check(project_row, '项目已移除，无法继续编排', 409)
    roster, version = _roster(conn, project, stage)
    _check(data.get('rosterRevision') == version, '报名名单已变化，请刷新后重新编排', 409)
    players = {p['playerId']: p for p in roster}
    previous = conn.execute('SELECT id FROM event_runs WHERE project_id=? AND stage=?', (project, stage)).fetchone()
    offset = 0
    if previous:
        run_id = previous['id']
        _check(_run(conn, data)['id'] == run_id, '该赛段已有场次，请刷新', 409)
        if append:
            for item in conn.execute('SELECT player_id, position FROM event_entries WHERE run_id=?', (run_id,)):
                players.pop(item['player_id'], None)
                offset = max(offset, item['position'])
        else:
            started = conn.execute("""SELECT 1 FROM event_entries WHERE run_id=? AND attendance!='pending'
                                      LIMIT 1""", (run_id,)).fetchone()
            _check(not started, '已有现场记录，只能追加新报名选手', 409)
    else:
        _check(not append and not data.get('runId'), '场次不存在，请刷新', 409)
        run_id = uuid4().hex
    order = data.get('order')
    _check(isinstance(order, list) and order and len(order) == len(players)
           and all(isinstance(pid, str) for pid in order) and set(order) == players.keys(),
           '出场顺序与待编排的名单不一致，请重新核对')
    if not append:
        start = _text(data, 'startsAt')
        try:
            _check(datetime.strptime(start, '%Y-%m-%dT%H:%M').isoformat(timespec='minutes') == start, '开场时间无效')
        except ValueError as exc:
            raise EventError('开场时间无效') from exc
        venue = _text(data, 'venue', 100)
        mode = data.get('groupMode')
        _check(mode in ('all', 'category', 'categoryLevel'), '分组方式无效')
        slot = _number(data, 'slotMinutes', 1, 240)
        every = _number(data, 'breakEvery', 0, 10000)
        rest = _number(data, 'breakMinutes', 0, 240)
        if previous:
            conn.execute('DELETE FROM event_entries WHERE run_id=?', (run_id,))
            conn.execute('DELETE FROM event_runs WHERE id=?', (run_id,))
        conn.execute("""INSERT INTO event_runs
            (id,project_id,project_name,stage,venue,starts_at,slot_minutes,break_every,break_minutes,group_mode,revision)
            VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                     (run_id, project, project_row['name'], stage, venue, start, slot, every, rest, mode, revision))
    else:
        conn.execute('UPDATE event_runs SET revision=? WHERE id=?', (revision, run_id))
    conn.executemany("""INSERT INTO event_entries
        (id,run_id,player_id,position,name,org_id,org_name,category,level) VALUES (?,?,?,?,?,?,?,?,?)""",
                     ((uuid4().hex, run_id, pid, i, players[pid]['name'], players[pid]['orgId'],
                       players[pid]['orgName'], players[pid]['category'], players[pid]['level'])
                      for i, pid in enumerate(order, offset + 1)))
    return {'runId': run_id, 'count': len(order)}


def _ids(values):
    _check(isinstance(values, list) and values and all(isinstance(v, str) and v for v in values)
           and len(values) == len(set(values)), '请核对勾选的选手')
    return values


def _participant(conn, run, entry_id):
    row = conn.execute("""SELECT e.*, p.stage_history FROM event_entries e
        JOIN players p ON p.id=e.player_id AND p.name=e.name AND COALESCE(p.org_id,'')=e.org_id
            AND COALESCE(p.category,'')=e.category AND COALESCE(p.level,'')=e.level
        WHERE e.id=? AND e.run_id=? AND p.project_id=? AND p.stage=?""",
                       (entry_id, run['id'], run['project_id'], run['stage'])).fetchone()
    _check(row and not row['advanced_to'], '选手已晋级或报名已变更。请刷新赛事现场，点击「核对报名」处理。', 409)
    return row


def _checked_entries(conn, run, data, ids):
    versions = data.get('entryVersions')
    if 'entryVersions' in data:
        _check(isinstance(versions, dict) and versions.keys() == set(ids), '请提供所选出场记录的完整版本')
    for key in ids:
        row = _participant(conn, run, key)
        if versions is not None:
            _check(versions[key] == _entry_version(row),
                   f"{row['position']:03d} 号记录已变化，本次未保存，请核对最新记录", 409)
        yield row


def _attendance(conn, run, data):
    ids = _ids(data.get('ids'))
    state = data.get('attendance')
    _check(state in ('pending', 'present', 'absent'), '签到状态无效')
    now = datetime.now().isoformat(timespec='seconds') if state == 'present' else ''
    versions = {}
    for row in _checked_entries(conn, run, data, ids):
        _check(row['score'] is None, '已有成绩，请先清空成绩再变更签到状态', 409)
        _check(row['attendance'] != state, '签到状态未变化，请刷新后核对', 409)
        _check(len(ids) == 1 or row['attendance'] == 'pending', '批量操作仅限待签到选手', 409)
        conn.execute('UPDATE event_entries SET attendance=?, checked_at=? WHERE id=?', (state, now, row['id']))
        versions[row['id']] = _entry_version(dict(row, attendance=state, checked_at=now))
    return {'checkedAt': now, 'count': len(ids), 'entryVersions': versions}


def _scores(conn, run, data, ctx):
    changes = data.get('changes')
    _check(isinstance(changes, list) and all(isinstance(item, dict) for item in changes), '成绩格式无效')
    ids = _ids([item.get('id') for item in changes])
    versions, corrections = {}, []
    for row, item in zip(_checked_entries(conn, run, data, ids), changes):
        _check(row['attendance'] == 'present', '仅已签到的选手可以录入成绩', 409)
        _check('score' in item, '缺少成绩')
        # One unit is 0.01 point. Zero is a score, NULL is an explicit correction.
        if item['score'] is not None:
            _number(item, 'score', 0, 10000)
        versions[row['id']] = _entry_version(dict(row, score=item['score']))
        if row['score'] is not None and row['score'] != item['score']:
            value = '清空' if item['score'] is None else f"{item['score'] / 100:.2f}"
            corrections.append((row['id'], f"更正成绩 · {run['project_name']} · {run['stage']} · {row['position']:03d} 号 "
                                f"{row['score'] / 100:.2f} → {value}"))
    # Older clients have no review UI and still require the exact run revision.
    if data['action'] == 'scorePreview' or 'entryVersions' in data or 'impactVersion' in data:
        from server.resources.issued_review import score_impacts
        impacts = score_impacts(conn, run, changes)
        fingerprint = json.dumps([run['id'], versions, impacts], sort_keys=True, ensure_ascii=False)
        token = hashlib.sha256(fingerprint.encode()).hexdigest()
        if data['action'] == 'scorePreview':
            return {'impacts': impacts, 'impactVersion': token}
        if impacts or 'impactVersion' in data:
            _check(data.get('impactVersion') == token, '制证影响已变化，本次未保存，请重新核对后保存成绩', 409)
    conn.executemany('UPDATE event_entries SET score=? WHERE id=?',
                     ((item['score'], item['id']) for item in changes))
    if corrections:
        user = ctx['user']
        now = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
        conn.executemany("""INSERT INTO audit_logs
            (id,user_id,username,action,resource_type,resource_id,details,ip_address,created_at)
            VALUES (?,?,?,'correct_event_score','update',?,?,?,?)""",
            ((uuid4().hex, user.get('user_id') or user.get('id'), user.get('username'), key, note,
              ctx.get('client_address', ('',))[0], now) for key, note in corrections))
    return {'count': len(changes), 'entryVersions': versions}


def _history(value):
    try:
        history = json.loads(value) if value else []
    except (ValueError, TypeError):
        history = None
    _check(isinstance(history, list) and all(isinstance(h, dict) for h in history), '选手的晋级历史有误，请先核对', 409)
    return history


def _history_revision(history):
    return hashlib.sha256(json.dumps(history, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def _change_stage(conn, player_id, stage, history):
    conn.execute('UPDATE players SET stage=?, stage_history=?, updated_at=CURRENT_TIMESTAMP WHERE id=?',
                 (stage, json.dumps(history, ensure_ascii=False), player_id))


def _advance(conn, run, data):
    ids = _ids(data.get('ids'))
    target = _text(data, 'nextStage', 50)
    _check(valid_stage(target) and stage_key(target) != stage_key(run['stage']), '目标赛段无效')
    batch = uuid4().hex
    today = date.today().isoformat()
    for key in ids:
        row = _participant(conn, run, key)
        _check(row['attendance'] == 'present' and row['score'] is not None, '仅可晋级已签到且有成绩的选手', 409)
        exists = conn.execute("""SELECT 1 FROM event_entries e JOIN event_runs r ON r.id=e.run_id
            WHERE r.project_id=? AND r.stage=? AND e.player_id=?""",
                              (run['project_id'], target, row['player_id'])).fetchone()
        _check(not exists, '选手已在目标场次名单中，请先核对晋级方向', 409)
        history = _history(row['stage_history'])
        history.append({'stage': target, 'date': today, 'result': '晋级', 'eventBatch': batch,
                        'note': f"{run['project_name']} · {run['stage']} · 第 {row['position']} 号 · {row['score'] / 100:.2f} 分"})
        _change_stage(conn, row['player_id'], target, history)
        conn.execute('UPDATE event_entries SET advance_batch=?, advanced_to=?, history_revision=? WHERE id=?',
                     (batch, target, _history_revision(history), key))
    return {'batch': batch, 'count': len(ids)}


def _undo(conn, run, data):
    batch = _text(data, 'batch')
    rows = conn.execute("""SELECT e.*, p.stage, p.stage_history FROM event_entries e
        LEFT JOIN players p ON p.id=e.player_id AND p.project_id=?
        WHERE e.run_id=? AND e.advance_batch=?""", (run['project_id'], run['id'], batch)).fetchall()
    _check(rows, '未找到该批晋级记录，请刷新', 409)
    for row in rows:
        history = _history(row['stage_history'])
        _check(row['stage'] == row['advanced_to'] and history and history[-1].get('eventBatch') == batch
               and _history_revision(history) == row['history_revision'],
               '选手阶段或历史已变化，整批未撤销', 409)
        later = conn.execute("""SELECT 1 FROM event_entries e JOIN event_runs r ON r.id=e.run_id
            WHERE r.project_id=? AND r.stage=? AND e.player_id=?""",
                             (run['project_id'], row['advanced_to'], row['player_id'])).fetchone()
        _check(not later, '选手已排入下一场，整批未撤销', 409)
        _change_stage(conn, row['player_id'], run['stage'], history[:-1])
    conn.execute("UPDATE event_entries SET advanced_to='', advance_batch='', history_revision='' WHERE run_id=? AND advance_batch=?",
                 (run['id'], batch))
    return {'count': len(rows)}


def _write(conn, data, ctx):
    action = data.get('action')
    revision = uuid4().hex
    if action in ('plan', 'append'):
        result = _plan(conn, data, revision, action == 'append')
    else:
        actions = {'attendance': _attendance, 'advance': _advance, 'undo': _undo}
        check_entries = action in ('attendance', 'scores', 'scorePreview') and 'entryVersions' in data
        if action == 'resolveRegistration':
            from server.resources.event_recovery import resolve
            run = _run(conn, data)
            result = resolve(conn, run, data, ctx)
        elif action in ('scorePreview', 'scores'):
            run = _run(conn, data, check_entries=check_entries)
            result = _scores(conn, run, data, ctx)
            if action == 'scorePreview':
                return result
        else:
            _check(isinstance(action, str) and action in actions, '不支持的赛事操作')
            run = _run(conn, data, check_entries=check_entries)
            result = actions[action](conn, run, data)
        conn.execute('UPDATE event_runs SET revision=? WHERE id=?', (revision, run['id']))
        if check_entries and run['revision'] != data['revision']:
            result['detail'] = _detail(conn, run['project_id'], run['stage'])
    return {**result, 'revision': revision}


def events(ctx):
    role = ctx['user'].get('role', 'viewer')
    editable = all(has_permission(role, m, 'edit') for m in ('projects', 'players'))
    writing = ctx['method'] == 'POST'
    try:
        _check(can_view_events(role) and (not writing or editable), '无权执行此赛事操作', 403)
        with data_store.db.transaction(immediate=writing) as conn:
            if writing:
                data = _json_body(ctx)
                _check(isinstance(data, dict), '请提交有效的现场记录')
                result = _write(conn, data, ctx)
            elif _qp(ctx, 'view') == 'registration':
                from server.resources.event_recovery import review
                params = {k: _qp(ctx, k) for k in ('runId', 'revision', 'entryId')}
                result = review(conn, _run(conn, params), _text(params, 'entryId'), role)
            elif _qp(ctx, 'playerId'):
                result = _player_records(conn, _qp(ctx, 'playerId'))
            elif _qp(ctx, 'projectId'):
                project, stage = _qp(ctx, 'projectId'), _qp(ctx, 'stage')
                result = _detail(conn, project, stage)
                if _qp(ctx, 'view') == 'program':
                    result['players'] = _program_players(conn, project, stage, result['run'])
            else:
                result = _overview(conn, program=_qp(ctx, 'view') == 'program')
        if writing and data['action'] in ('undo', 'advance', 'resolveRegistration'):
            data_store._daily_backup()
        return _ok({'success': True, 'canEdit': editable, **result})
    except EventError as exc:
        return _ok({'success': False, 'message': str(exc)}, exc.status)
