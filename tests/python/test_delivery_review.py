"""Exercise immutable dispatch snapshots and the two independent result checks."""
from test_business_workflow import workflow_api
from test_delivery import BATCH, pack, read, rows, seed, ship
from test_event_awards import scored, request_awards
from test_events import update


def test_delivery_tracks_each_printed_field_and_discloses_old_snapshot_limits(workflow_api):
    api = workflow_api
    seed(api)
    original = api.snapshot()['certificates']
    cert = next(c for c in original if c['sessionId'] == BATCH and c['certNumber'] == '001')
    cert.update(groupName='青年组', category='声乐', level='五级', projectName='新年音乐会', instructor='陈老师')
    api.save(certificates=original)
    ship(api, pack(api, rows(api)['001']))
    exported = api.json('/api/data/export')['data']
    snapshot = exported['deliveries'][0]['manifest'][0]
    fields = ['certNumber', 'playerName', 'groupName', 'award', 'certRound', 'workName',
              'instructor', 'orgName', 'category', 'level', 'projectName']
    handoff = api.json('/api/print/handoff', 'POST', {'sessionId': BATCH, 'certNumbers': ['001']})
    assert [snapshot[k] for k in fields] == handoff['rows'][0]
    assert not read(api)['deliveries'][0]['manifest'][0]['changed']
    for field in fields[1:]:
        edited = [{**r, field: '更新'} if r['sessionId'] == BATCH and r['certNumber'] == '001' else r
                  for r in exported['certificates']]
        api.save(certificates=edited)
        item = read(api)['deliveries'][0]['manifest'][0]
        assert item['changed'] and item[field] == snapshot[field]
        assert item['differences'] == {field: '更新'}
    assert api.json('/api/data/export')['data']['deliveries'][0]['manifest'][0] == snapshot
    missing = ['groupName', 'category', 'level', 'projectName']
    for key in missing:
        del snapshot[key]
    api.json('/api/data/import', 'POST', {'data': {'deliveries': exported['deliveries']}})
    item = read(api)['deliveries'][0]['manifest'][0]
    assert not item['changed'] and item['unrecorded'] == missing
    assert all(key not in item for key in missing)


def test_change_after_review_requires_fresh_confirmation_at_packing_and_dispatch(workflow_api):
    api = workflow_api
    state, ids = scored(api)
    preview = request_awards(api, state)
    sid = request_awards(api, state, issue=preview)['sessionId']
    number = preview['rows'][0]['certNumber']
    first = rows(api, sid)[number]
    assert 'resultReview' not in first

    def change_score(value):
        update(api, state, 'scores', changes=[{'id': ids[0], 'score': value}])

    change_score(9600)
    pack(api, first, status=409, sessionId=sid)
    current = rows(api, sid)[number]
    check = {number: current['resultReview']}
    packed = pack(api, current, sessionId=sid, reviewedResults=check)
    options = {'sessionId': sid, 'receivingOrg': current['receivingOrg']}
    ship(api, packed, status=409, **options)
    change_score(9500)
    ship(api, packed, status=409, reviewedResults=check, **options)
    assert not read(api, sid)['deliveries']
    latest = rows(api, sid)[number]
    check = {number: latest['resultReview']}
    ship(api, latest, reviewedResults=check, **options)
    item = read(api, sid)['deliveries'][0]['manifest'][0]
    assert not item['changed'] and item['reviewedResult'] == check[number]
    change_score(9400)
    item = read(api, sid)['deliveries'][0]['manifest'][0]
    assert item['changed'] and item['issues']
    assert item['award'] == first['award']


def test_legacy_print_projection_and_delivery_use_the_same_values(workflow_api):
    api = workflow_api
    state, _ = scored(api)
    preview = request_awards(api, state)
    sid = request_awards(api, state, issue=preview)['sessionId']
    number = preview['rows'][0]['certNumber']
    from server.database.store import data_store
    with data_store.db.transaction() as conn:
        conn.execute('UPDATE certificates SET category=NULL,level=NULL,project_name=NULL,group_name=? '
                     'WHERE session_id=? AND cert_number=?', (preview['rows'][0]['group'], sid, number))
    row = rows(api, sid)[number]
    assert (row['groupName'], row['category'], row['projectName']) == ('', '声乐', '冬季展演')
    packed = pack(api, row, sessionId=sid)
    ship(api, packed, sessionId=sid, receivingOrg=row['receivingOrg'])
    item = read(api, sid)['deliveries'][0]['manifest'][0]
    assert item['category'] == '声乐' and not item['changed']
