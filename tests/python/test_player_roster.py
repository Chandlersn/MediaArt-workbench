"""Compact player views are read-only projections. Row versions protect deletes."""
from importlib import import_module
from unittest.mock import patch

from test_business_workflow import workflow_api

LOAD = '/api/data/load'
SAVE = '/api/data/save'
ROSTER = {'view': 'roster', 'sections': 'config,materialTypes,organizations,players,projects'}
CHOICES = {'view': 'playerChoices', 'sections': 'organizations,projects'}


def selection(api):
    return [{key: p[key] for key in ('id', 'rowVersion')}
            for p in api.json(LOAD, query=ROSTER)['data']['players']]


def test_compact_views_exclude_private_fields_and_preserve_material_fallback(workflow_api):
    api = workflow_api
    api.save(players=[{'id': 'a', 'name': '小禾', 'phone': '13800000000', 'stage': '初赛',
                       'note': '秘密', 'projectId': 's', 'orgId': 'o', 'customFields': {'秘密': 1},
                       'stageHistory': [{'stage': '初赛', 'materials': [
                           {'type': '照片', 'name': '秘密'}, {'type': '秘密', 'playerId': 'b'},
                           {'type': '秘密', 'stage': '复赛'}]}]}],
             projects=[{'id': 's', 'name': '展演', 'description': '秘密'}],
             organizations=[{'id': 'o', 'name': '机构'}],
             config={'stageMaterials': {'初赛': ['照片']}, 'orgTypes': ['秘密']},
             materialTypes=[{'id': 'photo', 'name': '照片'}])
    store = import_module('server.database.store').data_store
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full list load')):
        response = api.response(LOAD, query=ROSTER)
        assert response['headers']['Cache-Control'] == 'no-store'
        data = response['body']['data']
        assert '秘密' not in str(data) and '13800000000' not in str(data)
        assert '_revisions' not in data and data['players'][0]['materials'] == [{'type': '照片'}]
        assert data['players'][0]['rowVersion']
        assert data['stageMaterials'] == {'初赛': ['照片']}
        assert api.json(LOAD, query=CHOICES)['data'] == {
            'projects': [{'id': 's', 'name': '展演'}], 'organizations': [{'id': 'o', 'name': '机构'}]}


def test_roster_scope_permissions_and_delete_authorization(workflow_api, monkeypatch):
    api = workflow_api
    api.save(players=[{'id': 'p', 'name': '甲'}], projects=[{'id': 's', 'name': '展演'}])
    items = selection(api)
    api.json(LOAD, query=ROSTER, authenticated=False, status=401)
    api.json(LOAD, query={**ROSTER, 'sections': 'users'}, status=400)
    api.json(LOAD, query={**ROSTER, 'view': 'foo'}, status=400)
    routes = import_module('server.resources.routes')
    for rule in ['view', 'edit', 'delete']:
        monkeypatch.setattr(routes, 'has_permission',
                            lambda role, module, action: module == 'players' and action != rule)
        if rule == 'view':
            api.json(LOAD, query=ROSTER, status=403)
            api.json(LOAD, query=CHOICES, status=403)
        else:
            response = api.json(LOAD, query=ROSTER)
            assert response['data']['projects'] == []
            assert not response['playerDelete'] and 'rowVersion' not in response['data']['players'][0]
        api.json(SAVE, 'POST', {'_playerDelete': items}, status=403)


