"""Small project queues for the home page and external tools. Never open a file on page load."""
from collections import Counter
from datetime import datetime

from server.database.store import data_store
from server.resources.events import can_view_events
from server.resources.project_report import _certificates, _participation
from server.resources.http import _ok, _qp
from server.utils.permissions import has_permission


def project_tasks(ctx):
    role = ctx['user'].get('role', 'viewer')
    requested = _qp(ctx, 'projectId')
    with data_store.db.transaction() as conn:
        projects = [dict(row) for row in conn.execute("""
            SELECT id, name, type, status, start_date AS startDate
            FROM projects
            ORDER BY CASE status WHEN '进行中' THEN 0 WHEN '筹备中' THEN 1 ELSE 2 END,
                     updated_at DESC, rowid DESC""")]
        project = requested or (projects[0]['id'] if projects else '')
        result = {'success': True, 'projects': projects, 'projectId': project, 'report': None,
                  'canImport': can_view_events(role) and has_permission(role, 'players', 'edit')}
        if not any(p['id'] == project for p in projects):
            # A stale tab must not switch to another project on its own.
            return _ok({**result, 'unavailable': bool(requested)})
        certificates = _certificates(conn, project)
        certificates.pop('awards')
        report = {'generatedAt': datetime.now().astimezone().isoformat(timespec='seconds'),
                  'certificates': certificates}
        if can_view_events(role):
            participation = _participation(conn, project)
            participation.pop('organizations')
            missing = conn.execute("""
                SELECT count(*) FROM players
                WHERE project_id=? AND coalesce(org_id,'')=''
            """, (project,)).fetchone()[0]
            report.update(participation=participation, unassigned=missing)
        return _ok({**result, 'report': report})


MATERIAL_COUNTS = ('registered', 'ready', 'missingPeople', 'missingItems', 'unconfigured', 'failed', 'ambiguous')


def _requirements():
    rules = data_store._load_config().get('stageMaterials')
    orgs = {}
    for item in data_store.material_types.get_all():
        orgs.setdefault(item['name'], item.get('orgId') or item.get('org_id'))
    return rules if isinstance(rules, dict) else {}, orgs


def _material_state(scanner, cache, person, requirements, orgs):
    stage, name = person['stage'], person['name']
    types = requirements.get(stage)
    if not isinstance(types, list):
        return 'unconfigured', 0
    required = {t for t in types if isinstance(t, str) and t and
                (not orgs.get(t) or orgs[t] == person['org_id'])}
    if not required:
        return 'unconfigured', 0
    try:
        legacy = scanner._scan_entity('player', name, cache)
        if not legacy['success']:
            return 'failed', 0
        if person['duplicate'] and legacy['materials']:
            return 'ambiguous', 0
        result = scanner._with_owned(legacy, name, [person['id']], cache)
        if not result['success']:
            return 'failed', 0
        uploaded = {item.get('type') for item in result['materials']
                    if not item.get('stage') or item['stage'] == stage}
    except (OSError, ValueError, TypeError):
        return 'failed', 0
    missing = len(required - uploaded)
    return ('missingPeople' if missing else 'ready'), missing


def material_check(ctx):
    """On demand only. Release the database before any potentially slow archive I/O."""
    from server.materials.routes import MaterialsRouter
    if not can_view_events(ctx['user'].get('role', 'viewer')):
        return _ok({'success': False, 'message': '无权核对项目资料'}, 403)
    project, stage = _qp(ctx, 'projectId'), _qp(ctx, 'stage')
    if not project or not project.strip():
        return _ok({'success': False, 'message': '请选择项目'}, 400)
    with data_store.db.transaction() as conn:
        if not conn.execute("SELECT 1 FROM projects WHERE id=?", (project,)).fetchone():
            return _ok({'success': False, 'message': '项目不存在，请重新选择'}, 404)
        rules, orgs = _requirements()
        people = conn.execute("""
            SELECT p.id,p.name,p.stage,p.org_id, p.name IN (
                SELECT name FROM players GROUP BY name HAVING count(*)>1
            ) AS duplicate FROM players p
            WHERE project_id=? AND (?='' OR stage=?) ORDER BY p.stage, p.id
        """, (project, stage, stage)).fetchall()
    if stage and not people:
        return _ok({'success': False, 'message': '该项目在指定赛段没有选手，请核对赛段'}, 404)
    scanner, cache = MaterialsRouter(), {}
    totals, groups = Counter(), {}
    for person in people:
        key = person['stage'] or ''
        group = groups.setdefault(key, dict.fromkeys(MATERIAL_COUNTS, 0))
        state, n = _material_state(scanner, cache, person, rules, orgs)
        group['registered'] += 1
        group[state] += 1
        group['missingItems'] += n
    for group in groups.values():
        totals.update(group)
    return _ok({'success': True, 'projectId': project, 'stage': stage,
                **{key: totals[key] for key in MATERIAL_COUNTS},
                'stages': [{'name': name, **group} for name, group in groups.items()]})
