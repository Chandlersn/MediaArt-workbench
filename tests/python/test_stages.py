"""Stage defaults are suggestions, not a cascade to existing event records."""
from importlib import import_module
from unittest.mock import patch

from test_business_workflow import workflow_api
from test_events import schedule, update, SCOPE, PATH
from test_event_awards import request_awards, _score_imported, RANK

SAVE = '/api/data/save'
COMMON = ['作品初审', '现场展演', '年度汇演']
LOCAL = ['校内选拔', '联合展演']


def test_custom_sequence_for_project_and_global_imports_and_restore(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'a', 'name': '甲项目', 'stageNames': LOCAL},
                       {'id': 'b', 'name': '乙项目'}],
             config={'stages': COMMON, 'stageMaterials': {'作品初审': ['照片']}})
    store = import_module('server.database.store').data_store
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full roster read')):
        choices = api.json('/api/data/load', query={'sections': 'organizations,projects', 'view': 'playerChoices'})
        by_id = {p['id']: p for p in choices['data']['projects']}
        assert by_id['a']['stageNames'] == LOCAL and 'stageNames' not in by_id['b']
        assert api.json(SAVE, 'POST', {'_playerCreate': {'name': '单人', 'projectId': 'a'}})['player']['stage'] == LOCAL[0]
        assert api.json(SAVE, 'POST', {'_playerCreate': {'name': '未分配'}})['player']['stage'] == COMMON[0]
    response = api.json('/api/import-players', 'POST', {'players': [
        {'name': '自有', 'projectId': 'a', 'stage': '', 'customFields': {'workName': '诗画'}},
        {'name': '通用', 'project_id': 'b'}, {'name': '临时', 'projectId': 'b', '赛段': '加赛'},
        {'name': '异常', 'projectId': 'a', 'stage': 'bad/name'}]})
    assert response['imported'] == 3 and response['failed'] == 1
    saved = api.json('/api/data/export')['data']
    players = {p['name']: p for p in saved['players']}
    assert players['自有']['stage'] == LOCAL[0]
    assert players['自有']['customFields']['registrationScope'] == {'projectId': 'a', 'stage': LOCAL[0]}
    assert players['通用']['stage'] == COMMON[0] and players['临时']['stage'] == '加赛'
    api.save(config={'stages': []}, projects=[{**p, 'stageNames': []} for p in saved['projects']])
    assert api.json(PATH)['stageNames'][0] == '初赛'
    api.json('/api/data/import', 'POST', {'data': saved})
    menu = api.json(PATH)
    assert menu['stageNames'] == COMMON
    assert next(p for p in menu['projects'] if p['id'] == 'a')['stageNames'] == LOCAL
    assert api.snapshot()['config']['stageMaterials']['作品初审'] == ['照片']


def test_configuration_changes_preserve_events_and_promotions(workflow_api):
    api = workflow_api
    state = schedule(api)
    pid = state['entries'][0]['playerId']
    key = state['entries'][0]['id']
    update(api, state, 'attendance', ids=[key], attendance='present')
    update(api, state, 'scores', changes=[{'id': key, 'score': 9525}])
    project = api.snapshot()['projects'][0]
    api.save(projects=[{**project, 'stageNames': ['初赛', *LOCAL]}])
    update(api, state, 'advance', 400, ids=[key], nextStage='bad/phase')
    promoted = update(api, state, 'advance', ids=[key], nextStage=LOCAL[0])
    api.save(projects=[{**project, 'stageNames': ['新阶段']}], config={'stages': COMMON})
    historical = api.json(PATH, query=SCOPE)
    assert historical['entries'][0]['score'] == 9525
    assert historical['entries'][0]['advancedTo'] == LOCAL[0]
    assert {s['name'] for s in api.json(PATH)['projects'][0]['stages']} == {'初赛', LOCAL[0]}
    update(api, state, 'undo', batch=promoted['batch'])
    assert next(p for p in api.snapshot()['players'] if p['id'] == pid)['stage'] == '初赛'


def test_custom_event_and_certificate_stages_can_differ(workflow_api):
    api = workflow_api
    scope = {'projectId': 'show', 'stage': LOCAL[0]}
    api.save(projects=[{'id': 'show', 'name': '舞蹈季', 'stageNames': LOCAL}],
             players=[{'name': '测试', 'id': 'p', **scope}])
    state, _ = _score_imported(api, scope, ['p'])
    assert request_awards(api, state, policy=None)['policy']['round'] == LOCAL[0]
    request_awards(api, state, {**RANK, 'round': '非法/阶段'}, status=400)
    policy = {**RANK, 'round': '专业评审'}
    preview = request_awards(api, state, policy)
    request_awards(api, state, policy, issue=preview)
    saved = api.snapshot()
    assert saved['certificates'][0]['certRound'] == '专业评审'
    assert saved['players'][0]['stage'] == LOCAL[0]


def test_stage_validation_and_stale_configuration_are_atomic(workflow_api):
    api = workflow_api
    versions = api.snapshot()['_revisions']
    for names in ('错误', [None], [''], ['A', 'ａ'], [' 甲'], ['..'], ['x/y'], ['__proto__'],
                  ['通用资料'], ['X' * 51], [str(i) for i in range(51)]):
        for section in ({'config': {'stages': names}},
                        {'projects': [{'id': 'a', 'name': '错误', 'stageNames': names}]}):
            api.json(SAVE, 'POST', {'_snapshot': True, '_revisions': versions, **section}, status=400)
    assert api.snapshot()['_revisions'] == versions
    api.save(config={'stages': COMMON, 'stageMaterials': {'初赛': ['报名表']}})
    api.json(SAVE, 'POST', {'_snapshot': True, '_revisions': versions, 'config': {'stages': LOCAL}}, status=409)
    assert api.snapshot()['config'] == {'stages': COMMON, 'stageMaterials': {'初赛': ['报名表']}}
