"""Compare the issued snapshot with the original event, without rewriting the ledger."""
from collections import defaultdict
import hashlib
import json

from server.database.store import data_store


def event_ranks(entries, mode, scores=None):
    """Competition ranks, including ties. An explicit None clears a score."""
    groups = defaultdict(list)
    scores = scores or {}
    for row in entries:
        score = scores.get(row['id'], row['score'])
        if score is None:
            continue
        key = () if mode == 'all' else (row['category'],)
        if mode == 'categoryLevel':
            key += (row['level'],)
        groups[key].append((score, row['id']))
    ranks = {}
    for group in groups.values():
        last = None
        for index, (score, key) in enumerate(sorted(group, reverse=True), 1):
            if score != last:
                rank, last = index, score
            ranks[key] = rank
    return ranks


def _entries(conn, run_id):
    return conn.execute('SELECT id,category,level,score FROM event_entries WHERE run_id=?', (run_id,))


def score_impacts(conn, run, changes):
    """For authorized score editors, preview both edited rows and displaced peers."""
    issued = conn.execute("""
        SELECT e.id,e.position,e.name,e.score,c.award,c.cert_number,c.session_id
          FROM certificates c JOIN event_entries e ON e.id=substr(c.import_id,7)
           AND e.player_id=c.player_id
         WHERE c.project_id=? AND substr(c.import_id,1,6)='event:' AND e.run_id=?
           AND COALESCE(c.is_withdrawn,0) IN (0,'0','') AND COALESCE(c.award,'') NOT LIKE '%退赛%'
         ORDER BY e.position,c.session_id,c.cert_number
    """, (run['project_id'], run['id'])).fetchall()
    if not issued:
        return []
    updates = {change['id']: change['score'] for change in changes}
    rows = _entries(conn, run['id']).fetchall()
    before = event_ranks(rows, run['group_mode'])
    after = event_ranks(rows, run['group_mode'], updates)
    impacts = []
    for row in issued:
        key = row['id']
        score = updates.get(key, row['score'])
        if row['score'] == score and before.get(key) == after.get(key):
            continue
        impacts.append({
            'id': key, 'number': str(row['position']).zfill(3), 'name': row['name'],
            'score': row['score'], 'rank': before.get(key), 'nextScore': score, 'nextRank': after.get(key),
            'award': row['award'] or '', 'certNumber': row['cert_number'], 'sessionId': row['session_id']
        })
    return impacts


def _single_rank(conn, row):
    # A single scan should not materialize the entire event in Python.
    if row['score'] is None:
        return None
    sql = 'SELECT 1 + COUNT(*) FROM event_entries WHERE run_id=? AND score>?'
    params = [row['run_id'], row['score']]
    if row['group_mode'] != 'all':
        sql += ' AND category=?'
        params.append(row['category'])
    if row['group_mode'] == 'categoryLevel':
        sql += ' AND level=?'
        params.append(row['level'])
    return conn.execute(sql, params).fetchone()[0]


def issued_reviews(conn, session, numbers=None):
    """Return opaque review versions only. Handoff and delivery may lack event access."""
    requested = set(numbers) if numbers is not None else None
    if requested is not None and not requested:
        return {}
    sql = """
        SELECT c.session_id,c.cert_number,c.award,c.import_id,c.player_id,c.project_id,c.player_name,c.org_name,
               e.name,e.org_name AS entry_org,e.category,e.level,e.score,e.advanced_to,
               r.id AS run_id,r.group_mode,p.id AS live_id
          FROM certificates c
          LEFT JOIN event_entries e ON e.id=substr(c.import_id,7) AND e.player_id=c.player_id
          LEFT JOIN event_runs r ON r.id=e.run_id AND r.project_id=c.project_id
          LEFT JOIN players p ON p.id=e.player_id AND p.project_id=r.project_id
           AND (e.advanced_to!='' OR p.stage=r.stage) AND p.name=e.name
           AND COALESCE(p.org_id,'')=e.org_id AND COALESCE(p.category,'')=e.category
           AND COALESCE(p.level,'')=e.level
         WHERE c.session_id IN (?,?) AND substr(c.import_id,1,6)='event:'
           AND COALESCE(c.is_withdrawn,0) IN (0,'0','') AND COALESCE(c.award,'') NOT LIKE '%退赛%'
    """
    params = [session, '' if session == 'legacy-import' else session]
    if requested and len(requested) == 1:
        sql += ' AND c.cert_number=?'
        params.extend(requested)
    rows = [r for r in conn.execute(sql, params) if requested is None or r['cert_number'] in requested]
    if not rows:
        return {}
    sessions = data_store._load_cert_settings().get('sessionMeta')
    ranks, reviews = {}, {}
    for row in rows:
        key = row['import_id'][6:]
        meta = sessions.get(row['session_id']) if isinstance(sessions, dict) else None
        meta = meta if isinstance(meta, dict) else {}
        receipts = meta.get('eventResults')
        receipt = receipts.get(key) if isinstance(receipts, dict) else None
        run_id = row['run_id']
        if not run_id and not meta.get('eventId') and not receipt:
            # An imported legacy row without a real event or a receipt has no result to compare.
            continue
        current = None
        if run_id:
            if len(rows) == 1:
                rank = _single_rank(conn, row)
            else:
                if run_id not in ranks:
                    ranks[run_id] = event_ranks(_entries(conn, run_id), row['group_mode'])
                rank = ranks[run_id].get(key)
            current = {'score': row['score'], 'rank': rank, 'award': row['award'] or '',
                       'advancedTo': row['advanced_to']}
            if (run_id == meta.get('eventId') and row['live_id'] and receipt == current
                    and row['player_name'] == row['name'] and (row['org_name'] or '') == row['entry_org']):
                continue
        # A different entrant checking in must not invalidate this certificate's confirmation.
        state = [row['session_id'], row['cert_number'], key, run_id, meta.get('eventId'),
                 row['project_id'], row['player_id'], row['live_id'],
                 row['name'], row['entry_org'], row['player_name'], row['org_name'], row['award'], receipt, current]
        reviews[row['cert_number']] = hashlib.sha256(json.dumps(state, sort_keys=True).encode()).hexdigest()
    return reviews
