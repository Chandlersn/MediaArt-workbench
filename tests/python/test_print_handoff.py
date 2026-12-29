"""Exercise the read-only PrintPress review endpoint against temporary SQLite."""

from importlib import import_module

import bcrypt
from test_business_workflow import workflow_api


PATH = '/api/print/handoff'


def cert(number, **fields):
    return {'sessionId': 'winter', 'certNumber': number, 'playerName': '周林', **fields}


def batch(*numbers, session='winter'):
    return {'sessionId': session, 'certNumbers': list(numbers)}


def test_review_uses_ledger_ordered_by_request_and_exposes_only_print_fields(workflow_api):
    api = workflow_api
    api.save(certificates=[
        cert('001', groupName='少儿组', award='金奖', certRound='初赛', workName='晨光',
             category='民乐', level='八级', projectName='新年音乐会',
             instructor='陈老师', orgName='青禾', receivingOrg='代收分校', playerId='private-id'),
        cert('001', sessionId='spring', playerName='其他批次'),
        cert('002', isWithdrawn=1), cert('003', award='已退赛'), cert('004', playerName='许远'),
        cert('005', playerName='未勾选'),
    ])
    before = api.snapshot()['_revisions']
    payload = {**batch('004', '003', '001', '002'), 'rows': [['001', '伪造姓名']]}
    result = api.response(PATH, 'POST', payload)
    assert result['status'] == 200
    assert result['headers']['Cache-Control'] == 'no-store'
    assert result['body'] == {
        'success': True,
        'columns': ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构',
                    '艺术类别', '专业等级', '项目名称'],
        'rows': [
            ['004', '许远', '', '', '', '', '', '', '', '', ''],
            ['001', '周林', '少儿组', '金奖', '初赛', '晨光', '陈老师', '青禾', '民乐', '八级', '新年音乐会'],
        ],
        'withdrawn': ['003', '002'],
    }
    assert api.json(PATH, 'POST', batch('002', '003'))['rows'] == []
    assert api.snapshot()['_revisions'] == before


def test_review_rejects_invalid_selection_or_partial_batch(workflow_api):
    api = workflow_api
    for invalid in ([], {}, batch('001', session=' '), batch(), batch(' '), batch(1),
                    batch('001', '001'), batch({'certNumber': '001'}),
                    {'sessionId': 'winter', 'certNumbers': '001'},
                    batch(*(str(i) for i in range(10001)))):
        api.json(PATH, 'POST', invalid, status=400)
    api.save(certificates=[cert('001'), cert('002', sessionId='spring')])
    for number in ('002', 'deleted'):
        result = api.json(PATH, 'POST', batch('001', number), status=409)
        assert 'rows' not in result


def test_review_legacy_alias_resolves_only_unambiguous_numbers(workflow_api):
    api = workflow_api
    api.save(certificates=[
        cert('001', sessionId=''), cert('002', sessionId='legacy-import'),
        cert('003', sessionId=''), cert('003', sessionId='legacy-import'),
    ])
    result = api.json(PATH, 'POST', batch('001', '002', session='legacy-import'))
    assert [row[0] for row in result['rows']] == ['001', '002']
    api.json(PATH, 'POST', batch('001', '003', session='legacy-import'), status=409)


def test_review_requires_login_and_project_view_permission(workflow_api, monkeypatch):
    api = workflow_api
    api.save(certificates=[cert('001')])
    api.json(PATH, 'POST', batch('001'), authenticated=False, status=401)
    store = import_module('server.database.store').data_store
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    api.token = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'},
                         authenticated=False)['access_token']
    matrix = import_module('server.utils.permissions')._ROLE_MATRIX_CACHE
    monkeypatch.setitem(matrix, 'viewer', {'players': ['view']})
    api.json(PATH, 'POST', batch('001'), status=403)
    monkeypatch.setitem(matrix, 'viewer', {'projects': ['view']})
    assert api.json(PATH, 'POST', batch('001'))['rows'][0][0] == '001'
