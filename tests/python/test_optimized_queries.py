"""Exercise page, snapshot and search boundaries through the isolated API."""
import hashlib
import importlib
import json
from unittest.mock import patch

import pytest

from test_business_workflow import workflow_api  # noqa: F401


def current_store():
    return importlib.import_module('server.database.store').data_store


def test_filtered_load_never_reads_unrequested_data_or_leaks_versions(workflow_api):
    api, store = workflow_api, current_store()
    full = api.snapshot()
    with patch.object(store.players, 'get_all', side_effect=AssertionError('unexpected players read')):
        data = api.json('/api/data/load', query={'sections': 'config,projects'})['data']
    assert set(data) == {'config', 'projects', '_revisions'}
    assert data['_revisions'] == {k: full['_revisions'][k] for k in ['config', 'projects']}
    api.json('/api/data/load', query={'sections': 'users,auditLogs'}, status=400)

    resources = importlib.import_module('server.resources.routes')
    with patch.object(resources, 'has_permission', lambda role, module, action: module == 'players'):
        data = api.json('/api/data/load', query={'sections': 'config,users,materialTypes,projects'})['data']
        assert data == {'_revisions': {}, 'config': {}, 'materialTypes': []}


def test_pages_filter_before_limiting_and_keep_literal_unicode(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': str(i), 'name': f'É_100%艺术{i}', 'status': str(i % 2)}
                       for i in range(24)],
             organizations=[{'id': str(i), 'name': f'机构{i}', 'type': str(i % 2)}
                            for i in range(24)],
             players=[{'id': '1', 'name': '甲', 'projectId': '21'}])
    params = {'page': 2, 'pageSize': 10, 'status': '1', 'search': 'é_100%'}
    data = api.json('/api/projects/list', query=params)
    assert (data['total'], data['totalPages']) == (12, 2)
    assert [(p['id'], p['playerCount']) for p in data['data']] == [('21', 1), ('23', 0)]
    assert api.json('/api/projects/list', query={'search': '%100'})['total'] == 0
    api.json('/api/projects/list', query={'pageSize': 0}, status=400)
    assert len(api.json('/api/organizations/list')['data']) == 24
    page = api.json('/api/organizations/list', query={'page': 2, 'pageSize': 10, 'type': '0'})
    assert [o['id'] for o in page['data']] == ['20', '22']
    assert page['total'] == 12
    with patch('server.api.entity_list.has_permission', return_value=False):
        assert 'playerCount' not in api.json('/api/projects/list', query=params)['data'][0]


def test_bulk_insert_preserves_defaults_order_json_and_revision_bytes(workflow_api):
    store = current_store()
    rows = [{'id': 1, 'name': '乙', 'stageHistory': [{'b': 2, 'a': 1}], 'orgId': ''},
            {'name': '甲', 'id': '2', 'stage': None, 'unknown': True},
            {'id': 3, 'name': '丙', 'stageHistory': [], 'orgId': ''}]
    with patch.object(store, '_get_table_columns', wraps=store._get_table_columns) as columns:
        assert store.save_all_data({'players': rows})
        columns.assert_called_once()
    data = store.load_all_data({'players'})
    assert [(p['id'], p['stage']) for p in data['players']] == [('1', '初赛'), ('2', None), ('3', '初赛')]
    assert all('unknown' not in p and p['orgId'] is None for p in data['players'])

    def encode(value):
        return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))

    knowledge = {'tip': [rows[0]], 'guide': rows}
    revisions = store._snapshot_revisions({'knowledge': knowledge, 'players': rows})
    old = {'knowledge': {kind: sorted(items, key=encode) for kind, items in knowledge.items()},
           'players': sorted(rows, key=encode)}
    assert revisions == {k: hashlib.sha256(encode(v).encode()).hexdigest() for k, v in old.items()}


