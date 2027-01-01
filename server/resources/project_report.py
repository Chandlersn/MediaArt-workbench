"""Read-only, project-scoped aggregates. No rosters, manifests or contact details."""
from collections import Counter
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from math import isfinite

from server.database.store import data_store
from server.resources.delivery import LEGACY, _name as session_name
from server.resources.events import can_view_events
from server.resources.http import _ok, _qp
from server.utils.permissions import has_permission


SPACE = ' \t\r\n\v\f\u00a0\u3000'
PARTICIPATION = ('registered', 'unscheduled', 'scheduled', 'pending', 'present',
                 'absent', 'scored', 'unscored', 'advanced', 'changed')
CERTIFICATES = ('active', 'withdrawn', 'missingWork', 'missingOrg', 'unpacked', 'ready', 'sent', 'received')
WITHDRAWN_SQL = "coalesce(c.is_withdrawn,0) NOT IN (0,'0','') OR c.award LIKE '%退赛%'"


def _participation(conn, project):
    stages, organizations = {}, {}
    totals = dict.fromkeys(PARTICIPATION, 0)

    def add(row, **counts):
        stage = stages.setdefault(row['stage'], {'name': row['stage'], 'startsAt': '', 'venue': '',
                                                 **dict.fromkeys(PARTICIPATION, 0)})
        if row['org_id'] is not None:
            org = organizations.setdefault(row['org_id'], {
                'name': row['org_name'] or ('已删除机构' if row['org_id'] else '未填机构'),
                **dict.fromkeys(PARTICIPATION, 0)})
            for key, value in counts.items():
                org[key] += value
        for key, value in counts.items():
            stage[key] += value
            totals[key] += value
        return stage

    # A promoted player may already have an entry in an earlier run. Match the current stage only.
    for row in conn.execute("""
        SELECT CASE WHEN trim(coalesce(p.stage,''),?)='' THEN '' ELSE p.stage END AS stage,
               coalesce(p.org_id,'') AS org_id, o.name AS org_name,
               count(*) AS registered, count(*)-count(e.id) AS unscheduled
        FROM players p LEFT JOIN organizations o ON o.id=p.org_id
        LEFT JOIN event_runs r ON r.project_id=p.project_id AND r.stage=p.stage
        LEFT JOIN event_entries e ON e.run_id=r.id AND e.player_id=p.id
        WHERE p.project_id=? GROUP BY 1,2""", (SPACE, project)):
        add(row, registered=row['registered'], unscheduled=row['unscheduled'])

    # Keep each run's historical attendance and org. Match changed flags in events._detail.
    for row in conn.execute("""
        SELECT r.stage, r.starts_at, r.venue, e.org_id, coalesce(o.name, max(e.org_name)) AS org_name,
               count(e.id) AS scheduled, count(CASE WHEN e.attendance='pending' THEN 1 END) AS pending,
               count(CASE WHEN e.attendance='present' THEN 1 END) AS present,
               count(CASE WHEN e.attendance='absent' THEN 1 END) AS absent, count(e.score) AS scored,
               count(CASE WHEN e.advanced_to!='' THEN 1 END) AS advanced,
               count(CASE WHEN e.advanced_to='' AND
                 (p.id IS NULL OR e.name!=p.name OR e.org_id!=coalesce(p.org_id,'')
                  OR e.category!=coalesce(p.category,'') OR e.level!=coalesce(p.level,''))
                 THEN 1 END) AS changed
        FROM event_runs r LEFT JOIN event_entries e ON e.run_id=r.id
        LEFT JOIN players p ON p.id=e.player_id AND p.project_id=r.project_id AND p.stage=r.stage
        LEFT JOIN organizations o ON o.id=e.org_id
        WHERE r.project_id=? GROUP BY r.id,e.org_id""", (project,)):
        stage = add(row, unscored=row['present'] - row['scored'],
                    **{key: row[key] for key in ('scheduled', 'pending', 'present', 'absent',
                                                  'scored', 'advanced', 'changed')})
        stage.update(startsAt=row['starts_at'], venue=row['venue'])

    return {**totals,
            'stages': sorted(stages.values(), key=lambda s: (not s['startsAt'], s['startsAt'], s['name'])),
            'organizations': sorted(organizations.values(), key=lambda o: (-o['registered'], o['name']))}


