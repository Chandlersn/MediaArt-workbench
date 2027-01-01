"""Review one roster mismatch, then resolve the reviewed entry in the event write transaction."""
from datetime import datetime, timezone
import hashlib
import json
from uuid import uuid4

from server.database.store import data_store
from server.resources.events import _check, _fields, _participant, _text
from server.search import index
from server.utils.permissions import has_permission


_FIELDS = ('projectId', 'stage', 'name', 'orgId', 'category', 'level')
_ACTIONS = {'restore': '恢复原报名', 'adopt': '更新本场编排信息', 'separate': '恢复为独立报名',
            'recreate': '补回已移除的报名', 'retract': '撤回误转并恢复原报名'}


def _brief(row):
    return {key: row[key] or '' for key in (*_FIELDS, 'projectName', 'orgName')}


def _linked_runs(conn, player_id, run_id):
    return [dict(r) for r in conn.execute("""
        SELECT r.id AS runId, r.project_id AS projectId, r.project_name AS projectName,
               r.stage, r.revision, e.position, e.attendance, e.id AS entryId,
               e.name, e.org_id AS orgId, e.level, e.category
          FROM event_entries e JOIN event_runs r ON r.id=e.run_id
         WHERE e.player_id=? AND r.id!=? AND e.advanced_to='' ORDER BY r.id
    """, (player_id, run_id))]


def _can_retract(conn, role, other, current, player_id):
    # A mistaken second enrolment may only be removed from the untouched tail.
    # Never shift the running numbers or remove the sole entry from a schedule.
    if (not all(has_permission(role, m, 'delete') for m in ('players', 'projects'))
            or other['position'] <= 1 or other['attendance'] != 'pending'
            or any(other[k] != current[k] for k in _FIELDS)):
        return False
    schedule = conn.execute("""SELECT count(*) AS size, max(position) AS last,
        sum(attendance!='pending' OR checked_at!='' OR score IS NOT NULL) AS started
        FROM event_entries WHERE run_id=?""", (other['runId'],)).fetchone()
    if schedule['size'] < 2 or schedule['started'] or schedule['last'] != other['position']:
        return False
    if conn.execute("""SELECT 1 FROM certificates WHERE import_id=?
                       OR (player_id=? AND project_id=? AND (source_sheet=? OR cert_round=?)) LIMIT 1""",
                    ('event:' + other['entryId'], player_id, current['projectId'],
                     current['stage'], current['stage'])).fetchone():
        return False
    return not conn.execute("""SELECT 1 FROM event_entries e JOIN event_runs r ON r.id=e.run_id
        WHERE e.player_id=? AND e.advanced_to!='' AND r.project_id=? AND e.advanced_to=?""",
        (player_id, current['projectId'], current['stage'])).fetchone()


def review(conn, run, entry_id, role):
    row = conn.execute("""SELECT e.*, e.org_id AS orgId, r.project_id AS projectId,
                        r.project_name AS projectName, r.stage, e.org_name AS orgName
        FROM event_entries e JOIN event_runs r ON r.id=e.run_id
        WHERE e.run_id=? AND e.id=?""", (run['id'], entry_id)).fetchone()
    _check(row and not row['advanced_to'], '该出场记录已变化或已晋级，请刷新现场。', 409)
    _check(conn.execute('SELECT 1 FROM projects WHERE id=?', (run['project_id'],)).fetchone(),
           '原项目已移除，请先恢复项目。', 409)
    pid = row['player_id']
    player = conn.execute("""SELECT p.name, p.org_id AS orgId, o.name AS orgName, p.category, p.level,
                     p.project_id AS projectId, j.name AS projectName, p.stage,
                     p.custom_fields, p.stage_history, p.updated_at
        FROM players p LEFT JOIN organizations o ON o.id=p.org_id
             LEFT JOIN projects j ON j.id=p.project_id WHERE p.id=?""", (pid,)).fetchone()
    original, current = _brief(row), _brief(player) if player else None
    changes = [k for k in _FIELDS if not current or current[k] != original[k]]
    _check(changes, '该选手的报名已与本场一致，请刷新现场。', 409)
    others = _linked_runs(conn, pid, run['id'])
    moved = 'projectId' in changes or 'stage' in changes
    org_missing = bool(original['orgId'] and not conn.execute(
        'SELECT 1 FROM organizations WHERE id=?', (original['orgId'],)).fetchone())
    registration = _fields(player['custom_fields']) if player else {}
    origin = {'projectId': run['project_id'], 'stage': run['stage']}
    scoped = registration.get('registrationScope') == origin
    has_cert = bool(conn.execute("""SELECT 1 FROM certificates WHERE import_id=?
        OR (player_id=? AND project_id=? AND (source_sheet=? OR cert_round=?)) LIMIT 1""",
        ('event:' + entry_id, pid, run['project_id'], run['stage'], run['stage'])).fetchone())
    changes_rank = (run['group_mode'] != 'all' and 'category' in changes
                    or run['group_mode'] == 'categoryLevel' and 'level' in changes)
    locked_rank = changes_rank and bool(conn.execute("""SELECT 1 FROM event_entries
            WHERE run_id=? AND advanced_to!='' UNION ALL
            SELECT 1 FROM certificates c JOIN event_entries e ON e.id=substr(c.import_id,7)
            WHERE substr(c.import_id,1,6)='event:' AND e.run_id=? LIMIT 1""",
            (run['id'], run['id'])).fetchone())
    methods = []
    if not player and not others:
        methods.append('recreate')
    if player and not others:
        methods.append('restore')
    if not moved and not locked_rank and not has_cert:
        methods.append('adopt')
    if moved and not has_cert and (player or others):
        promoted = conn.execute("""SELECT 1 FROM event_entries e JOIN event_runs r ON r.id=e.run_id
            WHERE e.player_id=? AND r.project_id=? AND e.advanced_to=?""",
            (pid, run['project_id'], run['stage'])).fetchone()
        if not promoted:
            methods.append('separate')
    if (moved and player and len(others) == 1 and (scoped or not registration)
            and _can_retract(conn, role, others[0], current, pid)):
        methods.append('retract')
    result = dict(entryId=entry_id, playerId=pid, original=original, current=current,
                  changes=changes, methods=methods, orgMissing=org_missing,
                  hasCertificate=has_cert, rankLocked=locked_rank, changesRank=changes_rank,
                  scopedFields=scoped, position=row['position'], attendance=row['attendance'],
                  score=row['score'], others=[{k: r[k] for k in
                     ('projectId', 'projectName', 'stage', 'position', 'attendance')} for r in others])
    if 'retract' in methods:
        result['retractEntryId'] = others[0]['entryId']
    # Also guard the other schedule and private fields used to select a recovery path.
    version = [dict(run), dict(row), dict(player) if player else None, others, result]
    result['reviewVersion'] = hashlib.sha256(json.dumps(version, sort_keys=True).encode()).hexdigest()
    return result


