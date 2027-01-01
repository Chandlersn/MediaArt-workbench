"""Read and recheck the project inputs behind a cost estimate."""
from datetime import datetime
from hashlib import sha256
import json
from unicodedata import category

from server.database.store import data_store
from server.resources.http import _ok, _qp
from server.resources.project_report import WITHDRAWN_SQL
from server.utils.permissions import has_permission


def _valid_project(project):
    return (isinstance(project, str) and bool(project.strip()) and len(project) <= 500
            and not any(category(c) in ('Cc', 'Cs') for c in project))


def _can_view(role):
    return has_permission(role, 'projects', 'view') and has_permission(role, 'finances', 'view')


def _supplies(conn, project):
    # Match supplyLists() in supplySheet.js. Never include shared or multiply linked lists.
    result = []
    for row in conn.execute("""SELECT id, title, fields, links FROM knowledge
                              WHERE type='lib_supply_lists' ORDER BY id"""):
        try:
            links = json.loads(row['links'] or '[]')
            if (not isinstance(links, list) or len(links) != 1 or not isinstance(links[0], dict)
                    or links[0].get('type') != 'project' or type(links[0].get('id')) not in (str, int)
                    or str(links[0]['id']) != project):
                continue
            fields = json.loads(row['fields'] or '{}')
        except (ValueError, TypeError, RecursionError):
            continue
        if not isinstance(fields, dict) or fields.get('scope') != '项目清单':
            continue
        items = fields.get('items')
        result.append({'id': row['id'], 'title': row['title'],
                       'fields': {'scope': '项目清单', 'items': items if isinstance(items, str) else ''},
                       'links': [{'type': 'project', 'id': project}]})
    return result


def fetch_sources(conn, project, role):
    """Read the same authorized inputs on preview and under the finance writer's lock."""
    if not _valid_project(project) or not _can_view(role):
        return None
    dates = conn.execute('SELECT start_date, end_date FROM projects WHERE id=?', (project,)).fetchone()
    if dates is None:
        return None
    # Use the dashboard's withdrawal rule without reading manifests, awards or batch names.
    total, withdrawn = conn.execute(f"""
        SELECT count(*), count(CASE WHEN {WITHDRAWN_SQL} THEN 1 END)
          FROM certificates c WHERE c.project_id=?
    """, (project,)).fetchone()
    snapshot = {'projectId': project, 'startDate': dates[0] or '', 'endDate': dates[1] or '',
                'certificates': {'active': total - withdrawn, 'withdrawn': withdrawn},
                'supplies': _supplies(conn, project) if has_permission(role, 'knowledge', 'view') else None}
    payload = json.dumps(snapshot, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return {**snapshot, 'sourceVersion': sha256(payload.encode('utf-8')).hexdigest(),
            'generatedAt': datetime.now().astimezone().isoformat(timespec='seconds')}


def cost_sources(ctx):
    role = ctx['user'].get('role', 'viewer')
    if not _can_view(role):
        return _ok({'success': False, 'message': '需要项目和财务查看权限'}, 403)
    query = ctx.get('query_params') or {}
    project = _qp(ctx, 'projectId')
    if (set(query) != {'projectId'} or not _valid_project(project)
            or (isinstance(query['projectId'], list) and len(query['projectId']) != 1)):
        return _ok({'success': False, 'message': '请提供唯一的项目编号'}, 400)
    with data_store.db.transaction() as conn:
        sources = fetch_sources(conn, project, role)
        if sources is None:
            return _ok({'success': False, 'message': '项目已删除或不存在，请重新选择项目'}, 404)
        return _ok({'success': True, **sources})
