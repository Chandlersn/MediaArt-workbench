import importlib
from unittest.mock import patch

import pytest

from test_business_workflow import workflow_api

SAVE = '/api/data/save'


def current_store():
    return importlib.import_module('server.database.store').data_store


def test_new_registration_is_one_insert_with_atomic_search_and_checks(workflow_api):
    api, store = workflow_api, current_store()
    api.save(players=[{'id': 'p', 'name': '已有'}], projects=[{'id': 'project', 'name': '演练'}])
    index = importlib.import_module('server.search.index')
    state = api.json('/api/data/load', query={'sections': 'players'})
    assert state['playerCreate'] and 'certificateEdit' not in state
    assert index.search(store.db, ['players'], '已有')
    payload = {'_playerCreate': {'name': '临时补录', 'projectId': 'project', 'orgId': ''}}
    api.json(SAVE, 'POST', payload, authenticated=False, status=401)
    for invalid in ({'id': 'p'}, {'phone': 'fail'}, {'name': ''}, {'orgId': 'gone'}, {'stageHistory': ['a']}):
        api.json(SAVE, 'POST', {'_playerCreate': {**payload['_playerCreate'], **invalid}}, status=400)
    api.json(SAVE, 'POST', {**payload, 'players': []}, status=400)
    assert store.players.count() == 1
    with patch.object(store.players, 'get_all', side_effect=AssertionError('whole roster read')):
        saved = api.json(SAVE, 'POST', payload)['player']
    assert saved['id'] and saved['orgId'] is None and store.players.get_by_id('p')['name'] == '已有'
    with patch.object(index, 'ensure_fresh', side_effect=AssertionError('unexpected rebuild')):
        assert index.search(store.db, ['players'], '临时补录', entity='演练')
    api.json(SAVE, 'POST', state['data'], status=409)
    assert store.players.count() == 2


def test_certificate_patch_is_scoped_and_preserves_other_writes(workflow_api):
    api, store = workflow_api, current_store()
    cert = {'certNumber': '001', 'playerName': '甲', 'sessionId': 'a', 'workName': '起始'}
    api.save(certificates=[{**cert, 'certNumber': 'hole'}, cert, {**cert, 'sessionId': 'b'}])
    with store.db.transaction() as conn:
        conn.execute("DELETE FROM certificates WHERE cert_number='hole'")
    index = importlib.import_module('server.search.index')
    def find(term):
        return index.search(store.db, ['certificates'], term)
    assert len(find('起始')) == 2
    state = api.json('/api/data/load', query={'sections': 'certificates'})
    assert state['certificateEdit'] and 'playerCreate' not in state
    a, b = sorted(state['data']['certificates'], key=lambda r: r['sessionId'])
    def edit(before, status=200, **changes):
        return api.json(SAVE, 'POST', {'_certificateEdit': {'before': before, 'changes': changes}}, status=status)
    for changes in ({'sessionId': 'b'}, {'certNumber': 'x'}, {'missingWorkName': 0}, {'workName': []},
                    {'projectId': 'other'}, {'updatedAt': 'fake'}, {}):
        edit(a, 400, **changes)
    routes = importlib.import_module('server.resources.routes')
    for denied in ('view', 'edit'):
        with patch.object(routes, 'has_permission', lambda role, module, action: action != denied):
            edit(a, 403, workName='越权')
    with patch.object(store.certificates, 'get_all', side_effect=AssertionError('whole ledger read')):
        updated = edit(a, workName='修订后')['certificate']
        edit(b, instructor='新老师')
        edit(a, 409, workName='过时')
    with patch.object(index, 'ensure_fresh', side_effect=AssertionError('unexpected rebuild')):
        assert len(find('起始')) == len(find('修订后')) == len(find('新老师')) == 1
    api.json(SAVE, 'POST', state['data'], status=409)
    commands = importlib.import_module('server.database.row_commands')
    with patch.object(store, '_update_version', side_effect=RuntimeError('rollback')):
        with pytest.raises(RuntimeError):
            commands.edit_certificate(store, updated, {'workName': '无效更改'})
    assert len(find('修订后')) == 1 and not find('无效更改')
    final = edit(updated, workName='   ', award='退赛')['certificate']
    assert final['missingWorkName'] == final['isWithdrawn'] == 1
    assert store.certificates.find_one('session_id=?', ('b',))['instructor'] == '新老师'


def test_certificate_legacy_alias_is_unambiguous_or_rejected(workflow_api):
    api = workflow_api
    cert = {'certNumber': 'A', 'sessionId': '', 'playerName': '示例'}
    api.save(certificates=[cert])
    before = {**api.snapshot()['certificates'][0], 'sessionId': 'legacy-import'}
    edit = {'_certificateEdit': {'before': before, 'changes': {'workName': '修订'}}}
    assert api.json(SAVE, 'POST', edit)['certificate']['sessionId'] == ''
    api.save(certificates=[cert, {**cert, 'sessionId': 'legacy-import'}])
    api.json(SAVE, 'POST', edit, status=409)
