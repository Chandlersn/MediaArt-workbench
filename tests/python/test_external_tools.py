"""Exercise the external-tool API via JWT, the real router and a temporary SQLite store."""
from importlib import import_module

import bcrypt

from test_business_workflow import workflow_api


PATH = '/api/data/external-tools'
HANDOFF = '/api/print/handoff'
PROJECTS = [{'id': 'show', 'name': '冬季展演', 'description': '内部备注'}, {'id': 'other', 'name': '另一场'}]
CHECK = {'action': 'check_certificates', 'projectId': 'show', 'sessionId': 'winter'}
PREPARE = {**CHECK, 'action': 'prepare_review'}


def cert(number, **fields):
    return {'projectId': 'show', 'sessionId': 'winter', 'certNumber': number,
            'playerName': '选手姓名', 'workName': '作品名称', 'instructor': '指导老师',
            'orgName': '选送机构', 'award': '金奖', 'certRound': '省级展演', **fields}


def guarded_review(api, **filters):
    scope = {'projectId': 'show', 'sessionId': 'winter', **filters}
    checked = api.json(PATH, 'POST', {'action': 'check_certificates', **scope})
    prepared = api.json(PATH, 'POST', {'action': 'prepare_review', **scope})
    assert prepared['canReview'] and prepared['revision'] == checked['revision']
    return {'sessionId': scope['sessionId'], 'certNumbers': prepared['certNumbers'],
            'guard': {**scope, 'revision': prepared['revision']}}


def test_project_and_batch_pages_are_scoped_and_minimal(workflow_api):
    api = workflow_api
    projects = [{'id': f'p{i}', 'name': f'项目{i}'} for i in range(29)]
    api.save(projects=[*PROJECTS, *projects],
             certSettings={'sessionMeta': {
                 'winter': {'kind': 'event', 'projectId': 'show', 'stage': '初赛', 'name': '冬季评奖',
                            'eventResults': {'hidden': '个人记录'}},
                 'b0': {'kind': 'event', 'projectId': 'other', 'stage': '决赛'},
             }},
             certificates=[cert('001'), cert('002', award='银奖', certRound='全国展演'),
                           cert('003', projectId='other', award='其他奖', certRound='其他赛段'),
                           cert('004', sessionId=''), cert('005', sessionId='legacy-import'),
                           cert('006', award='已退赛'),
                           *(cert('007', sessionId=f'b{i}') for i in range(29))])
    before = api.snapshot()['_revisions']
    params = {'action': 'list_projects'}
    page = api.response(PATH, 'POST', params)
    assert page['headers']['Cache-Control'] == 'no-store'
    first = page['body']
    assert first['total'] == 31 and len(first['projects']) == 30 and first['offset'] == 0
    second = api.json(PATH, 'POST', {**params, 'offset': 30})
    assert second['offset'] == 30 and len(second['projects']) == 1
    assert len({p['projectId'] for p in first['projects'] + second['projects']}) == 31
    for query in ('show', '冬季'):
        assert api.json(PATH, 'POST', {**params, 'query': query})['projects'] == [
            {'projectId': 'show', 'name': '冬季展演'}]
    assert api.json(PATH, 'POST', {**params, 'query': '%_'})['total'] == 0
    params = {'action': 'list_batches', 'projectId': 'show'}
    first = api.json(PATH, 'POST', params)
    second = api.json(PATH, 'POST', {**params, 'offset': 30})
    assert first['total'] == second['total'] == 31
    assert len(first['batches']) == 30 and len(second['batches']) == 1
    batches = {b['sessionId']: b for b in first['batches'] + second['batches']}
    assert len(batches) == 31
    assert batches['winter'] == {
        'sessionId': 'winter', 'name': '冬季评奖', 'stage': '初赛', 'total': 3,
        'rounds': sorted(['全国展演', '省级展演']), 'awards': sorted(['金奖', '银奖']),
    }
    assert batches['b0']['stage'] == ''
    assert batches['legacy-import']['total'] == 2 and batches['legacy-import']['name'] == '历史导入'
    assert api.snapshot()['_revisions'] == before


