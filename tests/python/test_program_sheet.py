"""The programme preview only receives registrations for the requested project and stage."""

from importlib import import_module
from unittest.mock import patch

from test_business_workflow import workflow_api


LOAD = '/api/data/load'
EVENTS = '/api/data/events'
PROJECTS = {'view': 'sheetProjects', 'sections': 'projects'}
SCOPE = {'projectId': 'show', 'stage': '初选'}


def test_program_uses_stage_scope_and_keeps_only_relevant_registration_fields(workflow_api):
    api = workflow_api
    player = {'id': 'a', 'name': '同名', 'category': '器乐', 'level': 'A', 'orgId': 'o', **SCOPE,
              'phone': '13800000000', 'note': '内部记录',
              'customFields': {'workName': '春光', 'instructor': '许老师', 'memo': '内部提示',
                               'registrationScope': {**SCOPE, 'other': '内部标签'}},
              'extraFields': [{'name': '曲目', 'type': 'select', 'options': ['曲目甲', '内部选项'], 'value': '曲目甲'},
                              {'name': '节目时长（分钟）', 'type': 'number', 'value': '3.5'},
                              {'name': '舞台提示', 'type': 'text', 'value': '立麦'},
                              {'name': '住址', 'type': 'text', 'value': '内部地址'}]}
    other = {**SCOPE, 'name': '同名', 'id': 'b'}
    api.save(projects=[{'id': 'show', 'name': '冬日展演'}, {'id': 'elsewhere', 'name': '其他项目'}],
             organizations=[{'id': 'o', 'name': '艺术团'}], players=[player, other])
    normal = api.json(EVENTS, query=SCOPE)
    assert 'players' not in normal
    api.json(EVENTS, 'POST', {**SCOPE, 'action': 'plan', 'order': ['b', 'a'], 'venue': '音乐厅',
                              'groupMode': 'categoryLevel', 'startsAt': '2026-12-29T10:00',
                              'breakEvery': 0, 'breakMinutes': 0, 'slotMinutes': 3,
                              'rosterRevision': normal['rosterRevision']})
    api.save(players=[{**player, 'stage': '决选'}, {**other, 'projectId': 'elsewhere'},
                      {**SCOPE, 'name': '后补', 'id': 'c', 'extraFields': [
                          {'name': '参赛组别', 'type': 'text', 'value': '青年组'},
                          {'name': '组别', 'type': 'text', 'value': '个人组'}]},
                      {**SCOPE, 'name': '其他赛段', 'stage': '决选', 'id': 'd'},
                      {**SCOPE, 'name': '其他项目', 'projectId': 'elsewhere', 'id': 'e'}])
    snapshot = api.snapshot()
    normal = api.json(EVENTS, query=SCOPE)
    result = api.json(EVENTS, query={**SCOPE, 'view': 'program'})
    players = result.pop('players')
    assert result == normal
    assert result['run']['projectId'] == SCOPE['projectId']
    assert [item['playerId'] for item in result['entries']] == ['b', 'a']
    assert [item['playerId'] for item in result['roster']] == ['c']
    assert [p['id'] for p in players] == ['a', 'c']
    assert [f['value'] for f in players[1]['extraFields']] == ['青年组', '个人组']
    assert players[0]['stage'] == '决选'
    assert players[0]['customFields'] == {'workName': '春光', 'instructor': '许老师', 'registrationScope': SCOPE}
    assert players[0]['extraFields'] == [{'name': '曲目', 'type': 'select', 'value': '曲目甲'},
                                        {'name': '舞台提示', 'type': 'text', 'value': '立麦'}]
    assert '内部' not in str(players) and '13800000000' not in str(players)
    assert api.snapshot() == snapshot


def test_blank_stages_are_available_in_program_only_and_scoped_to_one_project(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '新年联欢'}, {'id': 'other', 'name': '其他项目'}],
             players=[{'id': 'a', 'name': '待定', 'projectId': 'show', 'stage': ''},
                      {'id': 'b', 'name': '旧数据', 'projectId': 'show', 'stage': ''},
                      {'id': 'c', 'name': '初选', **SCOPE},
                      {'id': 'd', 'name': '其他项目', 'projectId': 'other', 'stage': ''}])
    store = import_module('server.database.store').data_store
    with store.db.transaction() as conn:
        conn.execute("UPDATE players SET stage=NULL WHERE id='b'")
    menu = api.json(EVENTS, query={'view': 'program'})['projects']
    stages = next(item for item in menu if item['id'] == 'show')['stages']
    assert {s['name']: s['count'] for s in stages} == {'': 2, '初选': 1}
    assert all(stage['name'] for p in api.json(EVENTS)['projects'] for stage in p['stages'])
    detail = api.json(EVENTS, query={'projectId': 'show', 'view': 'program', 'stage': ''})
    assert {p['id'] for p in detail['players']} == {'a', 'b'}
    assert {p['playerId'] for p in detail['roster']} == {'a', 'b'}
    assert all(not p['stage'] for p in detail['players'])
    assert detail['entries'] == [] and detail['run'] is None


def test_program_requires_event_read_permissions_but_does_not_require_edits(workflow_api, monkeypatch):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '活动'}], players=[{'id': 'p', 'name': '小禾', **SCOPE}])
    events = import_module('server.resources.events')
    for query in ({'view': 'program'}, {**SCOPE, 'view': 'program'}):
        api.json(EVENTS, query=query, authenticated=False, status=401)
        for denied in ('players', 'projects', 'organizations'):
            monkeypatch.setattr(events, 'has_permission',
                                lambda role, module, action: action == 'view' and module != denied)
            reply = api.json(EVENTS, query=query, status=403)
            assert '小禾' not in str(reply)
    monkeypatch.setattr(events, 'has_permission', lambda role, module, action: action == 'view')
    reply = api.json(EVENTS, query={**SCOPE, 'view': 'program'})
    assert reply['players'][0]['name'] == '小禾' and not reply['canEdit']


def test_sheet_projects_return_only_authorized_picker_fields_without_writable_versions(workflow_api, monkeypatch):
    api = workflow_api
    project = {'id': 'show', 'name': '展演', 'status': '进行中', 'startDate': '2026-12-28'}
    api.save(projects=[{**project, 'description': '私有', 'manager': '负责人', 'budget': 888,
                        'extraFields': [{'name': '联系人', 'type': 'text', 'value': '内部资料'}]}])
    api.json(LOAD, query=PROJECTS, authenticated=False, status=401)
    api.json(LOAD, query={**PROJECTS, 'sections': 'projects,players'}, status=400)
    routes = import_module('server.resources.routes')
    monkeypatch.setattr(routes, 'has_permission', lambda role, module, action: module == 'projects' and action == 'view')
    store = import_module('server.database.store').data_store
    with patch.object(store.projects, 'get_all', side_effect=AssertionError('full project load')):
        response = api.response(LOAD, query=PROJECTS)
    assert response['status'] == 200 and response['headers']['Cache-Control'] == 'no-store'
    assert response['body']['data'] == {'projects': [project]}
    monkeypatch.setattr(routes, 'has_permission', lambda role, module, action: module != 'projects')
    api.json(LOAD, query=PROJECTS, status=403)
