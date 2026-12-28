"""Project preflight. Only counts and source stage labels leave the query layer."""
from collections import Counter
from itertools import groupby
import json
from unicodedata import category, normalize

from server.database.store import data_store
from server.resources.events import can_view_events
from server.resources.http import _ok, _qp


def _registration_counts(conn, project):
    """Report candidate groups, never collapse records or infer a person's identity."""
    cards, names, incomplete = Counter(), Counter(), set()
    registered = 0
    for name, org, card in conn.execute(
            'SELECT name, org_id, id_card FROM players WHERE project_id=?', (project,)):
        registered += 1
        card = normalize('NFKC', card or '').strip().upper()
        if card:
            cards[card] += 1
        name = normalize('NFKC', name).strip().lower()
        if org and name:
            key = (org, name)
            names[key] += 1
            if not card:
                incomplete.add(key)
    return {
        'registered': registered,
        'duplicateCardGroups': sum(n > 1 for n in cards.values()),
        'sameNameGroups': sum(names[key] > 1 for key in incomplete),
    }


def _promotion_history(raw):
    """Match the original batch in the full history, including later/manual advances."""
    try:
        history = json.loads(raw or '[]')
    except (ValueError, TypeError, RecursionError):
        return {}
    if not isinstance(history, list):
        return {}
    targets = {}
    for item in history:
        if not isinstance(item, dict):
            continue
        batch = item.get('eventBatch')
        if isinstance(batch, str) and batch:
            # Two entries for the same batch cannot be attributed unambiguously.
            targets[batch] = item.get('stage') if batch not in targets else None
    return targets


def _event_counts(conn, project):
    stages = {}
    for row in conn.execute("""
        SELECT r.stage, count(e.id) AS scheduled,
               count(CASE WHEN e.attendance='present' THEN 1 END) AS present,
               count(CASE WHEN e.attendance='present' AND e.score IS NULL THEN 1 END) AS unscored,
               count(CASE WHEN e.advanced_to!='' THEN 1 END) AS advanced
        FROM event_runs r LEFT JOIN event_entries e ON e.run_id=r.id
        WHERE r.project_id=? GROUP BY r.id ORDER BY r.starts_at,r.stage
    """, (project,)):
        stages[row['stage']] = {
            'name': row['stage'], 'scheduled': row['scheduled'], 'present': row['present'],
            'unscored': row['unscored'], 'advanced': row['advanced'], 'promotionConflicts': 0,
        }
    if any(stage['advanced'] for stage in stages.values()):
        # Omit non-promoted rows and decode each participant's history only once.
        rows = conn.execute("""
            SELECT e.player_id, p.stage_history, r.stage, e.advance_batch, e.advanced_to
            FROM event_runs r JOIN event_entries e ON e.run_id=r.id
            LEFT JOIN players p ON p.id=e.player_id AND p.project_id=r.project_id
            WHERE r.project_id=? AND e.advanced_to!='' ORDER BY e.player_id
        """, (project,))
        for _, entries in groupby(rows, key=lambda row: row['player_id']):
            targets = None
            for entry in entries:
                if targets is None:
                    targets = _promotion_history(entry['stage_history'])
                if targets.get(entry['advance_batch']) != entry['advanced_to']:
                    stages[entry['stage']]['promotionConflicts'] += 1
    keys = ('scheduled', 'present', 'unscored', 'advanced', 'promotionConflicts')
    totals = {key: sum(stage[key] for stage in stages.values()) for key in keys}
    return {**totals, 'stages': list(stages.values())}


def project_risks(ctx):
    if not can_view_events(ctx['user'].get('role', 'viewer')):
        return _ok({'success': False, 'message': '无权核对本项目报名与现场记录'}, 403)
    query = ctx.get('query_params') or {}
    project = _qp(ctx, 'projectId')
    if (set(query) != {'projectId'} or
            (isinstance(query['projectId'], list) and len(query['projectId']) != 1) or
            not isinstance(project, str) or not project.strip() or len(project) > 500 or
            any(category(char) in ('Cc', 'Cs') for char in project)):
        return _ok({'success': False, 'message': '请提供唯一的项目编号'}, 400)
    with data_store.db.transaction() as conn:
        if not conn.execute('SELECT 1 FROM projects WHERE id=?', (project,)).fetchone():
            return _ok({'success': False, 'message': '项目不存在，请重新选择'}, 404)
        return _ok({'success': True, 'projectId': project, **_registration_counts(conn, project),
                    **_event_counts(conn, project)})