def test_checks_exclude_withdrawals_and_bind_review_to_current_content(workflow_api):
    api = workflow_api
    records = [cert('003', workName='　', instructor=' ', orgName='', receivingOrg='代收机构'),
               cert('002', isWithdrawn=1, playerName='', workName='', orgName=''),
               cert('001'), cert('004', award='已退赛'), cert('005', award='银奖'),
               cert('006', certRound='全国展演'), cert('001', sessionId='other'),
               cert('007', projectId='other')]
    api.save(projects=PROJECTS, certificates=records)
    before = api.snapshot()['_revisions']
    summary = api.json(PATH, 'POST', CHECK)
    assert summary['total'] == 6 and summary['withdrawn'] == 2
    scope = {'round': '省级展演', 'award': '金奖'}
    summary = api.json(PATH, 'POST', {**CHECK, **scope})
    revision = summary['revision']
    assert summary == {'success': True, 'total': 3, 'withdrawn': 1, 'eligible': 2,
                       'missingName': 0, 'missingWork': 1, 'missingInstructor': 1, 'missingOrg': 1,
                       'canReview': True, 'revision': revision}
    prepared = api.json(PATH, 'POST', {**PREPARE, **scope})
    assert prepared == {**summary, 'batchName': '批次 nter', 'certNumbers': ['001', '002', '003']}
    assert api.snapshot()['_revisions'] == before
    records[-1]['playerName'] = '不在此范围'
    api.save(certificates=records[::-1])
    assert api.json(PATH, 'POST', {**CHECK, **scope}) == summary
    records[2]['instructor'] = '改成另一位老师'
    api.save(certificates=records)
    changed = api.json(PATH, 'POST', {**CHECK, **scope})
    assert changed['revision'] != revision and changed['missingInstructor'] == summary['missingInstructor']
    records[2]['isWithdrawn'] = 1
    api.save(certificates=records)
    assert api.json(PATH, 'POST', {**CHECK, **scope})['revision'] != changed['revision']


def test_empty_incomplete_ambiguous_and_oversized_scopes_block_review(workflow_api):
    api = workflow_api
    api.save(projects=PROJECTS, certificates=[
        cert('001', sessionId=''), cert('001', sessionId='legacy-import', projectId='other'),
        cert('002', award='金奖', playerName='　'), cert('003', award='退赛'),
        cert('004', sessionId='same'), cert('004', sessionId='different'),
    ])
    for condition, total in (({'award': '金'}, 0), ({'award': '金奖'}, 1), ({'award': '退赛'}, 1),
                             ({'sessionId': 'legacy-import'}, 1)):
        answer = api.json(PATH, 'POST', {**PREPARE, **condition})
        assert answer['total'] == total and answer['canReview'] is False
        assert 'certNumbers' not in answer and 'batchName' not in answer
    assert api.json(PATH, 'POST', CHECK)['missingName'] == 1
    assert api.json(PATH, 'POST', {**PREPARE, 'sessionId': 'same'})['certNumbers'] == ['004']
    store = import_module('server.database.store').data_store
    with store.db.transaction() as conn:
        conn.executemany("""INSERT INTO certificates (cert_number,session_id,project_id,player_name)
                            VALUES (?,'huge','show','测试')""", ((str(i),) for i in range(10001)))
    large = api.json(PATH, 'POST', {**PREPARE, 'sessionId': 'huge'})
    assert not large['canReview'] and large['total'] == 10001 and 'certNumbers' not in large


def test_handoff_accepts_only_the_complete_checked_project_batch_and_filters(workflow_api):
    api = workflow_api
    api.save(projects=PROJECTS, certificates=[
        cert('003'), cert('001'), cert('002', isWithdrawn=1), cert('004', award='银奖'),
        cert('005', certRound='全国展演'), cert('006', projectId='other'),
        cert('001', sessionId='spring', playerName='另一批同号'),
    ])
    before = api.snapshot()['_revisions']
    packet = guarded_review(api, award='金奖', round='省级展演')
    numbers, guard = packet['certNumbers'], packet['guard']
    assert numbers == ['001', '002', '003']
    result = api.json(HANDOFF, 'POST', packet)
    assert [row[0] for row in result['rows']] == ['001', '003']
    assert result['withdrawn'] == ['002'] and '另一批同号' not in str(result)
    for selected in (numbers[:2], ['001', '003'], numbers[::-1], numbers + ['004'],
                     numbers + ['005'], numbers + ['006']):
        error = api.json(HANDOFF, 'POST', {**packet, 'certNumbers': selected}, status=409)
        assert 'rows' not in error
    for altered in ({'projectId': 'other'}, {'award': '银奖'}, {'round': '全国展演'}, {'revision': '旧版本'}):
        api.json(HANDOFF, 'POST', {**packet, 'guard': {**guard, **altered}}, status=409)
    for invalid in (None, {}, {**guard, 'projectId': ''}, {**guard, 'round': []},
                    {**guard, 'sessionId': 'spring'}):
        api.json(HANDOFF, 'POST', {**packet, 'guard': invalid}, status=400)
    api.json(HANDOFF, 'POST', packet, authenticated=False, status=401)
    assert api.snapshot()['_revisions'] == before


