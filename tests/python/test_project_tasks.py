import importlib

from test_business_workflow import create_project_and_player, png_fixture, workflow_api

DESK = '/api/data/project-tasks'
SCAN = '/api/data/material-check'


def test_choose_running_project_without_falling_back_from_stale_or_exposing_finance(workflow_api, monkeypatch):
    api = workflow_api
    api.json(DESK, authenticated=False, status=401)
    api.json(SCAN, authenticated=False, status=401)
    assert api.json(DESK)['report'] is None
    api.save(projects=[{'id': 'p', 'name': '同名', 'type': '培训活动', 'status': '进行中'},
                       {'id': 'q', 'name': '同名', 'type': '艺术展演', 'status': '筹备中'}],
             players=[{'id': 's', 'name': '私密姓名', 'projectId': 'p', 'stage': '初赛'},
                      {'id': 't', 'name': '其他姓名', 'projectId': 'q', 'stage': '初赛'}],
             certificates=[{'sessionId': 's', 'certNumber': '001', 'projectId': 'p', 'orgName': '甲'},
                           {'sessionId': 's', 'certNumber': '002', 'projectId': 'q', 'orgName': '乙'},
                           {'sessionId': 's', 'certNumber': '003', 'projectId': 'p', 'award': '退赛'}])
    data = api.json(DESK)
    assert data['projectId'] == 'p' and data['canImport']
    assert [(p['id'], p['type']) for p in data['projects']] == [('p', '培训活动'), ('q', '艺术展演')]
    assert '私密姓名' not in str(data) and 'finance' not in data['report']
    report = data['report']
    assert report['participation']['registered'] == report['unassigned'] == 1
    assert 'organizations' not in report['participation']
    assert report['certificates']['active'] == report['certificates']['withdrawn'] == 1
    assert report['certificates']['batches'][0]['unpacked'] == 1
    assert api.json(DESK, query={'projectId': 'q'})['report']['certificates']['withdrawn'] == 0
    stale = api.json(DESK, query={'projectId': 'gone'})
    assert stale['unavailable'] and stale['report'] is None
    module = importlib.import_module('server.resources.project_tasks')
    monkeypatch.setattr(module, 'can_view_events', lambda role: False)
    limited = api.json(DESK)
    assert not limited['canImport'] and 'participation' not in limited['report'] and 'unassigned' not in limited['report']
    api.json(SCAN, query={'projectId': 'p'}, status=403)


def test_materials_are_checked_on_request_only_and_unknown_is_not_missing(workflow_api, monkeypatch):
    api = workflow_api
    project, _, player = create_project_and_player(api)
    query = {'projectId': project['id']}
    api.json(SCAN, status=400)
    api.json(SCAN, query={'projectId': 'gone'}, status=404)
    api.json(SCAN, query={**query, 'stage': '不存在'}, status=404)
    api.save(players=[player, {**player, 'id': 'second', 'name': '未配置', 'stage': '未设置'}])
    data = api.json(SCAN, query=query)
    assert data['registered'] == 2 and data['missingPeople'] == data['missingItems'] == data['unconfigured'] == 1
    scoped = {**query, 'stage': '初赛'}
    def upload(stage):
        api.upload('/api/upload', {'playerName': player['name'], 'materialType': '照片', 'stage': stage,
                                  'title': '资料'}, '照片.png', png_fixture(), 'image/png')
    upload('复赛')
    assert api.json(SCAN, query=scoped)['missingItems'] == 1
    upload('初赛')
    checked = api.json(SCAN, query=scoped)
    assert checked['registered'] == checked['ready'] == 1 and checked['missingItems'] == 0
    assert '验收选手' not in str(checked) and '照片.png' not in str(checked)
    api.save(projects=[project, {'id': 'other', 'name': '另一个项目'}],
             players=[player, {**player, 'projectId': 'other', 'id': 'twin'}])
    assert api.json(SCAN, query=scoped)['ambiguous'] == 1
    router = importlib.import_module('server.materials.routes').MaterialsRouter
    def fail(*args):
        raise OSError('不可读取')
    monkeypatch.setattr(router, '_scan_entity', fail)
    assert api.json(DESK, query=query)['report']['participation']['registered'] == 1
    failed = api.json(SCAN, query=scoped)
    assert failed['failed'] == 1 and failed['missingPeople'] == failed['ready'] == 0