def test_compact_category_choices_and_single_player_edit(workflow_api):
    api = workflow_api
    api.save(players=[
        {'id': 'a+b', 'name': '小禾', 'category': '  Hip   Hop ', 'note': '私密内容'},
        {'id': 'b', 'name': '同名选手', 'category': 'ＨＩＰ HOP', 'phone': '13800000000'},
        {'id': 'c', 'name': '同名选手', 'category': '　 '},
        {'id': 'd', 'name': '其他人', 'category': '["舞蹈"]'},
    ])
    result = api.json('/api/import-players', 'POST', {'players': [{'name': '导入选手', '艺术类别': '  京剧  '}]})
    assert result['imported'] == 1
    store = import_module('server.database.store').data_store
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full roster read')):
        query = {**CHOICES, 'playerId': 'a+b'}
        choices = api.json(LOAD, query=CHOICES)
        assert 'player' not in choices['data'] and 'players' not in choices['data']
        assert '私密内容' not in str(choices) and '13800000000' not in str(choices)
        assert choices['data']['artCategories'] == ['Hip Hop', '["舞蹈"]', '京剧']
        edit = api.json(LOAD, query=query)
        assert edit['playerEdit'] and '13800000000' not in str(edit)
        before = edit['data']['player']
        assert before['id'] == 'a+b' and before['category'] == '  Hip   Hop '
        assert before['note'] == '私密内容' and 'players' not in edit['data']
        assert api.json(LOAD, query={**CHOICES, 'playerId': 'd'})['data']['player']['category'] == '["舞蹈"]'
        api.json(LOAD, query={**CHOICES, 'playerId': 'missing'}, status=404)
        api.json(LOAD, query={**ROSTER, 'playerId': 'a+b'}, status=400)
        saved = api.json(SAVE, 'POST', {'_playerEdit': {'before': before, 'changes': {'category': '街舞'}}})
        assert saved['player']['category'] == '街舞'
        assert '街舞' in api.json(LOAD, query=CHOICES)['data']['artCategories']
        api.json(SAVE, 'POST', {'_playerEdit': {'before': before, 'changes': {'name': '过期编辑'}}}, status=409)


def test_single_player_form_checks_view_and_edit_before_returning_the_row(workflow_api, monkeypatch):
    api = workflow_api
    api.save(players=[{'id': 'a', 'name': '选手', 'category': '杂技'}])
    routes = import_module('server.resources.routes')
    for permission in ['edit', 'view']:
        monkeypatch.setattr(routes, 'has_permission',
                            lambda role, module, action: module == 'players' and permission == action)
        for identity in ['a', 'missing']:
            api.json(LOAD, query={**CHOICES, 'playerId': identity}, status=403)
        if permission == 'edit':
            api.json(LOAD, query=CHOICES, status=403)
        else:
            result = api.json(LOAD, query=CHOICES)
            assert result['data'] == {'projects': [], 'organizations': [], 'artCategories': ['杂技']}
            assert not result['playerCreate'] and not result['playerEdit']


def test_roster_delete_is_atomic_and_compares_non_displayed_fields(workflow_api):
    api = workflow_api
    api.save(players=[{'id': 'a', 'name': '甲'}, {'id': 'b', 'name': '乙'}, {'id': 'c', 'name': '丙'}])
    items = selection(api)
    store = import_module('server.database.store').data_store
    index = import_module('server.search.index')
    assert index.search(store.db, ['players'], '甲')
    for invalid in ([], 'a', [{}], [items[0], items[0]]):
        api.json(SAVE, 'POST', {'_playerDelete': invalid}, status=400)
    api.json(SAVE, 'POST', {'_playerDelete': items, 'players': []}, status=400)
    with store.db.transaction() as conn:
        conn.execute('UPDATE players SET note=? WHERE id=?', ('新备注', items[1]['id']))
    api.json(SAVE, 'POST', {'_playerDelete': items}, status=409)
    assert store.players.count() == 3
    for_delete = [row for row in items if row['id'] != items[1]['id']]
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full list load')):
        assert api.json(SAVE, 'POST', {'_playerDelete': for_delete})['deleted'] == [p['id'] for p in for_delete]
    api.json(SAVE, 'POST', {'_playerDelete': for_delete}, status=409)
    assert store.players.count() == 1 and store.players.get_by_id(items[1]['id'])['note'] == '新备注'
    assert len(index.search(store.db, ['players'], '甲')) == int(items[1]['id'] == 'a')