def test_guard_rechecks_current_values_and_detects_new_matches_and_withdrawals(workflow_api):
    api = workflow_api
    rows = [cert('001'), cert('002', award='银奖')]
    api.save(projects=PROJECTS, certificates=rows)
    packet = guarded_review(api, award='金奖')
    rows[1]['instructor'] = '范围外修改'
    api.save(certificates=rows)
    assert api.json(HANDOFF, 'POST', packet)['rows'][0][5] == '作品名称'
    rows[0]['workName'] = '更新后的作品'
    api.save(certificates=rows)
    api.json(HANDOFF, 'POST', packet, status=409)
    packet = guarded_review(api, award='金奖')
    assert api.json(HANDOFF, 'POST', packet)['rows'][0][5] == '更新后的作品'
    rows[1]['award'] = '金奖'
    api.save(certificates=rows)
    api.json(HANDOFF, 'POST', packet, status=409)
    packet = guarded_review(api, award='金奖')
    rows[1]['isWithdrawn'] = 1
    api.save(certificates=rows)
    api.json(HANDOFF, 'POST', packet, status=409)


def test_review_cannot_reuse_orphaned_ledger_after_project_deletion(workflow_api):
    api = workflow_api
    api.save(projects=PROJECTS, certificates=[cert('001')])
    packet = guarded_review(api)
    assert api.json(HANDOFF, 'POST', packet)['rows'][0][0] == '001'
    api.save(projects=PROJECTS[1:])
    api.json(PATH, 'POST', PREPARE, status=404)
    assert api.snapshot()['certificates'][0]['certNumber'] == '001'
    api.json(HANDOFF, 'POST', packet, status=409)


def test_exact_input_and_authorization_are_required(workflow_api, monkeypatch):
    api = workflow_api
    api.save(projects=PROJECTS, certificates=[cert('001')])
    for invalid in ([], {}, {'action': []}, {'action': 'print'}, {'action': 'check_certificates'},
                    {**CHECK, 'sessionId': '  '}, {**CHECK, 'projectId': 1},
                    {**CHECK, 'award': None}, {**CHECK, 'round': ''}, {**CHECK, 'org': 'x'},
                    {**CHECK, 'award': '金\n奖'}, {**CHECK, 'round': '省级\u0080展演'},
                    {**CHECK, 'offset': 1}, {**CHECK, 'award': 'x' * 501},
                    {'action': 'list_projects', 'query': ' '}, {'action': 'list_projects', 'query': 'x' * 201},
                    {'action': 'list_projects', 'offset': False}, {'action': 'list_projects', 'offset': -1},
                    {'action': 'list_batches', 'projectId': 'show', 'query': 'x'}):
        api.json(PATH, 'POST', invalid, status=400)
    api.json(PATH, 'POST', body=b'{"action":"list_projects","query":"\\ud800"}', status=400)
    api.json(PATH, 'POST', CHECK, query={'award': '金奖'}, status=400)
    api.json(PATH, 'POST', {**CHECK, 'projectId': 'missing'}, status=404)
    api.json(PATH, 'POST', {**CHECK, 'projectId': 'other'}, status=404)
    api.json(PATH, 'POST', PREPARE, authenticated=False, status=401)
    store = import_module('server.database.store').data_store
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    api.token = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'},
                         authenticated=False)['access_token']
    matrix = import_module('server.utils.permissions')._ROLE_MATRIX_CACHE
    monkeypatch.setitem(matrix, 'viewer', {'players': ['view']})
    for body in ({'action': 'list_projects'}, {'action': 'list_batches', 'projectId': 'show'}, CHECK, PREPARE):
        api.json(PATH, 'POST', body, status=403)
    monkeypatch.setitem(matrix, 'viewer', {'projects': ['view']})
    assert api.json(PATH, 'POST', CHECK)['eligible'] == 1
