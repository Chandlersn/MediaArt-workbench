"""Exercise independent certificate fields against isolated workbench databases."""
from importlib import import_module
import sqlite3

import pytest

from test_business_workflow import workflow_api
from test_event_awards import POINTS, _score_imported, request_awards, scored
from test_events import PATH, SCOPE, update
from test_external_tools import HANDOFF, guarded_review


SAVE = '/api/data/save'


def patch_cert(api, before, status=200, **fields):
    return api.json(SAVE, 'POST', {'_certificateEdit': {'before': before, 'changes': fields}},
                    status=status).get('certificate')


def export(api):
    return api.json('/api/data/export')['data']['certificates']


def dimensions(row):
    return tuple(row[k] for k in ('category', 'level', 'groupName', 'projectName'))


def test_preview_edits_and_issuance_never_change_ranking_or_use_ranking_labels(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    source = api.json(PATH, query=SCOPE)
    players = api.snapshot()['players']
    for p in players:
        if p['id'] == 'b':
            p['extraFields'] = [{'name': '组别', 'type': 'text', 'value': '旧名称'},
                                {'name': '参赛组别', 'type': 'text', 'value': ' 青年组 '},
                                {'name': '联系人', 'type': 'text', 'value': '内部信息'}]
        if p['id'] == 'a':
            p['extraFields'] = [{'name': '组别', 'type': 'text', 'value': '少儿组'}]
    api.save(players=players, projects=[{'id': 'show', 'name': '改名后'}])
    initial = request_awards(api, state, POINTS)
    assert '内部信息' not in str(initial)
    assert [dimensions(r) for r in initial['rows']] == [
        ('声乐', '', '青年组', '冬季展演'), ('声乐', '', '少儿组', '冬季展演'), ('声乐', '', '', '冬季展演')]
    edits = {ids[0]: {'category': '民歌', 'level': '八级', 'groupName': ''},
             ids[1]: {'category': '', 'level': '', 'groupName': '儿童组'}}
    for fields in ({'projectName': '伪造项目'}, {'groupName': []}, {'category': None},
                   {'level': '长' * 201}, {'groupName': 'xx\x00xx'}):
        request_awards(api, state, POINTS, overrides={ids[0]: fields}, status=400)
    changed = request_awards(api, state, POINTS, overrides=edits)
    assert changed['previewVersion'] != initial['previewVersion']
    assert [r['group'] for r in changed['rows']] == ['声乐 · 未填级别'] * 3
    assert [(r['rankCategory'], r['rankLevel']) for r in changed['rows']] == [('声乐', '')] * 3
    assert [r['rank'] for r in changed['rows']] == [1, 1, 3]
    assert [r['award'] for r in changed['rows']] == [r['award'] for r in initial['rows']]
    request_awards(api, state, POINTS, overrides=edits, issue=initial, status=409)
    result = request_awards(api, state, POINTS, overrides=edits, issue=changed)
    assert result['created'] == 3
    expected = [('民歌', '八级', '', '冬季展演'), ('', '', '儿童组', '冬季展演'), ('声乐', '', '', '冬季展演')]
    assert [dimensions(r) for r in changed['rows']] == expected
    assert [dimensions(c) for c in export(api)] == expected
    issued = request_awards(api, state, overrides={ids[0]: {'level': '无效修改'}})
    assert [dimensions(r) for r in issued['rows']] == expected
    assert all(r['state'] == 'issued' and r['certRound'] == '全国展演' for r in issued['rows'])
    assert api.json(PATH, query=SCOPE)['entries'] == source['entries']
    packet = api.json(HANDOFF, 'POST', {'sessionId': result['sessionId'],
                                       'certNumbers': [r['certNumber'] for r in changed['rows']]})
    assert [(r[8], r[9], r[2], r[10]) for r in packet['rows']] == expected


def test_group_scope_and_manual_clear_after_promotion(workflow_api):
    api = workflow_api
    player = {'id': 'user', 'name': '同名', 'category': '钢琴', 'level': '八级', **SCOPE,
              'customFields': {'registrationScope': SCOPE, 'workName': '原作品'},
              'extraFields': [{'name': '参赛组别', 'type': 'text', 'value': '少年组'}]}
    api.save(projects=[{'id': 'show', 'name': '展演'}], players=[player])
    state, ids = _score_imported(api, SCOPE, ['user'])
    first = request_awards(api, state)
    row, = first['rows']
    assert row['group'] == '全场' and dimensions(row) == ('钢琴', '八级', '少年组', '展演')
    explicit = request_awards(api, state, overrides={ids[0]: {'groupName': '全场'}})
    assert explicit['rows'][0]['groupName'] == '全场'
    player['extraFields'][0]['value'] = '青年组'
    api.save(players=[player])
    request_awards(api, state, issue=first, status=409)
    update(api, state, 'advance', ids=ids, nextStage='复赛')
    old, = request_awards(api, state)['rows']
    assert old['workName'] == '原作品' and not old['groupName']
    next_state, _ = _score_imported(api, {**SCOPE, 'stage': '复赛'}, ['user'])
    current, = request_awards(api, next_state)['rows']
    assert not current['groupName'] and not current['workName']
    edits = {ids[0]: {'category': '', 'level': '', 'groupName': ''}}
    preview = request_awards(api, state, overrides=edits)
    request_awards(api, state, overrides=edits, issue=preview)
    assert dimensions(export(api)[0]) == ('', '', '', '展演')


def test_existing_and_ambiguous_preview_uses_actual_certificate_fields(workflow_api):
    api = workflow_api
    state, _ = scored(api)
    first = {'certNumber': 'B', 'sessionId': 'winter', 'projectId': 'show', 'playerId': 'b',
             'playerName': '同名', 'category': '声乐', 'level': '八级', 'groupName': '少年组',
             'projectName': '项目原名', 'certRound': '省级展演'}
    second = {**first, 'certNumber': 'A', 'playerId': '', 'level': '十级', 'groupName': '青年组',
              'certRound': ''}
    api.save(certificates=[first, second])
    linked, ambiguous, _ = request_awards(api, state)['rows']
    assert linked['state'] == 'existing' and dimensions(linked) == dimensions(first)
    assert ambiguous['state'] == 'ambiguous' and dimensions(ambiguous) == dimensions(second)
    assert ambiguous['certRound'] == ''
    assert linked['orgName'] == '青禾' and linked['certOrgName'] == ''
    assert ambiguous['playerName'] == '同名' and ambiguous['certOrgName'] == ''


def test_issued_identity_edits_are_visible_for_review_without_changing_event(workflow_api):
    api = workflow_api
    state, _ = scored(api)
    preview = request_awards(api, state)
    assert all((r['playerName'], r['certOrgName']) == (r['name'], r['orgName']) for r in preview['rows'])
    request_awards(api, state, issue=preview)
    previous = request_awards(api, state)
    assert not any(r['review'] for r in previous['rows'])
    records = {r['playerId']: r for r in api.snapshot()['certificates']}
    patch_cert(api, records['b'], orgName='新选送机构')
    patch_cert(api, records['a'], playerName='更正后姓名')
    latest = request_awards(api, state)
    assert latest['previewVersion'] != previous['previewVersion']
    first, second, _ = latest['rows']
    assert all(r['state'] == 'issued' and r['review'] for r in (first, second))
    assert all((r['name'], r['orgName']) == ('同名', '青禾') for r in (first, second))
    assert (first['playerName'], first['certOrgName']) == ('同名', '新选送机构')
    assert (second['playerName'], second['certOrgName']) == ('更正后姓名', '青禾')


def test_event_import_id_never_overrules_conflicting_ids_and_legacy_blocks_reissue(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    old = {'certNumber': 'old', 'sessionId': 'winter', 'importId': 'event:' + ids[0],
           'projectId': 'show', 'playerId': 'b', 'playerName': '同名', 'orgName': '青禾',
           'certRound': '历史赛段'}
    collisions = [{**old, 'certNumber': 'wrong-project', 'projectId': 'other', 'playerName': '外项目姓名'},
                  {**old, 'certNumber': 'wrong-person', 'playerId': 'a', 'playerName': '另一位选手'}]
    api.save(certificates=collisions)
    preview = request_awards(api, state)
    assert [r['state'] for r in preview['rows']] == ['ready', 'ready', 'skip']
    assert '外项目姓名' not in str(preview) and '另一位选手' not in str(preview)
    for missing in ('projectId', 'playerId'):
        api.save(certificates=[*collisions, {**old, missing: ''}])
        first, second, _ = request_awards(api, state)['rows']
        assert first['state'] == 'ambiguous' and first['certNumber'] == 'old'
        assert second['state'] == 'ready'
    api.save(certificates=[*collisions, old])
    issued, _, _ = request_awards(api, state)['rows']
    assert issued['state'] == 'issued' and issued['certNumber'] == 'old'


def test_printer_review_version_tracks_each_field_and_patch_roundtrips(workflow_api):
    api = workflow_api
    initial = {'certNumber': '001', 'sessionId': 'winter', 'projectId': 'show', 'playerName': '小林',
               'category': '[1]', 'level': '{}', 'projectName': '初版项目', 'groupName': '初版组别'}
    api.save(projects=[{'id': 'show', 'name': '当前项目'}], certificates=[initial])
    row = api.snapshot()['certificates'][0]
    assert dimensions(row) == dimensions(initial)
    for name, value in zip(('category', 'level', 'groupName', 'projectName'), ('二胡', '九级', '少儿组', '音乐会')):
        packet = guarded_review(api)
        before = row
        row = patch_cert(api, before, **{name: value})
        assert row[name] == value
        patch_cert(api, before, 409, **{name: '已过期'})
        api.json(HANDOFF, 'POST', packet, status=409)
        patch_cert(api, row, 400, **{name: []})
        api.json(SAVE, 'POST', {'_revisions': api.snapshot()['_revisions'],
                                'certificates': [{**row, name: {}}]}, status=400)
    assert api.json(HANDOFF, 'POST', guarded_review(api))['rows'][0][-3:] == ['二胡', '九级', '音乐会']
    backup = api.json('/api/data/backup', 'POST', {})['backup_name']
    api.save(certificates=[])
    api.json('/api/data/restore', 'POST', {'backup_name': backup})
    assert export(api) == [row]


def test_legacy_projection_only_trusts_matched_entries_and_preserves_unrelated_writes(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    old = {'certNumber': '001', 'sessionId': 'event-winter', 'playerId': 'b', 'playerName': '同名',
           'projectId': 'show', 'sourceSheet': '初赛', 'groupName': '声乐 · 未填级别',
           'importId': 'event:' + ids[0]}
    records = [old, {**old, 'certNumber': '002', 'importId': 'event:' + ids[1], 'playerId': 'a',
                     'groupName': '少年 · A组'},
               {**old, 'certNumber': '003', 'importId': 'event:orphan'},
               {**old, 'certNumber': '004', 'importId': 'event:gone', 'isWithdrawn': 1},
               {**old, 'certNumber': '005', 'importId': 'import:custom'},
               {**old, 'certNumber': '006', 'playerId': 'wrong-person'},
               {**old, 'certNumber': '007', 'category': '', 'level': '', 'projectName': ''}]
    api.save(certificates=records)
    raw = export(api)
    ledger = api.snapshot()['certificates']
    assert dimensions(raw[0]) == (None, None, '声乐 · 未填级别', None)
    assert dimensions(ledger[0]) == ('声乐', '', '', '冬季展演')
    assert dimensions(ledger[1]) == ('声乐', '', '少年 · A组', '冬季展演')
    assert ledger[2:] == raw[2:]
    packet = api.json(HANDOFF, 'POST', {'sessionId': 'event-winter',
                                       'certNumbers': ['006', '001', '002', '003', '004', '005', '007']})
    assert packet['reviewGroups'] == ['006', '003'] and packet['withdrawn'] == ['004']
    assert [r[2] for r in packet['rows']] == [old['groupName'], '', '少年 · A组', *([old['groupName']] * 3)]
    assert packet['rows'][1][8:] == ['声乐', '', '冬季展演']
    assert dimensions(request_awards(api, state)['rows'][1]) == dimensions(ledger[1])
    assert export(api) == raw
    ledger[2]['instructor'] = '王老师'
    saved = api.save(certificates=ledger)
    assert api.snapshot()['_revisions']['certificates'] == saved['_revisions']['certificates']
    assert export(api)[:2] == raw[:2]
    updated = patch_cert(api, ledger[0], instructor='林老师')
    assert dimensions(updated) == dimensions(ledger[0])
    assert dimensions(export(api)[0]) == dimensions(raw[0])
    patch_cert(api, updated, level='九级')
    assert dimensions(export(api)[0]) == ('声乐', '九级', '', '冬季展演')


@pytest.mark.parametrize('composite', (False, True))
def test_upgrade_migrates_existing_sqlite_both_keys_idempotently(tmp_path, composite):
    db = import_module('server.database.db')
    path = tmp_path / 'certificates.db'
    key = "session_id TEXT, PRIMARY KEY(cert_number,session_id)" if composite else "PRIMARY KEY(cert_number)"
    with sqlite3.connect(path) as conn:
        conn.execute('CREATE TABLE certificates (cert_number TEXT, project_id TEXT, org_id TEXT, player_id TEXT, '
                     'group_name TEXT, award TEXT, cert_round TEXT, ' + key + ')')
        conn.execute("INSERT INTO certificates(cert_number, group_name) VALUES('001','少年组')")
        if composite:
            conn.execute("UPDATE certificates SET session_id='winter'")
    conn.close()
    for _ in range(2):
        store = db.DataStore(db.Database(path))
        try:
            record, = store.load_all_data({'certificates'})['certificates']
            assert record['sessionId'] == ('winter' if composite else 'legacy-import')
            assert dimensions(record) == (None, None, '少年组', None)
        finally:
            store.db.close_connection()
