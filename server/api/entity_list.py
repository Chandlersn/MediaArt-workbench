"""项目和机构列表共用分页与筛选，只有当前页需要反序列化。"""
from server.utils.permissions import has_permission


def list_entities(model, request_context):
    query_params = request_context.get('query_params', {})
    try:
        page = int(query_params.get('page', [1])[0])
        page_size = int(query_params.get('pageSize', [10])[0])
        if page < 1 or page_size < 1 or page * page_size > 2**63 - 1:
            raise ValueError
    except (TypeError, ValueError):
        return {'status': 400, 'body': {'success': False, 'message': '分页参数无效'},
                'headers': {'Content-Type': 'application/json'}}

    search = query_params.get('search', [''])[0]
    is_project = model.table_name == 'projects'
    filter_key = 'status' if is_project else 'type'
    selected = query_params.get(filter_key, ['all'])[0]
    # 无分页参数的机构接口仍提供完整列表，兼容旧调用方。
    paginate = is_project or 'page' in query_params or 'pageSize' in query_params
    filters, params = [], []
    if search:
        # 保持 Python 的 Unicode 小写匹配，% 和 _ 仍然是普通字符。
        filters.append('instr(unicode_lower(name), ?) > 0')
        params.append(search.lower())
    if selected and selected != 'all':
        filters.append(f'{filter_key} = ?')
        params.append(selected)
    where = ' AND '.join(filters)
    columns = f'{model.table_name}.*'
    if is_project and has_permission(request_context['user'].get('role', 'viewer'), 'players', 'view'):
        columns += ', (SELECT COUNT(*) FROM players WHERE project_id = projects.id) AS player_count'
    with model.db.transaction() as conn:
        if search:
            conn.create_function('unicode_lower', 1, str.lower)
        total = model.count(where, tuple(params))
        sql = f'SELECT {columns} FROM {model.table_name}'
        if where:
            sql += ' WHERE ' + where
        sql += ' ORDER BY created_at DESC'
        if paginate:
            sql += ' LIMIT ? OFFSET ?'
            params.extend((page_size, (page - 1) * page_size))
        rows = model.db.fetchall(sql, tuple(params))
        paginated = [model._deserialize(model._convert_from_db(row)) for row in rows]
    body = {'success': True, 'data': paginated, 'total': total}
    if paginate:
        body.update(page=page, pageSize=page_size, totalPages=max(1, (total + page_size - 1) // page_size))
    return {'status': 200, 'body': body, 'headers': {'Content-Type': 'application/json'}}
