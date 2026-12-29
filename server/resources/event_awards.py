"""Preview event awards from saved scores and publish a new certificate session."""
from collections import defaultdict
from datetime import date, datetime, timezone
import hashlib
import json
import re
from uuid import uuid4

from server.database.store import data_store
from server.database.certificate_fields import DIMENSIONS, legacy_snapshots, rank_group
from server.database.stages import DEFAULT_STAGES, valid_stage
from server.resources.events import EventError, _check, _fields, _run, can_view_events
from server.resources.http import _json_body, _ok
from server.utils.permissions import has_permission


def _policy(value, stage):
    if value is None:
        suggested = '全国展演' if '国赛' in stage or '全国' in stage else '省级展演'
        if stage not in DEFAULT_STAGES and valid_stage(stage):
            suggested = stage
        value = {
            'mode': 'rank', 'round': suggested,
            'tiers': [{'name': name, 'limit': n} for name, n in [('金奖', 1), ('银奖', 3), ('铜奖', 6)]],
        }
    _check(isinstance(value, dict), '评奖规则无效')
    mode, cert_round, tiers = value.get('mode'), value.get('round'), value.get('tiers')
    _check(mode in ('rank', 'score') and valid_stage(cert_round), '评奖方式或证书阶段无效')
    _check(isinstance(tiers, list) and 1 <= len(tiers) <= 10, '请设置 1 至 10 档奖项')
    names, normalized = set(), []
    last = 0 if mode == 'rank' else 10001
    for item in tiers:
        _check(isinstance(item, dict), '请检查奖项设置')
        name, limit = item.get('name'), item.get('limit')
        _check(isinstance(name, str) and 0 < len(name.strip()) <= 30 and name.strip() != '退赛',
               '请填写有效的奖项名称')
        name = name.strip()
        _check(name not in names, '奖项名称不能重复')
        _check(type(limit) is int, '请检查奖项分界值')
        if mode == 'rank':
            _check(last < limit <= 1000000, '各档截止名次必须是递增的正整数')
        else:
            _check(0 <= limit < last, '各档最低分必须从高到低排列，范围为 0 至 100 分')
        normalized.append({'name': name, 'limit': limit})
        names.add(name)
        last = limit
    return {'mode': mode, 'round': cert_round, 'tiers': normalized}


_DETAILS = ('workName', 'instructor', 'category', 'level', 'groupName')


def _changes(values, policy):
    _check(isinstance(values, dict), '请检查手工调整')
    awards = {t['name'] for t in policy['tiers']} | {''}
    overrides = {}
    for key, fields in values.items():
        _check(isinstance(fields, dict) and fields.keys() <= {'award', *_DETAILS}, '补录字段无效')
        _check(all((key == 'award' and value is None) or
                   (isinstance(value, str) and len(value) <= 200 and '\0' not in value)
                   for key, value in fields.items()), '补录内容最长为 200 字')
        item = {k: s.strip() if s is not None else None for k, s in fields.items()}
        _check(item.get('award') is None or item['award'] in awards, '调整的奖项已不在规则中，请重新核对')
        overrides[key] = item
    return overrides


