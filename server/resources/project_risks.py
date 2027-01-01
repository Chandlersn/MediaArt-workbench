"""Project preflight. Return only counts and stage labels unless comparing registrations."""
from collections import Counter, defaultdict
from itertools import groupby
import json
import re
from unicodedata import category, normalize

from server.database.store import data_store
from server.resources.events import can_view_events
from server.resources.http import _ok, _qp


_PAGE_SIZE = 60


def _duplicate_page(conn, project, groups, page):
    """Keep comparisons together unless a single group exceeds the page limit."""
    pages, used = [[]], 0
    for index, (kind, ids) in enumerate(groups, 1):
        for offset in range(0, len(ids), _PAGE_SIZE):
            size = min(len(ids) - offset, _PAGE_SIZE)
            if used + size > _PAGE_SIZE:
                pages.append([])
                used = 0
            pages[-1].append((index, kind, ids, offset))
            used += size
    page = min(page, len(pages))
    visible = [{'index': index, 'kind': kind, 'count': len(ids), 'offset': offset,
                'members': ids[offset:offset + _PAGE_SIZE]}
               for index, kind, ids, offset in pages[page - 1]]
    selected = {pid for group in visible for pid, _ in group['members']}
    if selected:
        placeholders = ','.join('?' for _ in selected)
        rows = conn.execute(f"""
            SELECT p.id AS playerId, p.name, COALESCE(o.name, '') AS orgName,
                   COALESCE(p.category, '') AS category, COALESCE(p.level, '') AS level,
                   COALESCE(p.stage, '') AS stage
            FROM players p LEFT JOIN organizations o ON o.id=p.org_id
            WHERE p.project_id=? AND p.id IN ({placeholders})
        """, (project, *selected))
        players = {row['playerId']: dict(row) for row in rows}
        for group in visible:
            group['members'] = [{**players[pid], 'hasCard': has_card} for pid, has_card in group['members']]
    return {'page': page, 'pages': len(pages), 'groups': visible}


def _registrations(conn, project, page):
    """Use identical grouping rules for counts and comparisons. Never infer identity."""
    cards, names, incomplete = Counter(), Counter(), set()
    members = defaultdict(list) if page else None
    registered = 0
    sql = 'SELECT id, name, org_id, id_card FROM players WHERE project_id=?'
    if page:
        sql += ' ORDER BY id'
    for pid, name, org, card in conn.execute(sql, (project,)):
        registered += 1
        card = normalize('NFKC', card or '').strip().upper()
        if card:
            cards[card] += 1
            if members is not None:
                members[card].append((pid, True))
        name = normalize('NFKC', name).strip().lower()
        if org and name:
            key = (org, name)
            names[key] += 1
            if members is not None:
                members[key].append((pid, bool(card)))
            if not card:
                incomplete.add(key)
    result = {
        'registered': registered,
        'duplicateCardGroups': sum(n > 1 for n in cards.values()),
        'sameNameGroups': sum(names[key] > 1 for key in incomplete),
    }
    if members is not None:
        groups = [('card', members[key]) for key, n in cards.items() if n > 1]
        groups.extend(('name', members[key]) for key, n in names.items() if key in incomplete and n > 1)
        result.update(_duplicate_page(conn, project, groups, page))
    return result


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
    if (any(isinstance(v, list) and len(v) != 1 for v in query.values()) or
            not isinstance(project, str) or not project.strip() or len(project) > 500 or
            any(category(char) in ('Cc', 'Cs') for char in project)):
        return _ok({'success': False, 'message': '请提供唯一的项目编号'}, 400)
    page = None
    if set(query) != {'projectId'}:
        raw = _qp(ctx, 'page', '1')
        if (set(query) - {'projectId', 'view', 'page'} or _qp(ctx, 'view') != 'duplicates' or
                not isinstance(raw, str) or not re.fullmatch(r'[1-9][0-9]{0,6}', raw)):
            return _ok({'success': False, 'message': '请检查重复报名视图和页码'}, 400)
        page = int(raw)
    with data_store.db.transaction() as conn:
        if not conn.execute('SELECT 1 FROM projects WHERE id=?', (project,)).fetchone():
            return _ok({'success': False, 'message': '项目不存在，请重新选择'}, 404)
        result = {'success': True, 'projectId': project, **_registrations(conn, project, page)}
        if page is None:
            result.update(_event_counts(conn, project))
        return _ok(result)