def test_search_filters_before_per_module_cap_and_files_bypass_index(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': str(i), 'name': f'节日{i}'} for i in range(2010)],
             players=[{'id': str(i), 'name': f'张三{i}', 'category': 'École' if i == 80 else '舞蹈',
                       'projectId': '2008', 'createdAt': '2025-05-10'} for i in range(90)])
    query = {'modules': 'players', 'entity': '节日2008', 'type': 'école', 'dateFrom': '2025-05-10'}
    # 即使前 2000 条文档全是项目，无关键词筛选也要能查出选手。
    hit = api.json('/api/search', query=query)
    assert hit['results']['players'][0]['id'] == '80'
    assert hit['facets'] == {'modules': {'players': 1}, 'types': {'École': 1}}
    assert api.json('/api/search', query={**query, 'q': '张三'})['total'] == 1
    assert api.json('/api/search', query={**query, 'dateTo': '2025-05-09'})['total'] == 0
    assert api.json('/api/search', query={'modules': 'players', 'q': '张'})['total'] == 50
    with patch.object(current_store().db, 'transaction', side_effect=AssertionError('unexpected SQL')):
        api.json('/api/search', query={'modules': 'files', 'q': '文件'})


def test_search_invalidation_is_transactional_and_module_scoped(workflow_api):
    api, store = workflow_api, current_store()
    index = importlib.import_module('server.search.index')

    def find(text, **filters):
        return api.json('/api/search', query={'q': text, 'modules': ','.join(index.MODULE_ORDER),
                                              **filters})['facets']['modules']

    assert find('张三') == {}
    with patch.object(index, '_build_docs', wraps=index._build_docs) as build:
        assert find('张三') == {}  # 空索引也可复用
        assert store.save_all_data({'projectChecklists': {'p': {}}})
        assert find('张三') == {}
        build.assert_not_called()
        api.json('/api/import-players', 'POST', {'players': [{'name': '张三'}]})
        assert find('张三') == {'players': 1}
        assert [call.args[1] for call in build.call_args_list] == ['players']
    store.projects.create({'id': 'p', 'name': '艺展'})
    store.players.update(store.players.get_all()[0]['id'], {'projectId': 'p'})
    assert find('张三', entity='艺展') == {'players': 1}
    store.projects.update('p', {'name': '新展'})
    assert find('张三', entity='艺展') == {}
    assert find('张三', entity='新展') == {'players': 1}
    with store.db.transaction() as conn:
        conn.execute("INSERT INTO print_logs(id,doc_type,title) VALUES('l','certificate','打印甲')")
    assert find('打印甲') == {'printLogs': 1}
    with store.db.transaction() as conn:
        conn.execute("DELETE FROM print_logs WHERE id='l'")
    assert find('打印甲') == {}
    with pytest.raises(ValueError):
        with store.db.transaction() as conn:
            conn.execute("DELETE FROM players")
            raise ValueError('rollback')
    assert store.db.fetchval('SELECT COUNT(*) FROM search_dirty') == 0
    assert find('张三') == {'players': 1}


def test_failed_rebuild_leaves_index_and_dirty_marker_for_retry(workflow_api):
    store = current_store()
    index = importlib.import_module('server.search.index')
    store.projects.create({'id': '1', 'name': '旧项目'})
    assert index.search(store.db, ['projects'], '旧项目')
    store.projects.update('1', {'name': '新项目'})
    with patch.object(index, '_build_docs', side_effect=RuntimeError('fixture')):
        with pytest.raises(RuntimeError):
            index.search(store.db, ['projects'], '新项目')
    assert store.db.fetchval('SELECT display_title FROM search_index') == '旧项目'
    assert index.search(store.db, ['projects'], '新项目')[0]['display_title'] == '新项目'


def test_player_import_commits_once_and_isolates_bad_foreign_keys(workflow_api):
    api, store = workflow_api, current_store()
    api.save(projects=[{'id': 'p', 'name': '展演'}],
             organizations=[{'id': 'o', 'name': '合作机构'}])
    rows = [
        {'name': '批次甲', 'project_id': 'p'},
        {'name': '批次乙', 'project_id': 'missing'},
        {'name': '批次丙', 'org_id': 'o'},
    ]
    conn = store.db.get_connection()
    statements = []
    conn.set_trace_callback(statements.append)
    try:
        result = api.json('/api/import-players', 'POST', {'players': rows})
    finally:
        conn.set_trace_callback(None)
    assert statements.count('COMMIT') == 1
    assert (result['imported'], result['failed']) == (2, 1)
    assert len(result['errors']) == 1 and '批次乙' in result['errors'][0]
    assert {(p['name'], p['projectId'], p['orgId']) for p in store.players.get_all()} == {
        ('批次甲', 'p', None), ('批次丙', None, 'o')}
    matches = api.json('/api/search', query={'modules': 'players', 'q': '批次'})
    assert {row['title'] for row in matches['results']['players']} == {'批次甲', '批次丙'}