def _numbers(settings, cert_round, used):
    """Follow the certificate store's variable names, including padded and suffixed sequences."""
    national = '国赛' in cert_round or '全国展演' in cert_round
    templates = settings.get('templates') or {}
    defaults = settings.get('defaults') or {}
    numbering = settings.get('numbering') or {}
    _check(all(isinstance(v, dict) for v in (templates, defaults, numbering)), '证书编号设置有误')
    rule = numbering.get('national' if national else 'province', {})
    _check(isinstance(rule, dict), '证书编号设置有误')
    start, step = rule.get('start', 1), rule.get('step', 1)
    _check(type(start) is int and 0 <= start <= 9007199254740991 and
           type(step) is int and 1 <= step <= 9007199254740991, '请检查流水号起始值和每次增加的数')
    defaults = {**defaults, **rule}
    template = ((templates.get('national') or 'Q{seq}') if national
                else (templates.get('province') or '【{province}】{code}{year}{seq:4}'))
    _check(isinstance(template, str) and len(template) <= 240, '编号模板无效，请在证书管理中检查')
    variables = {'province': defaults.get('province') or '川', 'code': defaults.get('code') or 'CNRCSOV',
                 'year': defaults.get('year') or date.today().year}
    parts = re.split(r'(\{seq(?::[0-9]+)?\})', template)
    _check(len(parts) > 1, '编号模板缺少序号，请在证书管理中检查')
    for i, part in enumerate(parts):
        if i % 2:
            width = int(part[5:-1]) if ':' in part else 1
            _check(1 <= width <= 20, '序号补零位数必须在 1 至 20 之间')
            parts[i] = width
        else:
            parts[i] = re.sub(r'\{(province|code|year)\}', lambda m: str(variables[m[1]]), part)

    def render(seq):
        return ''.join(str(seq).zfill(p) if isinstance(p, int) else p for p in parts)

    seq = start
    # As in certificateNumbers.js, repeated fields render the same sequence
    # with their own padding. Validate the entire number, including suffixes.
    prefix, width = parts[:2]
    first_widths = {}
    for digits in range(1, 21):
        size = sum(max(p, digits) if isinstance(p, int) else len(p) for p in parts)
        first_widths[size] = max(width, digits)
    for number in used:
        size = first_widths.get(len(number))
        if not size or not number.startswith(prefix) or not number.endswith(parts[-1]):
            continue
        raw = number[len(prefix):len(prefix) + size]
        if re.fullmatch(r'[0-9]+', raw) and render(int(raw)) == number:
            seq = max(seq, int(raw) + step)
    while True:
        number = render(seq)
        _check(len(number) <= 256 and seq <= 9007199254740991, '序号过长，请调整编号模板')
        if number not in used:
            used.add(number)
            yield number
        seq += step


def _existing(conn, run, cert_round, entries):
    participants = {row['id']: row['player_id'] for row in entries}
    used, by_entry, by_player, unlinked, uncertain = set(), {}, {}, {}, {}
    for c in conn.execute("""SELECT cert_number,session_id,import_id,project_id,player_id,player_name,
                           org_name,cert_round,award,work_name,instructor,category,level,group_name,project_name
                           FROM certificates
                           ORDER BY created_at DESC,session_id,cert_number"""):
        used.add(c['cert_number'])
        if c['project_id'] and c['project_id'] != run['project_id']:
            continue
        source = c['import_id'] or ''
        if source.startswith('event:') and source[6:] in participants:
            entry = source[6:]
            if c['player_id'] == participants[entry] and c['project_id'] == run['project_id']:
                by_entry.setdefault(entry, c)
            elif not c['player_id'] or c['player_id'] == participants[entry]:
                # An old source without both IDs warrants review even if the award
                # round changed. Never treat it as issued for a namesake as well.
                uncertain.setdefault(entry, c)
                continue
        if c['cert_round'] and c['cert_round'] != cert_round:
            continue
        if c['player_id']:
            by_player.setdefault(c['player_id'], c)
        elif c['player_name']:
            unlinked.setdefault((c['player_name'], c['org_name'] or ''), c)
    return used, by_entry, by_player, unlinked, uncertain


def _entries(conn, run):
    rows = [dict(row) for row in conn.execute("""
        SELECT e.*, p.id AS live_id, p.name AS live_name, p.stage AS live_stage, p.project_id AS project,
               COALESCE(p.org_id,'') AS live_org, COALESCE(p.category,'') AS live_category,
               COALESCE(p.level,'') AS live_level, p.custom_fields AS registration, p.extra_fields
        FROM event_entries e LEFT JOIN players p ON e.player_id=p.id
        WHERE e.run_id=? ORDER BY e.position""", (run['id'],))]
    groups = defaultdict(list)
    for r in rows:
        key = () if run['group_mode'] == 'all' else (r['category'],)
        if run['group_mode'] == 'categoryLevel':
            key += (r['level'],)
        r['group'] = rank_group(r['category'], r['level'], run['group_mode'])
        r['rank'] = None
        if r['score'] is not None:
            groups[key].append(r)
    for group in groups.values():
        last = None
        for i, row in enumerate(sorted(group, key=lambda r: -r['score']), 1):
            if row['score'] != last:
                rank = i
                last = row['score']
            row['rank'] = rank
    return rows


def _state(row, run):
    if not row['live_id'] or row['project'] != run['project_id'] or any(
            row[a] != row[b] for a, b in [('name', 'live_name'), ('org_id', 'live_org'),
                                         ('level', 'live_level'), ('category', 'live_category')]):
        return 'changed'
    if not row['advanced_to'] and row['live_stage'] != run['stage']:
        return 'changed'
    if row['attendance'] != 'present':
        return row['attendance']
    return 'unscored' if row['score'] is None else 'eligible'


