"""Certificate snapshots and read-only compatibility with old event certificates."""

DIMENSIONS = {'groupName': 'group_name', 'category': 'category', 'level': 'level',
              'projectName': 'project_name'}
PRINT_COLUMNS = {
    'cert_number': '证书编号', 'player_name': '姓名', 'group_name': '组别', 'award': '奖项',
    'cert_round': '赛段', 'work_name': '作品名称', 'instructor': '指导老师', 'org_name': '选送机构',
    'category': '艺术类别', 'level': '专业等级', 'project_name': '项目名称',
}


def validate_dimensions(row):
    for name, column in DIMENSIONS.items():
        if name != column and name in row and column in row:
            raise ValueError(f'证书字段重复：{name}')
        value = row.get(name, row.get(column))
        if value is not None and (not isinstance(value, str) or '\0' in value):
            raise ValueError(f'证书字段应为文本：{name}')


def rank_group(category, level, mode):
    if mode == 'all':
        return '全场'
    name = category or '未填类别'
    return name + ' · ' + (level or '未填级别') if mode == 'categoryLevel' else name


def legacy_snapshots(conn, *, sessions=(), number=None, project=None):
    """Only original event IDs and the matching immutable entry can supply missing fields.

    NULL in all three new columns distinguishes old rows from an intentional empty string.
    Never split group text or use the player's current details to rebuild a past certificate.
    """
    sql = """
        SELECT c.cert_number, c.session_id, c.group_name, e.category, e.level,
               r.project_name, r.group_mode
          FROM certificates c
          JOIN event_entries e ON e.id=substr(c.import_id,7) AND e.player_id=c.player_id
          JOIN event_runs r ON r.id=e.run_id AND r.project_id=c.project_id AND r.stage=c.source_sheet
         WHERE c.category IS NULL AND c.level IS NULL AND c.project_name IS NULL
           AND substr(c.import_id,1,6)='event:'"""
    params = []
    if sessions:
        sql += ' AND c.session_id IN (' + ','.join('?' for _ in sessions) + ')'
        params.extend(sessions)
    if number is not None:
        sql += ' AND c.cert_number=?'
        params.append(number)
    if project is not None:
        sql += ' AND c.project_id=?'
        params.append(project)
    snapshots = {}
    for row in conn.execute(sql, params):
        label = rank_group(row['category'], row['level'], row['group_mode'])
        snapshots[(row['session_id'], row['cert_number'])] = {
            'category': row['category'], 'level': row['level'], 'project_name': row['project_name'],
            'group_name': '' if row['group_name'] == label else row['group_name']
        }
    return snapshots


def project_ledger(conn, rows, *, number=None):
    """Present projected values, keeping the raw fields for unrelated bulk edits."""
    if not any((r.get('importId') or '').startswith('event:') and r['projectName'] is None for r in rows):
        return {}
    legacy = legacy_snapshots(conn, number=number)
    originals = {}
    for row in rows:
        identity = row['sessionId'], row['certNumber']
        if identity in legacy:
            projected = {name: legacy[identity][column] for name, column in DIMENSIONS.items()}
            source = {name: row[name] for name in ('projectId', 'playerId', 'importId', 'sourceSheet')}
            originals[identity] = ({name: row[name] for name in DIMENSIONS}, {**projected, **source})
            row.update(projected)
    return originals


def preserve_legacy(rows, originals):
    result = []
    for row in rows:
        key = row.get('sessionId'), row.get('certNumber')
        if key in originals:
            raw, projected = originals[key]
            if all(row.get(name) == value for name, value in projected.items()):
                row = {**row, **raw}
        result.append(row)
    return result


def print_values(row, legacy):
    snapshot = legacy.get((row['session_id'], row['cert_number']), {})
    review_group = (not snapshot and bool((row['group_name'] or '').strip())
                    and (row['import_id'] or '').startswith('event:')
                    and all(row[k] is None for k in ('category', 'level', 'project_name')))
    return [str(snapshot.get(column, row[column]) or '') for column in PRINT_COLUMNS], review_group
