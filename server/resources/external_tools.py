"""Read-only workbench queries. Keep review revisions and identities inside the app."""
import hashlib
import json
import unicodedata

from server.database.store import data_store
from server.database.certificate_fields import PRINT_COLUMNS, legacy_snapshots, print_values
from server.print.routes import MAX_PRINT_RECORDS
from server.resources.delivery import LEGACY, _name as session_name
from server.resources.http import _json_body, _ok

PAGE_SIZE = 30
REVIEW_KEYS = {'projectId', 'sessionId', 'round', 'award'}
PARAMETERS = {
    'list_projects': ({'query', 'offset'}, set()),
    'list_batches': ({'projectId', 'offset'}, {'projectId'}),
    'check_certificates': (REVIEW_KEYS, {'projectId', 'sessionId'}),
    'prepare_review': (REVIEW_KEYS, {'projectId', 'sessionId'}),
}


def valid_request(data):
    if not isinstance(data, dict) or not isinstance(data.get('action'), str):
        return False
    if data['action'] not in PARAMETERS:
        return False
    allowed, required = PARAMETERS[data['action']]
    keys = data.keys() - {'action'}
    if not required <= keys <= allowed:
        return False
    for key in keys:
        value = data[key]
        if key == 'offset':
            if type(value) is not int or not 0 <= value <= 2147483647:
                return False
        elif (not isinstance(value, str) or not value.strip()
              or len(value) > (200 if key == 'query' else 500)
              or any(unicodedata.category(c) in ('Cc', 'Cs') for c in value)):
            return False
    return True


def _projects(conn, query, offset):
    # instr treats % and _ as ordinary characters even in pasted project names.
    where = " WHERE id=? OR instr(lower(name),lower(?))>0"
    total = conn.execute("SELECT count(*) FROM projects" + where, (query, query)).fetchone()[0]
    page = conn.execute("SELECT id AS projectId,name FROM projects" + where +
                        " ORDER BY updated_at DESC,id LIMIT ? OFFSET ?", (query, query, PAGE_SIZE, offset))
    return {'projects': [dict(row) for row in page], 'total': total, 'offset': offset}


def _labels(settings, project_id, sid):
    meta = settings.get('sessionMeta')
    item = meta.get(sid) if isinstance(meta, dict) else None
    item = item if isinstance(item, dict) else {}
    name = item.get('name')
    stage = item.get('stage')
    # The printed round may differ from the competition stage. Imported lists have no known stage.
    event = item.get('kind') == 'event' and item.get('projectId') == project_id
    return (name if isinstance(name, str) and name.strip() else session_name({}, sid),
            stage if event and isinstance(stage, str) else '')


def _batches(conn, project_id, offset):
    total = conn.execute("""
        SELECT count(DISTINCT coalesce(nullif(session_id,''),?))
        FROM certificates WHERE project_id=?
    """, (LEGACY, project_id)).fetchone()[0]
    settings = data_store._load_cert_settings()
    groups = {}
    for row in conn.execute("""
        SELECT coalesce(nullif(session_id,''),?) AS sid, count(*) AS n
        FROM certificates WHERE project_id=? GROUP BY sid
        ORDER BY max(created_at) DESC,sid LIMIT ? OFFSET ?
    """, (LEGACY, project_id, PAGE_SIZE, offset)):
        sid = row['sid']
        name, stage = _labels(settings, project_id, sid)
        groups[sid] = {'sessionId': sid, 'name': name, 'stage': stage,
                       'rounds': set(), 'awards': set(), 'total': row['n']}
    if groups:
        sessions = list(groups)
        if LEGACY in groups:
            sessions.append('')
        slots = ','.join('?' for _ in sessions)
        for sid, cert_round, award in conn.execute(f"""
            SELECT DISTINCT session_id, cert_round, award FROM certificates
            WHERE project_id=? AND session_id IN ({slots})
        """, (project_id, *sessions)):
            group = groups[sid or LEGACY]
            if cert_round and cert_round.strip():
                group['rounds'].add(cert_round)
            if award and award.strip() and '退赛' not in award:
                group['awards'].add(award)
        for group in groups.values():
            group.update(rounds=sorted(group['rounds']), awards=sorted(group['awards']))
    return {'batches': list(groups.values()), 'total': total, 'offset': offset}


