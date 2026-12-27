from importlib import import_module
import json

import bcrypt
from test_business_workflow import workflow_api
from test_delivery import change, pack, read, rows, ship
from test_events import schedule, update

PATH = '/api/data/project-report'


def report(api, project='show'):
    return api.json(PATH, query={'projectId': project})['report']


def test_empty_default_and_removed_project(workflow_api):
    api = workflow_api
    api.json(PATH, authenticated=False, status=401)
    assert api.json(PATH)['report'] is None
    api.save(projects=[{'id': 'show', 'name': '展演', 'description': '内部备注'}])
    data = api.json(PATH)
    assert data['projectId'] == 'show' and '内部备注' not in str(data)
    assert data['report']['participation']['stages'] == []
    assert data['report']['certificates']['active'] == 0
    api.json(PATH, query={'projectId': 'gone'}, status=404)


def test_stage_counts_preserve_history_and_zero_score(workflow_api):
    api = workflow_api
    state = schedule(api)
    ids = [e['id'] for e in state['entries']]
    update(api, state, 'attendance', ids=ids[:2], attendance='present')
    update(api, state, 'scores', changes=[{'id': ids[0], 'score': 0}])
    update(api, state, 'advance', ids=ids[:1], nextStage='决赛')
    players = api.snapshot()['players']
    next(p for p in players if p['id'] == 'c')['category'] = '舞蹈'
    api.save(players=[*players, {'id': 'late', 'name': '迟报名', 'projectId': 'show', 'stage': '初赛'},
                      {'id': 'blank', 'name': '待定', 'projectId': 'show', 'stage': '\t　 '}])
    original = api.snapshot()['_revisions']
    data = report(api)
    assert api.snapshot()['_revisions'] == original
    assert not any(v in str(data) for v in ('同名', '另组', '13800000001', ids[0], '迟报名'))
    p = data['participation']
    assert (p['registered'], p['scheduled'], p['unscheduled']) == (5, 3, 3)
    assert (p['present'], p['pending'], p['absent'], p['scored'], p['unscored']) == (2, 1, 0, 1, 1)
    assert p['advanced'] == p['changed'] == 1
    stages = {s['name']: s for s in p['stages']}
    assert stages['初赛']['registered'] == 3 and stages['初赛']['unscheduled'] == 1
    assert stages['决赛']['unscheduled'] == stages['']['unscheduled'] == 1
    assert [(o['name'], o['registered']) for o in p['organizations']] == [('青禾', 3), ('未填机构', 2)]
    update(api, state, 'attendance', ids=ids[2:], attendance='absent', status=409)


def test_certificate_states_per_project_and_batch(workflow_api):
    api = workflow_api
    projects = [{'id': k, 'name': k} for k in ('show', 'other')]

    def cert(n, **fields):
        return {'projectId': 'show', 'sessionId': 'winter', 'certNumber': n, 'award': '金奖',
                'receivingOrg': '青禾总校', 'playerName': '周林', **fields}

    api.save(projects=projects, certSettings={'sessionMeta': {'winter': {'name': '冬季展演'}}},
             certificates=[cert('001'), cert('001', sessionId='other', missingWorkName=1),
                           cert('002', receivingOrg='　'), cert('003', award='退赛'),
                           cert('004', isWithdrawn=1, missingWorkName=1), cert('005', sessionId=''),
                           cert('006', projectId='other', award='银奖')])
    ship(api, pack(api, rows(api)['001']))
    data = report(api)['certificates']
    assert data['active'] == 4 and data['withdrawn'] == 2
    assert (data['unpacked'], data['ready'], data['sent'], data['received'], data['missingOrg'],
            data['missingWork']) == (2, 0, 1, 0, 1, 1)
    assert data['awards'] == [{'name': '金奖', 'count': 4}]
    batches = {s['id']: s for s in data['batches']}
    assert batches['winter']['name'] == '冬季展演' and batches['winter']['sent'] == 1
    assert batches['other']['unpacked'] == batches['legacy-import']['unpacked'] == 1
    assert not any(k in json.dumps(data, ensure_ascii=False) for k in ('周林', '000321', '青禾总校', '银奖'))
    assert report(api, 'other')['certificates']['active'] == 1
    change(api, read(api)['deliveries'][0], 'receive')
    assert report(api)['certificates']['received'] == 1
    change(api, read(api)['deliveries'][0], 'cancel')
    updated = report(api)['certificates']
    assert updated['ready'] == 1 and updated['received'] == updated['sent'] == 0


def test_finance_by_project_in_cents_and_permission_gates(workflow_api, monkeypatch):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '展演'}, {'id': 'other', 'name': '其他'}])
    api.save(finances=[{'id': str(i), 'type': kind, 'projectId': project, 'category': '场地',
                        'amount': amount, 'note': '内部备注'}
                       for i, (kind, project, amount) in enumerate([
                           ('收入', 'show', 0.1), ('收入', 'show', 0.2), ('支出', 'show', 1.005),
                           ('收入', 'other', 500), ('待定', 'show', 1)])])
    finance = report(api)['finance']
    assert finance == {'count': 3, 'income': 30, 'expense': 101, 'invalid': 1,
                       'categories': [{'name': '场地', 'count': 3, 'income': 30, 'expense': 101}]}
    store = import_module('server.database.store').data_store
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    api.token = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'},
                         authenticated=False)['access_token']
    matrix = import_module('server.utils.permissions')._ROLE_MATRIX_CACHE
    monkeypatch.setitem(matrix, 'viewer', {'projects': ['view'], 'players': ['view']})
    assert set(report(api)) == {'generatedAt', 'certificates'}
    monkeypatch.setitem(matrix, 'viewer', {'finances': ['view']})
    api.json(PATH, status=403)