def test_restricted_viewer_cannot_import_scan_or_search_hidden_modules(workflow_api, monkeypatch):
    api, store = workflow_api, current_store()
    api.save(projects=[{'id': 'p', 'name': '展演项目'}],
             organizations=[{'id': 'o', 'name': '展演机构', 'type': '协会'}],
             players=[{'id': 'a', 'name': '展演选手', 'category': '器乐'}])
    # 先以管理员填充索引，后续请求必须按当前用户筛选已有记录及统计信息。
    query = {'modules': 'players,organizations,projects,certificates,printLogs', 'q': '展演'}
    assert api.json('/api/search', query=query)['total'] == 3
    permissions = importlib.import_module('server.utils.permissions')
    monkeypatch.setitem(permissions._ROLE_MATRIX_CACHE, 'viewer', {'organizations': ['view']})
    store.users.update('workflow-admin', {'role': 'viewer'})
    login = api.json('/api/auth/login', 'POST', {
        'username': 'workflow-admin', 'password': 'workflow-password',
    }, authenticated=False)
    api.token = login['access_token']
    for module in ('players', 'organizations', 'projects'):
        api.json(f'/api/import-{module}', 'POST', {module: [{'name': '不应导入'}]}, status=403)
        assert getattr(store, module).count() == 1
    api.json('/api/scan-player-files', query={'name': '展演选手'}, status=403)
    api.json('/api/scan-player-files', 'POST', {'names': ['展演选手']}, status=403)
    with patch('server.search.routes.SearchRouter._collect_files',
               side_effect=AssertionError('unexpected directory scan')):
        for filters in (query, {'q': '展演'}):
            hit = api.json('/api/search', query=filters)
            assert hit['total'] == 1 and list(hit['results']) == ['organizations']
            assert hit['applied']['modules'] == ['organizations']
            assert hit['facets'] == {'modules': {'organizations': 1}, 'types': {'协会': 1}}
        hidden = api.json('/api/search', query={'modules': 'players,files', 'q': '展演'})
        assert hidden['total'] == 0 and hidden['results'] == {}
        assert hidden['applied']['modules'] == []


def test_print_search_distinguishes_sessions_and_ambiguous_legacy_refs(workflow_api):
    from urllib.parse import parse_qs, urlsplit
    api = workflow_api
    api.save(certificates=[{'certNumber': 'A+01', 'sessionId': sid, 'playerName': name}
                           for sid, name in [('S&1', '甲选手'), ('S2', '乙选手')]])
    with current_store().db.transaction() as conn:
        for key, ref in [('first', {'certNumber': 'A+01', 'sessionId': 'S&1'}), ('legacy', 'A+01')]:
            conn.execute("INSERT INTO print_logs(id, doc_type, title, ref_ids) VALUES (?, 'certificate', '记录', ?)",
                         (key, json.dumps([ref])))

    def hits(module, text):
        return api.json('/api/search', query={'modules': module, 'q': text})['results'].get(module, [])

    assert [r['id'] for r in hits('printLogs', '甲选手')] == ['first']
    assert not hits('printLogs', '乙选手')
    assert any('批次不明' in r['sub'] for r in hits('printLogs', '记录'))
    certificates = hits('certificates', '选手')
    assert len({r['id'] for r in certificates}) == 2
    assert {parse_qs(urlsplit(r['route']).query)['sessionId'][0] for r in certificates} == {'S&1', 'S2'}
    api.save(certificates=[{'certNumber': 'A+01', 'sessionId': 'S2', 'playerName': '乙选手'}])
    assert [r['id'] for r in hits('printLogs', '乙选手')] == ['legacy']


