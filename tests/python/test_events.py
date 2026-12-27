from datetime import date
from importlib import import_module

import bcrypt
from test_business_workflow import workflow_api


PATH = '/api/data/events'
SCOPE = {'projectId': 'show', 'stage': '初赛'}


def seed(api):
    api.save(projects=[{'id': 'show', 'name': '冬季展演'}], organizations=[{'id': 'org', 'name': '青禾'}])
    api.save(players=[{'id': pid, 'name': '同名' if pid != 'c' else '另组', 'orgId': 'org',
                       'phone': '13800000001', 'category': '声乐', **SCOPE} for pid in 'abc'])
    state = api.json(PATH, query=SCOPE)
    assert 'phone' not in state['roster'][0]
    return {'action': 'plan', **SCOPE, 'order': ['b', 'a', 'c'], 'venue': '音乐厅',
            'groupMode': 'categoryLevel', 'slotMinutes': 3, 'breakEvery': 2, 'breakMinutes': 5,
            'startsAt': date.today().isoformat() + 'T09:00', 'rosterRevision': state['rosterRevision']}


def schedule(api):
    api.json(PATH, 'POST', seed(api))
    state = api.json(PATH, query=SCOPE)
    assert [p['playerId'] for p in state['entries']] == ['b', 'a', 'c']
    return state


def update(api, state, action, status=200, **kwargs):
    data = {'runId': state['run']['id'], 'revision': state['run']['revision'], 'action': action, **kwargs}
    reply = api.json(PATH, 'POST', data, status=status)
    if status == 200:
        state['run']['revision'] = reply['revision']
    return reply


def test_schedule_version_and_supplement(workflow_api):
    api = workflow_api
    api.json(PATH, authenticated=False, status=401)
    plan = seed(api)
    api.json(PATH, 'POST', {**plan, 'order': ['a', 'a', 'c']}, status=400)
    api.json(PATH, 'POST', {**plan, 'startsAt': '2026-02-31T12:30'}, status=400)
    api.json(PATH, 'POST', {**plan, 'slotMinutes': False}, status=400)
    api.json(PATH, 'POST', {**plan, 'rosterRevision': 'stale'}, status=409)
    api.json(PATH, 'POST', plan)
    state = api.json(PATH, query=SCOPE)
    first = state['entries'][0]['id']
    old = state['run']['revision']
    update(api, state, 'attendance', ids=[first], attendance='present')
    update(api, state, 'attendance', 409, ids=[first], attendance='absent', revision=old)
    api.json(PATH, 'POST', {**plan, 'runId': state['run']['id'], 'revision': state['run']['revision']}, status=409)
    api.save(players=[*api.snapshot()['players'], {'id': 'd', 'name': '迟报名', **SCOPE}])
    current = api.json(PATH, query=SCOPE)
    update(api, state, 'append', **SCOPE, rosterRevision=current['rosterRevision'], order=['d'])
    updated = api.json(PATH, query=SCOPE)
    assert [p['playerId'] for p in updated['entries']] == ['b', 'a', 'c', 'd']
    assert updated['entries'][0] == current['entries'][0]
    assert updated['entries'][0]['checkedAt']
    assert api.json('/api/data/workday')['sessions'][0]['stage'] == '初赛'


def test_scores_are_precise_atomic_and_only_for_attendees(workflow_api):
    api = workflow_api
    state = schedule(api)
    first, second, third = [p['id'] for p in state['entries']]
    update(api, state, 'attendance', ids=[first, second], attendance='present')
    for score in (False, -1, 10001, '99', 2.5):
        update(api, state, 'scores', 400, changes=[{'id': first, 'score': score}])
    update(api, state, 'attendance', ids=[third], attendance='absent')
    update(api, state, 'scores', 409, changes=[{'id': first, 'score': 9680}, {'id': third, 'score': 8990}])
    assert api.json(PATH, query=SCOPE)['entries'][0]['score'] is None
    update(api, state, 'scores', changes=[{'id': first, 'score': 0}, {'id': second, 'score': 10000}])
    update(api, state, 'attendance', 409, ids=[first], attendance='pending')
    assert api.json(PATH, query=SCOPE)['entries'][0]['score'] == 0
    update(api, state, 'scores', changes=[{'id': first, 'score': None}])
    update(api, state, 'attendance', ids=[first], attendance='pending')


