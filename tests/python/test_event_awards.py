import importlib

import bcrypt

from test_business_workflow import workflow_api
from test_events import SCOPE, PATH, schedule, update

AWARDS = '/api/data/event-awards'
RANK = {'mode': 'rank', 'round': '省级展演', 'tiers': [{'name': '一等奖', 'limit': 1}, {'name': '二等奖', 'limit': 2}]}
POINTS = {'mode': 'score', 'round': '全国展演', 'tiers': [{'name': '金奖', 'limit': 9800}, {'name': '优秀奖', 'limit': 0}]}


def scored(api):
    state = schedule(api)
    ids = [r['id'] for r in state['entries']]
    update(api, state, 'attendance', attendance='present', ids=ids)
    update(api, state, 'scores', changes=[{'id': key, 'score': points}
                                         for key, points in zip(ids, [9800, 9800, 0])])
    return state, ids


def request_awards(api, state, policy=RANK, *, issue=None, overrides=None, status=200):
    args = {'runId': state['run']['id'], 'revision': state['run']['revision'],
            'action': 'issue' if issue else 'preview', 'overrides': overrides or {}}
    if policy is not None:
        args['policy'] = policy
    if issue:
        args['previewVersion'] = issue['previewVersion']
    return api.json(AWARDS, 'POST', args, status=status)


def test_ties_adjustments_and_provenance(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    preview = request_awards(api, state)
    assert [r['rank'] for r in preview['rows']] == [1, 1, 3]
    assert [r['state'] for r in preview['rows']] == ['ready', 'ready', 'skip']
    edits = {ids[0]: {'workName': '星空', 'instructor': '周老师'}, ids[1]: {'award': ''}, ids[2]: {'award': '二等奖'}}
    preview = request_awards(api, state, overrides=edits)
    assert not api.snapshot()['certificates']
    result = request_awards(api, state, overrides=edits, issue=preview)
    assert (result['created'], result['missing']) == (2, 1)
    snapshot = api.snapshot()
    certs = {c['playerId']: c for c in snapshot['certificates']}
    assert set(certs) == {'b', 'c'}
    assert certs['b']['certNumber'] == preview['rows'][0]['certNumber']
    assert certs['b']['workName'] == '星空' and certs['b']['instructor'] == '周老师'
    assert certs['c']['award'] == '二等奖' and certs['c']['missingWorkName']
    assert certs['b']['sessionId'] == result['sessionId']
    metadata = snapshot['certSettings']['sessionMeta'][result['sessionId']]
    assert metadata['awardPolicy'] == RANK
    assert metadata['eventId'] == state['run']['id']
    assert metadata['eventResults'][ids[2]]['score'] == 0
    request_awards(api, state, overrides=edits, issue=preview, status=409)
    assert len(api.snapshot()['certificates']) == 2
    report = request_awards(api, state, policy=None)
    assert [r['state'] for r in report['rows']] == ['issued', 'skip', 'issued']
    assert report['rows'][1]['held']
    resumed = request_awards(api, state, overrides={ids[1]: {'award': None}})
    assert resumed['rows'][1]['state'] == 'ready' and not resumed['rows'][1]['held']
    assert not any(r['review'] for r in report['rows'])
    update(api, state, 'scores', changes=[{'id': ids[0], 'score': 9700}])
    assert request_awards(api, state)['rows'][0]['review']


def test_score_cutoffs_existing_certificates_and_change_between_preview_and_save(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    api.save(certSettings={'templates': {'national': 'NO-{year}-{seq:3}-A'}, 'defaults': {'year': 2027}},
             certificates=[{'sessionId': 'imported', 'certNumber': 'NO-2027-010-A', 'playerId': 'b',
                            'projectId': 'show', 'award': '已打印', 'certRound': '全国展演'}])
    preview = request_awards(api, state, POINTS)
    assert [r['award'] for r in preview['rows']] == ['已打印', '金奖', '优秀奖']
    assert preview['rows'][0]['state'] == 'existing'
    assert preview['rows'][1]['certNumber'] == 'NO-2027-011-A'
    api.save(certificates=[*api.snapshot()['certificates'], {'sessionId': 's2', 'certNumber': 'NO-2027-011-A'}])
    request_awards(api, state, POINTS, issue=preview, status=409)
    assert len(api.snapshot()['certificates']) == 2
    preview = request_awards(api, state, POINTS)
    assert preview['rows'][1]['certNumber'] == 'NO-2027-012-A'
    update(api, state, 'advance', ids=ids[:1], nextStage='决赛')
    request_awards(api, state, POINTS, issue=preview, status=409)
    assert len(api.snapshot()['certificates']) == 2


def test_unscored_unverified_and_ineligible_do_not_issue(workflow_api):
    api = workflow_api
    state = schedule(api)
    ids = [r['id'] for r in state['entries']]
    update(api, state, 'attendance', attendance='present', ids=[ids[0]])
    update(api, state, 'attendance', attendance='absent', ids=[ids[1]])
    report = request_awards(api, state, overrides={key: {'award': '一等奖'} for key in ids})
    assert [r['state'] for r in report['rows']] == ['unscored', 'absent', 'pending']
    update(api, state, 'scores', changes=[{'id': ids[0], 'score': 9200}])
    api.save(certificates=[{'certNumber': 'A-1', 'sessionId': 'legacy', 'playerName': '同名', 'orgName': '青禾'}])
    assert request_awards(api, state)['rows'][0]['state'] == 'ambiguous'
    api.save(certificates=[], players=[{**p, 'name': '更名'} if p['id'] == 'b' else p for p in api.snapshot()['players']])
    assert request_awards(api, state)['rows'][0]['state'] == 'changed'
    assert not api.snapshot()['certificates']


def test_bad_rules_stale_preview_and_readonly(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    api.json(AWARDS, 'POST', {}, authenticated=False, status=401)
    request_awards(api, state, {**POINTS, 'tiers': [{'name': 'A', 'limit': 10001}]}, status=400)
    request_awards(api, state, {**RANK, 'tiers': RANK['tiers'][::-1]}, status=400)
    request_awards(api, state, overrides={ids[0]: {'award': '其它'}}, status=400)
    preview = request_awards(api, state)
    request_awards(api, state, issue=preview, overrides={ids[1]: {'award': ''}}, status=409)
    store = importlib.import_module('server.database.store').data_store
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    login = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'}, authenticated=False)
    api.token = login['access_token']
    request_awards(api, state, issue=preview, status=403)
    assert not api.snapshot()['certificates']