def _certificates(conn, project):
    # Claims are unique per batch + number, and are released on cancellation.
    settings = data_store._load_cert_settings()
    batches, awards = {}, Counter()
    totals = dict.fromkeys(CERTIFICATES, 0)
    for row in conn.execute(f"""
        WITH scoped AS (
            SELECT coalesce(nullif(c.session_id,''),?) AS session, c.created_at, c.award,
                   c.missing_work_name AS missing,
                   CASE WHEN {WITHDRAWN_SQL} THEN 'withdrawn'
                        WHEN d.status IN ('received','sent') THEN d.status
                        WHEN trim(coalesce(nullif(c.receiving_org,''), c.org_name, ''),?)='' THEN 'missingOrg'
                        WHEN c.packed='已打包' THEN 'ready' ELSE 'unpacked' END AS state
            FROM certificates c LEFT JOIN delivery_claims dc
              ON dc.session_id=coalesce(nullif(c.session_id,''),?) AND dc.cert_number=c.cert_number
            LEFT JOIN deliveries d ON d.id=dc.delivery_id WHERE c.project_id=?
        )
        SELECT session, award, state, count(*) AS n, sum(CASE WHEN missing=1 THEN 1 ELSE 0 END) AS missing
        FROM scoped GROUP BY session,award,state ORDER BY max(created_at) DESC,session,award,state
    """, (LEGACY, SPACE, LEGACY, project)):
        sid, state, n = row['session'], row['state'], row['n']
        if sid not in batches:
            batches[sid] = {'id': sid, 'name': session_name(settings, sid), **dict.fromkeys(CERTIFICATES, 0)}
        batches[sid][state] += n
        if state != 'withdrawn':
            batches[sid]['active'] += n
            batches[sid]['missingWork'] += row['missing']
            awards[(row['award'] or '').strip() or '未填奖项'] += n
    for batch in batches.values():
        for key in totals:
            totals[key] += batch[key]
    return {**totals, 'batches': list(batches.values()),
            'awards': [{'name': name, 'count': n} for name, n in awards.most_common()]}


def _finance(conn, project):
    # Round each item to cents before summing to avoid binary floating point drift.
    categories = {}
    totals = {'income': 0, 'expense': 0, 'count': 0, 'invalid': 0}
    for row in conn.execute("""SELECT type, category, amount FROM finances WHERE project_id=?
                            AND (cost_detail IS NULL OR type NOT IN ('测算','待结算'))""", (project,)):
        kind = {'收入': 'income', '支出': 'expense', 'income': 'income', 'expense': 'expense'}.get(row['type'])
        value = row['amount']
        if not kind or not isinstance(value, (int, float)) or not isfinite(value):
            totals['invalid'] += 1
            continue
        cents = int((Decimal(str(value)) * 100).to_integral_value(rounding=ROUND_HALF_UP))
        name = (row['category'] or '').strip() or '未分类'
        item = categories.setdefault(name, {'name': name, 'count': 0, 'income': 0, 'expense': 0})
        for target in (totals, item):
            target['count'] += 1
            target[kind] += cents
    return {**totals, 'categories': sorted(categories.values(), key=lambda c: (-c['count'], c['name']))}


def project_report(ctx):
    role = ctx['user'].get('role', 'viewer')
    if not has_permission(role, 'projects', 'view'):
        return _ok({'success': False, 'message': '无权查看项目'}, 403)
    with data_store.db.transaction() as conn:
        projects = [dict(row) for row in conn.execute("""
            SELECT id, name, status, start_date AS startDate, end_date AS endDate
            FROM projects ORDER BY updated_at DESC, rowid DESC""")]
        project = _qp(ctx, 'projectId') or (projects[0]['id'] if projects else '')
        if project and not any(p['id'] == project for p in projects):
            return _ok({'success': False, 'message': '项目已删除或不存在，请重新选择项目'}, 404)
        report = None
        if project:
            report = {'generatedAt': datetime.now().astimezone().isoformat(timespec='seconds'),
                      'certificates': _certificates(conn, project)}
            if can_view_events(role):
                report['participation'] = _participation(conn, project)
            if has_permission(role, 'finances', 'view'):
                report['finance'] = _finance(conn, project)
        return _ok({'success': True, 'projects': projects, 'projectId': project, 'report': report},
                   headers={'Cache-Control': 'no-store'})
