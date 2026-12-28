import importlib

import bcrypt

from test_business_workflow import workflow_api

PATH = '/api/data/delivery'
ORG = '青禾总校'
BATCH = 'winter'


def seed(api):
    def cert(n, **kwargs):
        return {'sessionId': BATCH, 'certNumber': n, 'playerName': '周林', 'orgName': '分校',
                'receivingOrg': ORG, 'award': '金奖', 'packed': '待核对', **kwargs}
    api.save(certSettings={'sessionMeta': {BATCH: {'name': '冬季展演'}}},
             certificates=[cert('001'), cert('002'), cert('003', receivingOrg=''), cert('004', award='退赛'),
                           cert('005', isWithdrawn=1), cert('006', orgName='', receivingOrg=''),
                           cert('001', sessionId='other'), cert('007', sessionId='')])


def read(api, session=BATCH):
    return api.json(PATH, query={'sessionId': session})


def rows(api, session=BATCH):
    return {row['certNumber']: row for row in read(api, session)['certificates']}


def send(api, action, *, status=200, **kwargs):
    return api.json(PATH, 'POST', {'action': action, 'sessionId': BATCH, **kwargs}, status=status)


def pack(api, row, status=200, **kwargs):
    return send(api, 'pack', status=status, **{**row, 'packed': True, **kwargs}).get('certificate')


def ship(api, *certs, status=200, **kwargs):
    return send(api, 'dispatch', versions={r['certNumber']: r['version'] for r in certs}, status=status,
                **{'receivingOrg': ORG, 'method': 'courier', 'tracking': '000321', 'carrier': '邮政', **kwargs})


def change(api, record, action, status=200):
    return send(api, action, id=record['id'], revision=record['revision'], status=status)


def test_scan_is_scoped_and_versioned(workflow_api):
    api = workflow_api
    seed(api)
    snapshot = api.snapshot()
    previous = snapshot['_revisions']['certificates']
    old = rows(api)
    assert old['003']['receivingOrg'] == '分校'
    for key in ('003', '004', '005', '006'):
        pack(api, old[key], 409, receivingOrg=ORG)
    pack(api, old['001'], 400, packed=1)
    pack(api, old['001'], 409, sessionId='other')
    packed = pack(api, old['001'])
    assert packed['packed'] and packed['version'] != old['001']['version']
    assert not rows(api, 'other')['001']['packed']
    pack(api, old['001'], 409)
    assert api.snapshot()['_revisions']['certificates'] != previous
    api.json('/api/data/save', 'POST', {'certificates': snapshot['certificates'],
                                      '_revisions': {'certificates': previous}}, status=409)
    assert rows(api)['001']['packed']
    assert not pack(api, packed, packed=False)['packed']
    assert pack(api, rows(api, 'legacy-import')['007'], sessionId='legacy-import')['packed']


def test_partial_delivery_receipt_and_void(workflow_api):
    api = workflow_api
    seed(api)
    cert = pack(api, rows(api)['001'])
    ship(api, cert, tracking=' ', status=400)
    ship(api, cert, contact='', method='pickup', status=400)
    receipt = ship(api, cert, note='[123]')
    record, = read(api)['deliveries']
    assert record['id'] == receipt['id'] and record['tracking'] == '000321'
    assert record['status'] == 'sent' and record['note'] == '[123]' and record['sessionName'] == '冬季展演'
    assert api.json('/api/data/workday')['pendingDeliveries'] == 1
    ship(api, cert, status=409)
    pack(api, rows(api)['001'], packed=False, status=409)
    change(api, record, 'receive')
    change(api, record, 'cancel', 409)
    signed, = read(api)['deliveries']
    assert signed['receivedAt'] and signed['status'] == 'received'
    assert api.json('/api/data/workday')['pendingDeliveries'] == 0
    change(api, signed, 'receive', 409)
    change(api, signed, 'cancel')
    active = rows(api)
    assert not active['001']['deliveryId'] and active['001']['packed']
    ship(api, active['001'], method='pickup', contact='张老师')
    pickup, cancelled = read(api)['deliveries']
    assert pickup['status'] == 'received' and pickup['contact'] == '张老师' and not pickup['tracking']
    assert cancelled['status'] == 'cancelled' and cancelled['cancelledAt'] and cancelled['receivedAt']
    assert not active['002']['packed']