def review_scope(conn, project_id, session_id, *, award=None, cert_round=None, prepare=False):
    """Re-read the exact same scope inside the caller's transaction at handoff time."""
    digest = hashlib.sha256()
    digest.update(json.dumps([project_id, session_id, award, cert_round]).encode())
    counts = dict.fromkeys(('total', 'withdrawn', 'eligible', 'missingName', 'missingWork',
                            'missingInstructor', 'missingOrg'), 0)
    valid_numbers = True
    numbers = []
    # The handoff endpoint resolves by session + number, including BOTH historical aliases.
    # An alias in a different project or outside the current filter is still a collision.
    alias = '' if session_id == LEGACY else session_id
    legacy = legacy_snapshots(conn, sessions=(session_id, alias), project=project_id)
    rows = conn.execute(f"""
        SELECT {', '.join('c.' + key for key in PRINT_COLUMNS)},c.is_withdrawn,c.session_id,c.import_id,
               CASE WHEN :sid=:legacy THEN EXISTS (
                   SELECT 1 FROM certificates other WHERE other.cert_number=c.cert_number
                     AND other.session_id=CASE WHEN c.session_id='' THEN :legacy ELSE '' END
               ) ELSE 0 END AS ambiguous
        FROM certificates c JOIN projects p ON p.id=c.project_id
        WHERE c.project_id=:project AND c.session_id IN (:sid,:alias)
          AND (:award IS NULL OR c.award=:award) AND (:round IS NULL OR c.cert_round=:round)
        ORDER BY c.cert_number,c.session_id
    """, {'project': project_id, 'sid': session_id, 'legacy': LEGACY,
          'alias': alias, 'award': award, 'round': cert_round})
    for row in rows:
        values, review_group = print_values(row, legacy)
        reviewed = [values, review_group, row['is_withdrawn'], row['session_id'], row['ambiguous']]
        digest.update(json.dumps(reviewed, ensure_ascii=False, separators=(',', ':')).encode())
        counts['total'] += 1
        number = row['cert_number']
        if row['ambiguous'] or not number.strip():
            valid_numbers = False
        if prepare and counts['total'] <= MAX_PRINT_RECORDS:
            numbers.append(number)
        if row['is_withdrawn'] not in (None, 0, '0', '') or '退赛' in (row['award'] or ''):
            counts['withdrawn'] += 1
            continue
        counts['eligible'] += 1
        for field, counter in (('player_name', 'missingName'), ('work_name', 'missingWork'),
                               ('instructor', 'missingInstructor'), ('org_name', 'missingOrg')):
            if not (row[field] or '').strip():
                counts[counter] += 1
    allowed = (valid_numbers and counts['total'] <= MAX_PRINT_RECORDS
               and counts['eligible'] > 0 and not counts['missingName'])
    result = {**counts, 'revision': digest.hexdigest(), 'canReview': allowed}
    if prepare and allowed:
        result['certNumbers'] = numbers
    return result


def external_tools(ctx):
    data = _json_body(ctx)
    if ctx.get('query_params') or not valid_request(data):
        return _ok({'success': False, 'message': '请核对工具名称、必填范围、筛选条件和分页参数'}, 400)
    action = data['action']
    offset = data.get('offset', 0)
    with data_store.db.transaction() as conn:
        if action == 'list_projects':
            result = _projects(conn, data.get('query', ''), offset)
        else:
            project_id = data['projectId']
            if not conn.execute("SELECT 1 FROM projects WHERE id=?", (project_id,)).fetchone():
                return _ok({'success': False, 'message': '项目已删除或不存在，请重新选择项目'}, 404)
            if action == 'list_batches':
                result = _batches(conn, project_id, offset)
            else:
                sid = data['sessionId']
                if not conn.execute("""
                    SELECT 1 FROM certificates WHERE project_id=? AND session_id IN (?,?) LIMIT 1
                """, (project_id, sid, '' if sid == LEGACY else sid)).fetchone():
                    return _ok({'success': False, 'message': '此项目中未找到指定批次，请重新选择批次'}, 404)
                result = review_scope(conn, project_id, sid, award=data.get('award'),
                                      cert_round=data.get('round'), prepare=action == 'prepare_review')
                if 'certNumbers' in result:
                    result['batchName'] = _labels(data_store._load_cert_settings(), project_id, sid)[0]
        return _ok({'success': True, **result})
