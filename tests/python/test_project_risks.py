"""Project preflight over real JWT, events and a private SQLite fixture."""
from importlib import import_module

from test_business_workflow import workflow_api
from test_events import PATH as EVENTS, schedule, update

PATH = '/api/data/project-risks'
PROJECT = {'projectId': 'show'}


def test_risks_require_exact_scope_and_event_permissions(workflow_api, monkeypatch):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '冬季'}])
    api.json(PATH, query=PROJECT, authenticated=False, status=401)
    for query in ({}, {'projectId': ' '}, {'projectId': 'a' * 501}, {**PROJECT, 'stage': '初赛'}):
        api.json(PATH, query=query, status=400)
    api.json(PATH + '?projectId=show&projectId=other', status=400)
    api.json(PATH, query={'projectId': 'other'}, status=404)
    result = api.response(PATH, query=PROJECT)
    assert result['headers']['Cache-Control'] == 'no-store'
    assert result['body']['stages'] == [] and result['body']['registered'] == 0
    permissions = import_module('server.resources.events')
    for denied in ('players', 'organizations'):
        monkeypatch.setattr(permissions, 'has_permission', lambda role, module, action: module != denied)
        api.json(PATH, query=PROJECT, status=403)


def test_duplicate_groups_exclude_blank_keys_distinct_cards_and_other_projects(workflow_api):
    api = workflow_api
    card = '00000020000101003X'
    other = '000000200001010005'
    api.save(projects=[{'id': pid, 'name': '项目'} for pid in ('show', 'other')],
             organizations=[{'id': oid, 'name': '合作机构'} for oid in ('one', 'two')])

    def player(key, name, number='', org='one', project='show'):
        return {'id': key, 'projectId': project, 'name': name, 'idCard': number, 'orgId': org}

    api.save(players=[
        player('a', '同名甲', card), player('b', '同名甲', other),
        player('c', '同名乙', card.lower()), player('d', '同名乙'), player('e', '同名乙'),
        player('f', '同名甲', org='two'), player('g', '同名甲', other, project='other'),
        player('h', '无机构', org=''), player('i', '无机构', org=''),
    ])
    before = api.snapshot()['_revisions']
    result = api.json(PATH, query=PROJECT)
    assert result == {
        'success': True, 'projectId': 'show', 'registered': 8,
        'duplicateCardGroups': 1, 'sameNameGroups': 1, 'stages': [], 'scheduled': 0, 'present': 0,
        'unscored': 0, 'advanced': 0, 'promotionConflicts': 0,
    }
    assert api.snapshot()['_revisions'] == before


def test_preflight_preserves_zero_scores_and_tracks_the_original_promotion_batch(workflow_api):
    api = workflow_api
    state = schedule(api)
    first, second, third = [e['id'] for e in state['entries']]
    update(api, state, 'attendance', ids=[first, second], attendance='present')
    update(api, state, 'attendance', ids=[third], attendance='absent')
    update(api, state, 'scores', changes=[{'id': first, 'score': 0}])
    update(api, state, 'advance', ids=[first], nextStage='复赛')
    scope = {**PROJECT, 'stage': '复赛'}
    roster = api.json(EVENTS, query=scope)
    api.json(EVENTS, 'POST', {**state['run'], **scope, 'action': 'plan', 'order': ['b'],
                             'rosterRevision': roster['rosterRevision']})
    semifinal = api.json(EVENTS, query=scope)
    entry = semifinal['entries'][0]['id']
    update(api, semifinal, 'attendance', ids=[entry], attendance='present')
    update(api, semifinal, 'scores', changes=[{'id': entry, 'score': 9760}])
    update(api, semifinal, 'advance', ids=[entry], nextStage='决赛')
    report = api.json(PATH, query=PROJECT)
    assert report['scheduled'] == 4 and report['present'] == 3
    assert report['unscored'] == 1 and report['advanced'] == 2 and report['promotionConflicts'] == 0
    initial = next(s for s in report['stages'] if s['name'] == '初赛')
    assert initial['unscored'] == 1 and initial['advanced'] == 1
    assert all(value not in str(report) for value in ('同名', '青禾', '音乐厅', '13800000001', '9760', first))
    players = api.snapshot()['players']
    promoted = next(p for p in players if p['id'] == 'b')
    first_move, second_move = promoted['stageHistory']
    for history in ([second_move], [first_move, first_move, second_move],
                    [{**first_move, 'stage': '其他'}, second_move]):
        promoted['stageHistory'] = history
        api.save(players=players)
        report = api.json(PATH, query=PROJECT)
        assert report['promotionConflicts'] == 1
        assert next(s for s in report['stages'] if s['name'] == '初赛')['promotionConflicts'] == 1
    api.save(players=[p for p in players if p['id'] != 'b'])
    assert api.json(PATH, query=PROJECT)['promotionConflicts'] == 2