def test_dispatch_checks_entire_ready_list_and_preserves_history(workflow_api):
    api = workflow_api
    seed(api)
    first = pack(api, rows(api)['001'])
    second = pack(api, rows(api)['002'])
    ship(api, first, status=409)
    ship(api, first, second, receivingOrg='分校', status=409)
    certs = api.snapshot()['certificates']
    certs[0]['award'] = '特金奖'
    api.save(certificates=certs)
    ship(api, first, second, status=409)
    assert not read(api)['deliveries']
    ship(api, rows(api)['001'], second)
    assert not any(r['changed'] for r in read(api)['deliveries'][0]['manifest'])
    certs[0]['receivingOrg'] = '分校'
    api.save(certificates=certs)
    moved = rows(api)['001']
    assert moved['deliveryId']
    ship(api, moved, receivingOrg='分校', status=409)
    api.save(certificates=[c for c in certs if c['sessionId'] != BATCH], certSettings={})
    data = read(api)
    assert not data['certificates'] and any(s['name'] == '冬季展演' for s in data['sessions'])
    saved = data['deliveries'][0]['manifest']
    assert len(saved) == 2 and all(r['changed'] for r in saved)
    assert saved[0]['award'] == '特金奖'


def test_backup_rebuilds_active_claims_and_rejects_invalid_restore(workflow_api):
    api = workflow_api
    seed(api)
    ship(api, pack(api, rows(api)['001']))
    exported = api.json('/api/data/export')['data']
    assert 'deliveries' not in api.snapshot()
    assert any(log['action'] == 'delivery_dispatch' for log in exported['auditLogs'])
    saved, = exported['deliveries']
    restore = '/api/data/import'
    api.json(restore, 'POST', {'data': {'deliveries': []}})
    assert not rows(api)['001']['deliveryId']
    api.json(restore, 'POST', {'data': exported})
    assert rows(api)['001']['deliveryId'] == saved['id']
    for bad in ([{**saved, 'manifest': []}], [saved, {**saved, 'id': 'duplicate'}]):
        api.json(restore, 'POST', {'data': {'deliveries': bad, 'certificates': []}}, status=400)
        assert rows(api)['001']['deliveryId'] == saved['id']
    api.json(restore, 'POST', {'data': {'certSettings': {}}})
    assert rows(api)['001']['deliveryId'] == saved['id']


def test_delivery_auth_and_private_mutations(workflow_api):
    api = workflow_api
    seed(api)
    api.json(PATH, authenticated=False, status=401)
    api.json('/api/data/save', 'POST', {'deliveries': []}, status=403)
    store = importlib.import_module('server.database.store').data_store
    store.users.create({'id': 'reader', 'username': 'reader', 'role': 'viewer',
                        'password': bcrypt.hashpw(b'reader-pass', bcrypt.gensalt(rounds=4)).decode()})
    login = api.json('/api/auth/login', 'POST', {'username': 'reader', 'password': 'reader-pass'}, authenticated=False)
    api.token = login['access_token']
    assert not read(api)['editable']
    for action in ('pack', 'dispatch', 'receive', 'cancel'):
        send(api, action, status=403)


def test_scoped_delivery_isolates_projects_and_never_splits_mixed_manifests(workflow_api):
    api = workflow_api
    def cert(n, project):
        return {'sessionId': BATCH, 'certNumber': n, 'playerName': '测试', 'receivingOrg': ORG,
                'projectId': project, 'packed': '已打包'}
    api.save(projects=[{'id': 'p', 'name': '冬季'}, {'id': 'q', 'name': '春季'}],
             certificates=[cert('1', 'p'), cert('2', 'q'), cert('3', '')])
    scoped = {'projectId': 'p', 'sessionId': BATCH}
    api.json(PATH, query={'projectId': 'p'}, status=409)
    api.json(PATH, query={**scoped, 'projectId': 'unknown'}, status=409)
    one, = api.json(PATH, query=scoped)['certificates']
    assert one['certNumber'] == '1'
    other = rows(api)['2']
    pack(api, other, 409, projectId='p', packed=False)
    ship(api, one, other, status=409, projectId='p')
    ship(api, one, projectId='p')
    record, = api.json(PATH, query=scoped)['deliveries']
    assert [c['certNumber'] for c in record['manifest']] == ['1']
    assert not api.json(PATH, query={**scoped, 'projectId': 'q'})['deliveries']
    send(api, 'receive', projectId='q', id=record['id'], revision=record['revision'], status=409)
    send(api, 'cancel', projectId='p', id=record['id'], revision=record['revision'])
    ship(api, *rows(api).values())
    limited = api.json(PATH, query=scoped)
    assert limited['mixedOrders'] == 1 and limited['sessions'][0]['pending'] == 0
    mixed, = [r for r in read(api)['deliveries'] if r['status'] == 'sent']
    send(api, 'receive', projectId='p', id=mixed['id'], revision=mixed['revision'], status=409)
    change(api, mixed, 'receive')