def _registration_defaults(row, run):
    """Called only for eligible, unissued entries matched by player ID and project."""
    fields = _fields(row['registration'])
    scope = fields.get('registrationScope')
    if scope is None:
        # Older records have no saved origin. Never borrow data from a later round.
        if row['live_stage'] != run['stage']:
            return {}
    elif scope != {'projectId': run['project_id'], 'stage': run['stage']}:
        return {}
    values = {key: fields[key].strip() for key in ('workName', 'instructor')
              if isinstance(fields.get(key), str) and len(fields[key].strip()) <= 200}
    # Extra fields have no scope of their own. In particular, do not borrow a later
    # stage's group after promotion, even when workName retains its original scope.
    if row['live_stage'] == run['stage']:
        extra = _fields(row['extra_fields'], list)
        for label in ('参赛组别', '组别'):
            value = next((f.get('value') for f in extra if isinstance(f, dict) and f.get('name') == label), None)
            if isinstance(value, str) and 0 < len(value.strip()) <= 200:
                values['groupName'] = value.strip()
                break
    return values


def _suggest(row, policy):
    if row['score'] is None:
        return ''
    for tier in policy['tiers']:
        if policy['mode'] == 'rank':
            if row['rank'] <= tier['limit']:
                return tier['name']
        elif row['score'] >= tier['limit']:
            return tier['name']
    return ''


