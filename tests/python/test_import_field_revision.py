"""Batch imports use the definitions that were reviewed before submission."""
import importlib
from unittest.mock import patch

import pytest

from test_business_workflow import workflow_api


IMPORT_VIEW = {'view': 'playerImport',
               'sections': 'config,organizations,playerFieldDefaults,players,projects'}


def test_import_view_matches_checked_roster_and_rejects_changed_stage_or_player(workflow_api):
    api = workflow_api
    project = {'id': 'p1', 'name': '冬季活动', 'stageNames': ['报名', '展演'], 'description': '内部内容'}
    org = {'id': 'o1', 'name': '机构'}
    player = {'id': 'p', 'name': '选手甲', 'idCard': '11010519491231002X', 'phone': '13800000000',
              'note': '内部内容', 'orgId': org['id'], 'projectId': project['id']}
    api.save(players=[player], projects=[project], organizations=[org],
             playerFieldDefaults={'fields': [{'name': '身高', 'type': 'number'}]})
    store = importlib.import_module('server.database.store').data_store
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full player load')):
        result = api.response('/api/data/load', query=IMPORT_VIEW)
        assert result['headers']['Cache-Control'] == 'no-store'
        data = result['body']['data']
        assert '内部内容' not in str(data) and '13800000000' not in str(data) and '_revisions' not in data
        assert data['players'][0]['idCard'] == player['idCard']
        assert data['projects'][0]['stageNames'] == project['stageNames']
        assert data['fields'] == [{'name': '身高', 'type': 'number'}]
    url = '/api/import-players'
    payload = {'players': [{'name': '选手乙', 'project_id': project['id'], '自定义·身高': '158'}],
               'rosterRevision': data['rosterRevision'], 'fieldRevision': data['revision']}
    api.save(projects=[{**project, 'stageNames': ['签到']}])
    assert api.json(url, 'POST', payload, status=409)['code'] == 'roster_revision_conflict'
    assert len(api.snapshot()['players']) == 1
    payload['rosterRevision'] = api.json('/api/data/load', query=IMPORT_VIEW)['data']['rosterRevision']
    headers = {'X-Import-Id': 'roster-scope'}
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full player load')):
        saved = api.json(url, 'POST', payload, headers=headers)
        assert saved['imported'] == 1
        assert api.json(url, 'POST', payload, headers=headers) == saved
        assert api.json(url, 'POST', payload, status=409)['code'] == 'roster_revision_conflict'
    assert len(api.snapshot()['players']) == 2


def test_import_preview_requires_view_and_edit_and_respects_hidden_choices(workflow_api, monkeypatch):
    api = workflow_api
    api.save(projects=[{'id': 'p1', 'name': '私有项目'}], organizations=[{'id': 'o1', 'name': '私有机构'}])
    routes = importlib.import_module('server.resources.routes')
    for missing in ['view', 'edit']:
        monkeypatch.setattr(routes, 'has_permission',
                            lambda role, module, action: module == 'players' and action != missing)
        api.json('/api/data/load', query=IMPORT_VIEW, status=403)
    monkeypatch.setattr(routes, 'has_permission', lambda role, module, action: module == 'players')
    data = api.json('/api/data/load', query=IMPORT_VIEW)['data']
    assert data['projects'] == [] and data['organizations'] == [] and '私有' not in str(data)
    api.json('/api/data/load', query={**IMPORT_VIEW, 'sections': 'players'}, status=400)


@pytest.mark.parametrize(('module', 'section', 'name'), [
    ('projects', 'projectFieldDefaults', '项目名称'),
    ('organizations', 'organizationFieldDefaults', '机构名称'),
    ('players', 'playerFieldDefaults', '姓名'),
])
def test_changed_options_require_new_preview_and_retries_reuse_receipts(workflow_api, module, section, name):
    api = workflow_api
    url = '/api/import-' + module
    headers = {'X-Import-Id': 'preview-' + module}
    field = {'type': 'select', 'name': '分区', 'options': ['西区', '东区']}
    api.save(**{section: {'fields': [field]}})
    revision = api.json('/api/data/load', query={'sections': section})['data']['_revisions'][section]
    payload = {module: [{name: '第一行', '自定义·分区': '西区'}, {name: '第二行', '自定义·分区': '东区'}],
               'fieldRevision': revision}
    changed = {**field, 'options': ['西区', '南区']}
    api.save(**{section: {'fields': [changed]}})
    before = api.snapshot()
    for args in ({}, {'headers': headers}):
        result = api.json(url, 'POST', payload, status=409, **args)
        assert result['code'] == 'field_revision_conflict'
        assert '重新预览' in result['message']
    assert api.snapshot()[module] == before[module]

    payload['fieldRevision'] = before['_revisions'][section]
    payload[module][1]['自定义·分区'] = '南区'
    routes = importlib.import_module('server.materials.routes')
    with patch.object(routes, 'load_defaults', wraps=routes.load_defaults) as read:
        result = api.json(url, 'POST', payload, headers=headers)
        assert result['imported'] == 2
        read.assert_called_once_with(routes.data_store.db, section)
    api.save(**{section: {'fields': []}})
    with patch.object(routes, 'load_defaults', side_effect=AssertionError('receipt should be replayed')):
        assert api.json(url, 'POST', payload, headers=headers) == result
    saved = api.snapshot()[module]
    assert len(saved) == 2
    assert next(row for row in saved if row['name'] == '第二行')['extraFields'] == [{**changed, 'value': '南区'}]


def test_missing_revision_is_backward_compatible_but_explicit_null_fails(workflow_api):
    api = workflow_api
    rows = [{'姓名': '选手甲', '专业等级': '初级', '联系电话': '010-88886666', '当前阶段': '入班'},
            {'姓名': '选手乙', '身份证号': '错误格式'}]
    api.json('/api/import-players', 'POST', {'players': rows, 'fieldRevision': None}, status=409)
    result = api.json('/api/import-players', 'POST', {'players': rows})
    assert (result['imported'], result['failed']) == (1, 1)
    player, = api.snapshot()['players']
    assert (player['level'], player['phone'], player['stage']) == ('初级', '010-88886666', '入班')


def test_no_import_permission_does_not_expose_revision_status(workflow_api, monkeypatch):
    api = workflow_api
    store = importlib.import_module('server.database.store').data_store
    permissions = importlib.import_module('server.utils.permissions')
    monkeypatch.setitem(permissions._ROLE_MATRIX_CACHE, 'editor', {'projects': ['view', 'edit']})
    store.users.update('workflow-admin', {'role': 'editor'})
    api.token = api.json('/api/auth/login', 'POST', {
        'username': 'workflow-admin', 'password': 'workflow-password',
    }, authenticated=False)['access_token']
    result = api.json('/api/import-players', 'POST', {'players': [], 'fieldRevision': 'old'}, status=403)
    assert 'field_revision_conflict' not in str(result)