def resolve(conn, run, data, ctx):
    entry_id = _text(data, 'entryId')
    user = ctx['user']
    result = review(conn, run, entry_id, user.get('role', 'viewer'))
    method = data.get('method')
    _check(data.get('reviewVersion') == result['reviewVersion'],
           '报名或关联场次已变化，未保存。请重新核对。', 409)
    _check(isinstance(method, str) and method in result['methods'], '当前报名不允许这样处理，请重新核对。', 409)
    pid = result['playerId']
    original, current = result['original'], result['current']
    if method == 'adopt':
        conn.execute("""UPDATE event_entries SET name=?, org_id=?, org_name=?, category=?, level=?
                        WHERE run_id=? AND id=?""",
                     (current['name'], current['orgId'], current['orgName'], current['category'],
                      current['level'], run['id'], entry_id))
    else:
        if method == 'retract':
            other = _linked_runs(conn, pid, run['id'])[0]
            _check(data.get('retractEntryId') == other['entryId'], '请先确认另一场需要撤回的出场号。', 409)
            conn.execute('DELETE FROM event_entries WHERE id=? AND run_id=?', (other['entryId'], other['runId']))
            conn.execute('UPDATE event_runs SET revision=? WHERE id=?', (uuid4().hex, other['runId']))
        values = {k: original[k] for k in _FIELDS}
        values['orgId'] = None if result['orgMissing'] else original['orgId'] or None
        if result['orgMissing']:
            conn.execute("UPDATE event_entries SET org_id='', org_name='' WHERE id=?", (entry_id,))
        inserting = method in ('separate', 'recreate')
        incremental = index.player_index_ready(conn)
        if method == 'separate':
            # Never copy another project's contacts, ID, notes, custom fields or award history.
            if result['scopedFields']:
                fields = _fields(conn.execute('SELECT custom_fields FROM players WHERE id=?', (pid,)).fetchone()[0])
                values['customFields'] = {k: fields[k] for k in ('workName', 'instructor')
                                          if isinstance(fields.get(k), str)}
                values['customFields']['registrationScope'] = fields['registrationScope']
            pid = data_store.players.create(values)
            conn.execute('UPDATE event_entries SET player_id=? WHERE id=?', (pid, entry_id))
        elif method == 'recreate':
            data_store.players.create({**values, 'id': pid})
        else:
            data_store.players.update(pid, {k: values[k] for k in result['changes'] if k in values})
        if incremental:
            index.refresh_player(conn, pid, inserting=inserting)
        data_store._update_version(data_store.get_version(), conn)
    _participant(conn, run, entry_id)
    now = datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')
    detail = f"{run['project_name']} · {run['stage']} · {result['position']:03d} 号 · {_ACTIONS[method]}"
    if method == 'retract':
        detail += f" · 已撤回 {other['projectName']} {other['stage']} {other['position']:03d} 号"
    conn.execute("""INSERT INTO audit_logs
        (id,user_id,username,action,resource_type,resource_id,details,ip_address,created_at)
        VALUES (?,?,?,'resolve_event_registration','update',?,?,?,?)""",
        (uuid4().hex, user.get('user_id') or user.get('id'), user.get('username'),
         entry_id, detail, ctx.get('client_address', ('',))[0], now))
    return {'entryId': entry_id, 'playerId': pid, 'method': method}
