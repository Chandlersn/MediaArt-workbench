from datetime import date
from importlib import import_module

from test_business_workflow import workflow_api, create_project_and_player


def test_workday_owner_history_and_snapshot(workflow_api):
    api = workflow_api
    path = '/api/data/workday'
    api.json(path, status=401, authenticated=False)
    project, org, _ = create_project_and_player(api)
    today = date.today().isoformat()
    api.save(projects=[{**project, 'endDate': today}])
    assert api.json(path)['upcoming'][0]['date'] == today
    api.json(path, 'POST', {'action': 'add', 'title': '测试', 'dueDate': 'x'}, status=400)
    task = api.json(path, 'POST', {'action': 'add', 'title': '测试', 'dueDate': today})
    store = import_module('server.database.store').data_store
    with store.db.transaction() as conn:
        conn.execute("INSERT INTO work_items (id,owner,kind,title,created_at) VALUES ('other','b','task','private','0')")
    api.json(path, 'POST', {'action': 'remove', 'id': 'other'}, status=404)
    assert len(api.json(path)['tasks']) == 1
    api.json(path, 'POST', {'action': 'toggle', 'id': task['id'], 'done': True})
    follow = {'action': 'followup', 'orgId': org['id'], 'projectId': project['id'], 'stage': '初赛',
              'title': '已通知', 'dueDate': today}
    api.json(path, 'POST', follow)
    api.json(path, 'POST', {**follow, 'title': '已回复'})
    state = api.json(path)
    assert state['tasks'][0]['done']
    assert [r['title'] for r in state['followups']] == ['已回复']
    assert len(api.json(path, query={'history': '1'})['followups']) == 2
    assert 'workItems' not in api.snapshot()
    backup = store.load_all_data()['workItems']
    assert len(backup) == 4
    api.json(path, 'POST', {'action': 'remove', 'id': task['id']})
    assert not api.json(path)['tasks']
    assert store.save_all_data({'workItems': backup})
    assert api.json(path)['tasks'][0]['dueDate'] == today


def test_intake_copies_are_isolated_and_reversible(workflow_api):
    api = workflow_api
    _, _, p = create_project_and_player(api)
    api.save(players=[p, {**p, 'id': 'second'}])
    fields = {'playerId': p['id'], 'playerName': p['name'], 'materialType': '照片',
              'stage': p['stage'], 'projectId': p['projectId'], 'orgId': p['orgId']}
    path = '/api/data/intake-file'
    api.upload(path, {**fields, 'stage': '复赛'}, 'a.png', b'1', status=409)
    api.upload(path, fields, 'a.exe', b'1', status=400)
    first = api.upload(path, fields, 'a.png', b'1')
    assert api.upload(path, fields, 'b.jpg', b'1')['duplicate']
    second = api.upload(path, fields, 'b.png', b'2')
    assert second['fileName'] != first['fileName']
    query = {'name': p['name'], 'playerId': 'second'}
    assert api.json('/api/scan-player-files', query=query)['materials'] == []
    batch = api.json('/api/scan-player-files', 'POST', {'names': [p['name']], 'owners': [[p['id'], 'second']]})
    assert [m['playerId'] for m in batch['results'][0]['materials']] == [p['id']] * 2
    assert api.response('/api/download-player-material', query={**fields, **first})['status'] == 200
    undo = '/api/data/intake-undo'
    api.json(undo, 'POST', {**fields, **first, 'receipt': second['receipt']}, status=409)
    api.json(undo, 'POST', {**fields, **first})
    api.json(undo, 'POST', {**fields, **first}, status=409)
    copied, = api.root.rglob(second['fileName'])
    copied.write_bytes(b'changed')
    api.json(undo, 'POST', {**fields, **second}, status=409)
    assert copied.read_bytes() == b'changed'


def test_import_rejects_stale_preview_but_keeps_receipts(workflow_api):
    api = workflow_api
    payload = {'players': [{'name': '学员'}], 'rosterRevision': api.snapshot()['_revisions']['players']}
    headers = {'X-Import-Id': 'new-group'}
    assert api.json('/api/import-players', 'POST', payload, headers=headers)['imported'] == 1
    assert api.json('/api/import-players', 'POST', payload, headers=headers)['imported'] == 1
    api.json('/api/import-players', 'POST', payload, headers={'X-Import-Id': 'other'}, status=409)
    assert len(api.snapshot()['players']) == 1


def test_detail_upload_and_batch_reuse_ownership(workflow_api):
    api = workflow_api
    _, _, p = create_project_and_player(api)
    fields = {'playerId': p['id'], 'playerName': p['name'], 'stage': p['stage'], 'materialType': '照片'}
    api.upload('/api/upload', {**fields, 'playerName': '另一人'}, 'a.png', b'detail', status=409)
    api.upload('/api/upload', fields, 'a.png', b'detail')
    assert not api.json('/api/scan-player-files', query={'name': p['name']})['materials']
    query = {'name': p['name'], 'playerId': p['id']}
    rows = api.json('/api/scan-player-files', query=query)['materials']
    assert len(rows) == 1 and rows[0]['playerId'] == p['id']
    fields.update(orgId=p['orgId'], projectId=p['projectId'])
    assert api.upload('/api/data/intake-file', fields, 'other.png', b'detail')['duplicate']


def test_private_tasks_and_file_permissions_with_second_account(workflow_api):
    import bcrypt
    api = workflow_api
    _, _, p = create_project_and_player(api)
    admin_task = api.json('/api/data/workday', 'POST', {'action': 'add', 'title': '管理员记录'})
    store = import_module('server.database.store').data_store
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    login = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'}, authenticated=False)
    api.token = login['access_token']
    state = api.json('/api/data/workday')
    assert state['tasks'] == [] and not state['canUpload'] and not state['canUndo']
    api.json('/api/data/workday', 'POST', {'action': 'remove', 'id': admin_task['id']}, status=404)
    fields = {'playerName': p['name'], 'playerId': p['id'], 'materialType': '照片', 'stage': p['stage']}
    api.upload('/api/data/intake-file', fields, 'x.png', b'test', status=403)
    api.json('/api/data/intake-undo', 'POST', fields, status=403)
    api.json('/api/delete-player-material', 'DELETE', fields, status=403)