def test_batch_advance_undo_and_following_stage(workflow_api):
    api = workflow_api
    state = schedule(api)
    ids = [p['id'] for p in state['entries']]
    update(api, state, 'attendance', ids=ids[:2], attendance='present')
    update(api, state, 'scores', changes=[{'id': key, 'score': 9325} for key in ids[:2]])
    update(api, state, 'advance', 409, ids=ids, nextStage='决赛')
    assert all(p['stage'] == '初赛' for p in api.snapshot()['players'])
    update(api, state, 'advance', 400, ids=ids[:2], nextStage='初赛')
    result = update(api, state, 'advance', ids=ids[:2], nextStage='决赛')
    first = next(p for p in api.snapshot()['players'] if p['id'] == 'b')
    assert first['stage'] == '决赛' and '93.25' in first['stageHistory'][0]['note']
    update(api, state, 'undo', batch=result['batch'])
    assert all(p['stage'] == '初赛' for p in api.snapshot()['players'])
    result = update(api, state, 'advance', ids=ids[:2], nextStage='决赛')
    final = api.json(PATH, query={**SCOPE, 'stage': '决赛'})
    api.json(PATH, 'POST', {**state['run'], 'action': 'plan', 'stage': '决赛',
                             'order': ['a', 'b'], 'rosterRevision': final['rosterRevision']})
    update(api, state, 'undo', 409, batch=result['batch'])
    assert len(api.json(PATH, query={**SCOPE, 'stage': '决赛'})['entries']) == 2


def test_event_snapshot_and_read_only_permissions(workflow_api):
    api = workflow_api
    state = schedule(api)
    first = state['entries'][0]['id']
    update(api, state, 'attendance', ids=[first], attendance='present')
    store = import_module('server.database.store').data_store
    snapshot = store.load_all_data()
    assert len(snapshot['eventRuns']) == 1 and len(snapshot['eventEntries']) == 3
    assert 'eventRuns' not in api.snapshot()
    assert not store.save_all_data({'eventRuns': [], '_snapshot': True})
    assert store.save_all_data({'eventEntries': [], 'eventRuns': [], '_snapshot': True})
    assert api.json(PATH, query=SCOPE)['run'] is None
    assert store.save_all_data({'eventRuns': snapshot['eventRuns'], 'eventEntries': snapshot['eventEntries']})
    assert api.json(PATH, query=SCOPE)['entries'][0]['attendance'] == 'present'
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    login = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'}, authenticated=False)
    api.token = login['access_token']
    assert not api.json(PATH)['canEdit']
    update(api, state, 'attendance', 403, ids=[first], attendance='absent')


def test_roster_change_prevents_cross_player_updates(workflow_api):
    api = workflow_api
    state = schedule(api)
    api.save(players=[{**p, 'name': '已更名'} if p['id'] == 'a' else p for p in api.snapshot()['players']])
    ids = [row['id'] for row in state['entries']]
    update(api, state, 'attendance', 409, ids=ids, attendance='present')
    entries = api.json(PATH, query=SCOPE)['entries']
    assert entries[1]['changed']
    assert all(r['attendance'] == 'pending' for r in entries)


def test_altered_history_keeps_the_entire_batch_intact(workflow_api):
    api = workflow_api
    state = schedule(api)
    ids = [row['id'] for row in state['entries']]
    update(api, state, 'attendance', ids=ids, attendance='present')
    update(api, state, 'scores', changes=[{'id': key, 'score': 9600} for key in ids])
    result = update(api, state, 'advance', ids=ids, nextStage='决赛')
    players = api.snapshot()['players']
    players[-1]['stageHistory'][-1]['note'] = '手动更正的晋级历史'
    api.save(players=players)
    update(api, state, 'undo', 409, batch=result['batch'])
    assert all(p['stage'] == '决赛' for p in api.snapshot()['players'])
    records = api.json(PATH, query={'playerId': 'c'})['records']
    assert records[0]['score'] == 9600 and records[0]['advancedTo'] == '决赛'
