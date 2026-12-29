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


def _score_imported(api, scope, order):
    roster = api.json(PATH, query=scope)
    api.json(PATH, 'POST', {'action': 'plan', **scope, 'order': order, 'venue': '展厅',
                            'groupMode': 'all', 'slotMinutes': 3, 'breakEvery': 0, 'breakMinutes': 0,
                            'startsAt': '2026-12-27T10:00', 'rosterRevision': roster['rosterRevision']})
    state = api.json(PATH, query=scope)
    ids = [e['id'] for e in state['entries']]
    update(api, state, 'attendance', ids=ids, attendance='present')
    update(api, state, 'scores', changes=[{'id': key, 'score': 9600} for key in ids])
    return state, ids


def test_imported_works_follow_player_ids_and_manual_corrections_take_priority(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '展演'}])
    payload = {'players': [
        {'name': '同名', 'project_id': 'show', 'customFields': {
            'workName': ' 晨光 ', 'instructor': '陈老师', 'private': '不应导入',
            'registrationScope': {'projectId': 'other', 'stage': '其他'}}},
        {'name': '同名', 'project_id': 'show', '作品名': '飞鸟', '指导教师': '周老师'},
        {'name': '旧格式'},
        {'name': '过长', 'project_id': 'show', 'workName': '曲' * 201},
        {'name': '不存在', 'project_id': 'missing'},
    ]}
    headers = {'X-Import-Id': 'registration-awards'}
    result = api.json('/api/import-players', 'POST', payload, headers=headers)
    assert api.json('/api/import-players', 'POST', payload, headers=headers) == result
    assert (result['imported'], result['failed']) == (3, 2)
    assert result['importedScopes'] == [{**SCOPE, 'count': 2}, {'projectId': '', 'stage': '初赛', 'count': 1}]
    players = api.snapshot()['players']
    assert not next(p for p in players if p['name'] == '旧格式').get('customFields')
    same = {p['customFields']['workName']: p for p in players if p['name'] == '同名'}
    assert same['晨光']['customFields'] == {'workName': '晨光', 'instructor': '陈老师', 'registrationScope': SCOPE}
    same['晨光']['customFields']['private'] = '不应出现在评奖中'
    api.save(players=players)
    state, ids = _score_imported(api, SCOPE, [same['飞鸟']['id'], same['晨光']['id']])
    report = request_awards(api, state)
    assert [(r['workName'], r['instructor']) for r in report['rows']] == [('飞鸟', '周老师'), ('晨光', '陈老师')]
    assert '不应出现在评奖中' not in str(report) and 'customFields' not in str(report)
    same['飞鸟']['customFields']['workName'] = '飞鸟第二版'
    api.save(players=players)
    request_awards(api, state, issue=report, status=409)
    edits = {ids[0]: {'workName': '', 'instructor': '手工补录'}, ids[1]: {'instructor': ''}}
    reviewed = request_awards(api, state, overrides=edits)
    result = request_awards(api, state, overrides=edits, issue=reviewed)
    assert (result['created'], result['missing']) == (2, 1)
    saved = api.snapshot()['certificates']
    issued = request_awards(api, state, overrides={ids[0]: {'workName': '不能改写'}})
    assert [(r['workName'], r['instructor']) for r in issued['rows']] == [('', '手工补录'), ('晨光', '')]
    assert saved == api.snapshot()['certificates']


def test_registration_scope_does_not_follow_a_player_to_another_round_or_project(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '展演'}, {'id': 'second', 'name': '另一个项目'}])
    api.json('/api/import-players', 'POST', {'players': [
        {'name': '小林', 'project_id': 'show', '作品名称': '春天', '指导老师': '陈老师'}]})
    player, = api.snapshot()['players']
    initial, ids = _score_imported(api, SCOPE, [player['id']])
    update(api, initial, 'advance', ids=ids, nextStage='决赛')
    assert request_awards(api, initial)['rows'][0]['workName'] == '春天'
    final, _ = _score_imported(api, {**SCOPE, 'stage': '决赛'}, [player['id']])
    row, = request_awards(api, final)['rows']
    assert row['state'] == 'ready' and not row['workName'] and not row['instructor']
    api.save(players=[{**player, 'projectId': 'second'}])
    other, _ = _score_imported(api, {**SCOPE, 'projectId': 'second'}, [player['id']])
    row, = request_awards(api, other)['rows']
    assert row['state'] == 'ready' and not row['workName'] and not row['instructor']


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


def test_number_settings_match_sync_and_keep_the_original_ledger(workflow_api):
    api = workflow_api
    state, _ = scored(api)
    settings = {'templates': {'national': '{code}-{year}-{seq:4}-8', 'province': 'P{seq}'},
                'numbering': {'national': {'code': 'YS', 'year': '2028', 'start': 5, 'step': 2},
                              'province': {'start': 50, 'step': 5}}}
    previous = {'sessionId': 'old', 'certNumber': 'YS-2028-0010-8', 'playerName': '上届',
                'certRound': '其他阶段'}
    api.save(certSettings=settings, certificates=[previous])
    preview = request_awards(api, state, POINTS)
    assert [r['certNumber'] for r in preview['rows']] == ['YS-2028-0012-8', 'YS-2028-0014-8', 'YS-2028-0016-8']
    assert request_awards(api, state)['rows'][0]['certNumber'] == 'P50'
    settings['numbering']['national']['step'] = 0
    api.save(certSettings=settings)
    request_awards(api, state, POINTS, status=400)
    settings['numbering']['national']['step'] = 3
    api.save(certSettings=settings)
    request_awards(api, state, POINTS, issue=preview, status=409)
    new = request_awards(api, state, POINTS)
    assert request_awards(api, state, POINTS, issue=new)['created'] == 3
    assert {r['certNumber'] for r in api.snapshot()['certificates']} == {
        'YS-2028-0010-8', 'YS-2028-0013-8', 'YS-2028-0016-8', 'YS-2028-0019-8'}


def test_repeat_sequence_continues_after_highest_exact_number_in_other_batches(workflow_api):
    api = workflow_api
    state, _ = scored(api)
    settings = {'templates': {'national': 'A{seq:2}{seq:4}8', 'province': 'A{seq:2}-{seq:4}'},
                'numbering': {'national': {'step': 2}}}
    previous = [{'sessionId': 'old', 'certNumber': n}
                for n in ['A99909998', 'A99910008', 'A09-0009', 'A99-0009']]
    api.save(certSettings=settings, certificates=previous)
    regular = request_awards(api, state)
    assert regular['rows'][0]['certNumber'] == 'A10-0010'
    preview = request_awards(api, state, POINTS)
    expected = ['A100110018', 'A100310038', 'A100510058']
    assert [r['certNumber'] for r in preview['rows']] == expected
    request_awards(api, state, POINTS, issue=preview)
    assert {r['certNumber'] for r in api.snapshot()['certificates']} == {
        *expected, *(r['certNumber'] for r in previous)}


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