def _preview(conn, run, data, settings):
    meta = settings.get('sessionMeta') or {}
    _check(isinstance(meta, dict), '证书批次设置有误')
    last = max((item for item in meta.values() if isinstance(item, dict) and item.get('eventId') == run['id']),
               key=lambda item: item.get('createdAt', ''), default={})
    policy = _policy(data.get('policy', last.get('awardPolicy')), run['stage'])
    overrides = _changes(data.get('overrides', {}), policy)
    held_ids = set(last.get('heldEntries', []))
    entries = _entries(conn, run)
    used, by_entry, by_player, unlinked, uncertain = _existing(conn, run, policy['round'], entries)
    legacy = legacy_snapshots(conn, project=run['project_id'])
    numbers = _numbers(settings, policy['round'], used)
    rows = []
    for row in entries:
        state = _state(row, run)
        key = row['id']
        old = by_entry.get(key) or by_player.get(row['player_id'])
        ambiguous = (uncertain.get(key) or unlinked.get((row['name'], row['org_name']))
                     or unlinked.get((row['name'], '')))
        suggestion = _suggest(row, policy)
        edit = overrides.pop(key, {})
        # Omitted keeps a previous hold. null explicitly restores automatic grading.
        manual = edit.get('award', '' if key in held_ids else None)
        award = suggestion if manual is None else manual
        held = manual == ''
        item = {'id': key, 'number': str(row['position']).zfill(3), 'name': row['name'],
                'playerId': row['player_id'], 'orgId': row['org_id'], 'orgName': row['org_name'],
                'playerName': row['name'], 'certOrgName': row['org_name'],
                'group': row['group'], 'score': row['score'], 'rank': row['rank'],
                'rankCategory': row['category'], 'rankLevel': row['level'],
                'category': row['category'], 'level': row['level'], 'groupName': '',
                'projectName': run['project_name'], 'certRound': policy['round'],
                'advancedTo': row['advanced_to'], 'suggested': suggestion, 'certNumber': '',
                'workName': '', 'instructor': '',
                'sessionId': '', 'review': False}
        if old or ambiguous:
            changed = state == 'changed'
            cert = old or ambiguous
            state = 'issued' if key in by_entry else 'existing' if old else 'ambiguous'
            item.update(certNumber=cert['cert_number'], sessionId=cert['session_id'],
                        playerName=cert['player_name'] or '', certOrgName=cert['org_name'] or '',
                        certRound=cert['cert_round'] or '',
                        workName=cert['work_name'] or '', instructor=cert['instructor'] or '')
            stored = legacy.get((cert['session_id'], cert['cert_number']), cert)
            item.update({name: stored[column] or '' for name, column in DIMENSIONS.items()})
            award = cert['award'] or ''
            if state == 'issued':
                receipt = meta.get(cert['session_id'], {}).get('eventResults', {}).get(key)
                item['review'] = (changed or not receipt or receipt != _receipt(item, award)
                                  or item['name'] != item['playerName'] or item['orgName'] != item['certOrgName'])
        elif state == 'eligible':
            defaults = _registration_defaults(row, run)
            # An explicit empty string clears the imported value.
            for field in _DETAILS:
                item[field] = edit.get(field, defaults.get(field, item[field]))
            state = 'ready' if award else 'skip'
            if award:
                item['certNumber'] = next(numbers)
        else:
            award = ''
        rows.append({**item, 'state': state, 'award': award, 'held': held})
    _check(not overrides, '名单已变化，请重新加载场次', 409)
    result = {'policy': policy, 'rows': rows, 'revision': run['revision'], 'runId': run['id']}
    token = hashlib.sha256(json.dumps(result, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return {**result, 'previewVersion': token}


def _receipt(item, award):
    return {'score': item['score'], 'rank': item['rank'], 'award': award, 'advancedTo': item['advancedTo']}


def _issue(conn, run, result, settings, ctx):
    rows = [item for item in result['rows'] if item['state'] == 'ready']
    _check(rows, '本次没有需要新增的证书', 409)
    _check(conn.execute('SELECT 1 FROM projects WHERE id=?', (run['project_id'],)).fetchone(), '项目已移除', 409)
    session = 'event-' + uuid4().hex
    now = datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    title = f"{run['project_name']} · {run['stage']} · 现场评奖"
    settings['sessionMeta'] = settings.get('sessionMeta') or {}
    settings['sessionMeta'][session] = {
        'name': title, 'createdAt': now, 'kind': 'event', 'eventId': run['id'],
        'projectId': run['project_id'], 'stage': run['stage'],
        'heldEntries': [r['id'] for r in result['rows'] if r['held']],
        'awardPolicy': result['policy'], 'eventResults': {row['id']: _receipt(row, row['award']) for row in rows}
    }
    data_store._save_cert_settings(settings, conn)
    conn.executemany("""INSERT INTO certificates
        (cert_number,session_id,project_id,org_id,org_name,player_id,player_name,group_name,
         category,level,project_name,award,cert_round,work_name,instructor,language,promotion,packed,missing_work_name,
         is_withdrawn,receiving_org,source_sheet,import_id,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'',?,'待核对',?,0,?,?,?,?,?)""",
        ((r['certNumber'], session, run['project_id'], r['orgId'], r['orgName'], r['playerId'], r['name'],
          r['groupName'], r['category'], r['level'], r['projectName'], r['award'], r['certRound'],
          r['workName'], r['instructor'],
          '晋级' + r['advancedTo'] if r['advancedTo'] else '', int(not r['workName']), r['orgName'],
          run['stage'], 'event:' + r['id'], now, now) for r in rows))
    user = ctx['user']
    conn.execute("""INSERT INTO audit_logs
        (id,user_id,username,action,resource_type,resource_id,details,ip_address,created_at)
        VALUES (?,?,?,'issue_event_certificates','create',?,?,?,?)""",
                 (uuid4().hex, user.get('user_id') or user.get('id'), user.get('username'), session,
                  f'{title}，新增 {len(rows)} 份证书', ctx.get('client_address', ('',))[0], now))
    return {'sessionId': session, 'created': len(rows), 'missing': sum(not r['workName'] for r in rows)}


def event_awards(ctx):
    data = _json_body(ctx)
    role = ctx['user'].get('role', 'viewer')
    try:
        _check(can_view_events(role), '无权查看本场证书', 403)
        _check(isinstance(data, dict) and data.get('action') in ('preview', 'issue'), '请指定预览或生成证书')
        writing = data['action'] == 'issue'
        if writing:
            _check(all(has_permission(role, key, 'edit') for key in ('players', 'projects')), '无权生成证书', 403)
        with data_store.db.transaction(immediate=writing) as conn:
            run = _run(conn, data)
            settings = data_store._load_cert_settings()
            result = _preview(conn, run, data, settings)
            if writing:
                _check(data.get('previewVersion') == result['previewVersion'], '名单、奖项或证书编号已变化，请重新预览', 409)
                result = _issue(conn, run, result, settings, ctx)
        if writing:
            data_store._daily_backup()
        return _ok({'success': True, **result})
    except EventError as exc:
        return _ok({'success': False, 'message': str(exc)}, exc.status)