def test_import_is_idempotent_for_one_submission_not_one_person(workflow_api):
    api = workflow_api
    payload = {'players': [{'name': '同名'}, {'name': '同名'}]}
    headers = {'X-Import-Id': 'one-preview'}
    first = api.json('/api/import-players', 'POST', payload, headers=headers)
    assert first['imported'] == 2
    assert api.json('/api/import-players', 'POST', payload, headers=headers) == first
    api.json('/api/import-players', 'POST', {'players': []}, headers=headers, status=409)
    assert len(api.snapshot()['players']) == 2
    api.json('/api/import-players', 'POST', payload, headers={'X-Import-Id': 'second-preview'})
    assert len(api.snapshot()['players']) == 4


def test_player_edits_keep_independent_changes_and_reject_stale_snapshots(workflow_api):
    api, store = workflow_api, current_store()
    api.save(players=[{'id': 'a', 'name': '甲'}, {'id': 'b', 'name': '乙'}])
    loaded = api.json('/api/data/load', query={'sections': 'players'})
    assert loaded['playerEdit'] is True
    snapshot = loaded['data']
    a, b = sorted(snapshot['players'], key=lambda r: r['id'])

    def edit(before, status=200, **changes):
        return api.json('/api/data/save', 'POST', {'_playerEdit': {
            'before': before, 'changes': changes,
        }}, status=status)

    with patch.object(store.players, 'get_all', side_effect=AssertionError('whole roster read')):
        updated = edit(a, name='甲新')['player']
        edit(b, note='另一窗口')
        edit(a, 409, name='过时修改')
        edit(updated, stage='决赛', stageHistory=[{'stage': '决赛'}])
    assert store.players.get_by_id('b')['note'] == '另一窗口'
    assert store.players.get_by_id('a')['stageHistory'] == [{'stage': '决赛'}]
    api.json('/api/data/save', 'POST', snapshot, status=409)
    fresh = store.players.get_by_id('b')
    for invalid in ({'name': ''}, {'id': 'a'}, {'updatedAt': 'x'}, {'projectId': 'missing'},
                    {'orgId': 'missing'}, {'stageHistory': {}}, {'phone': 'not-a-number'},
                    {'customFields': []}, {'unexpected': True}):
        edit(fresh, 400, **invalid)
    resources = importlib.import_module('server.resources.routes')
    for action in ('edit', 'view'):
        with patch.object(resources, 'has_permission', lambda r, m, a: a != action):
            edit(fresh, 403, name='未授权')
    assert store.players.get_by_id('b') == fresh
    api.save(players=[fresh])
    edit(updated, 409, name='已删除')


def test_player_edit_index_preserves_pending_rebuild_and_rolls_back(workflow_api):
    api, store = workflow_api, current_store()
    index = importlib.import_module('server.search.index')
    api.save(players=[{'id': 'a', 'name': '删除行'}, {'id': 'b', 'name': '选手', 'projectId': 'p'}],
             projects=[{'id': 'p', 'name': '原项目'}])
    store.players.delete('a')  # leave a hole in SQLite rowids

    def edit(note):
        return api.json('/api/data/save', 'POST', {'_playerEdit': {
            'before': store.players.get_by_id('b'), 'changes': {'note': note},
        }})

    def find(term, entity=''):
        return index.search(store.db, ['players'], term, entity=entity)

    edit('冷启动')
    assert find('冷启动')
    with patch.object(index, 'ensure_fresh', side_effect=AssertionError('unexpected rebuild')):
        edit('第二次')
        edit('第三次')
        assert not find('冷启动') and not find('第二次') and find('第三次')
    store.projects.update('p', {'name': '新项目'})
    edit('修改后')
    assert find('修改后', '新项目') and not find('修改后', '原项目')
    with patch.object(store, '_update_version', side_effect=RuntimeError('rollback')):
        with pytest.raises(RuntimeError):
            store.edit_player(store.players.get_by_id('b'), {'note': '不应出现'})
    assert store.players.get_by_id('b')['note'] == '修改后'
    assert find('修改后') and not find('不应出现')
