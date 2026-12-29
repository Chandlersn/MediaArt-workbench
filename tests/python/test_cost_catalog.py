"""Exercise the same finance catalog contract through saves, backups and role changes."""
from importlib import import_module

from test_business_workflow import workflow_api
from test_costs import cost


PERSON = dict(id='t-1', kind='人才', name='示例甲', alias='主持', title='活动主持',
              category='劳务费', unit=220.05, note='按天计', archived=False)
CATALOG = {'items': [
    PERSON,
    dict(id='t-2', kind='人才', name='示例甲', alias='摄影', unit=200, learned=True),
    dict(id='c-1', kind='费用', name='物料费', title='场地标识', vendor='演示商户', unit=18),
    dict(id='v-1', kind='商户', name='演示商户', unit=None),
]}


def test_catalog_section_and_snapshot_labels_survive_restore(workflow_api):
    api = workflow_api
    section = api.json('/api/data/load', query={'sections': 'costCatalog'})['data']
    assert set(section) == {'costCatalog', '_revisions'}
    assert section['costCatalog'] == {'items': []}
    assert set(section['_revisions']) == {'costCatalog'}
    wage = cost('w', '工资', '待核对', amount=220.05, unit=220.05, person=PERSON['name'],
                personId=PERSON['id'], personLabel=PERSON['alias'])
    api.save(projects=[{'id': 'show', 'name': '项目'}], finances=[wage], costCatalog=CATALOG)
    exported = api.json('/api/data/export')['data']
    assert exported['costCatalog'] == CATALOG
    assert 'costCatalog' not in exported['config']
    name = api.json('/api/data/backup', 'POST', {})['backup_name']
    # Even a complete removal must not rewrite or invalidate historic payroll.
    api.save(costCatalog={'items': []})
    assert api.snapshot()['finances'][0]['costDetail'] == wage['costDetail']
    api.json('/api/data/restore', 'POST', {'backup_name': name})
    assert api.snapshot()['costCatalog'] == CATALOG
    api.json('/api/data/import', 'POST', {'data': {'finances': [wage]}})
    assert api.snapshot()['costCatalog'] == CATALOG
    assert api.snapshot()['finances'][0]['costDetail'] == wage['costDetail']


def test_catalog_conflicts_roll_back_related_saves(workflow_api):
    api = workflow_api
    before = api.snapshot()['_revisions']
    revisions = api.save(costCatalog=CATALOG)['_revisions']
    assert set(revisions) == {'costCatalog'}
    assert revisions['costCatalog'] != before['costCatalog']
    assert api.snapshot()['_revisions']['finances'] == before['finances']
    pending = {'_snapshot': True, '_revisions': before, 'costCatalog': {'items': []},
               'finances': [{'id': 'draft', 'type': '支出', 'amount': 20}]}
    api.json('/api/data/save', 'POST', pending, status=409)
    assert api.snapshot()['costCatalog'] == CATALOG
    assert not api.snapshot()['finances']
    api.save(finances=pending['finances'])
    assert api.snapshot()['_revisions']['costCatalog'] == revisions['costCatalog']


def test_bad_catalog_or_snapshot_labels_do_not_change_state(workflow_api):
    api = workflow_api
    api.save(costCatalog=CATALOG)
    version = api.snapshot()['_revisions']
    bad = [None, [], {}, {'items': {}}, {'items': [PERSON, PERSON]}, {'items': ['bad']}]
    for change in (dict(id=''), dict(id='a'*101), dict(kind='项目'), dict(name='   '),
                   dict(name='甲'*81), dict(alias='甲'*121), dict(note='甲'*301), dict(vendor=1),
                   dict(unit=0), dict(unit=-1), dict(unit=1.001), dict(unit=True),
                   dict(unit='1'), dict(archived=1), dict(learned='yes'), dict(unknown=1)):
        bad.append({'items': [{**PERSON, **change}]})
    for data in bad:
        api.json('/api/data/save', 'POST', {'_snapshot': True, '_revisions': version,
                                            'costCatalog': data}, status=400)
    for change in (dict(personId='1'*101), dict(personLabel='甲'*121), dict(personId=[])):
        wage = cost('w', '工资', '待核对', **change)
        api.json('/api/data/import', 'POST', {'data': {
            'projects': [{'id': 'show', 'name': '项目'}], 'finances': [wage],
            'costCatalog': {'items': []},
        }}, status=400)
    api.json('/api/data/import', 'POST', {'data': {'costCatalog': bad[-1]}}, status=400)
    assert api.snapshot()['_revisions'] == version


def test_catalog_permissions_match_finance_permissions(workflow_api, monkeypatch):
    api = workflow_api
    store = import_module('server.database.store').data_store
    permissions = import_module('server.utils.permissions')
    version = api.save(costCatalog=CATALOG)['_revisions']
    rights = {'settings': ['view', 'edit', 'delete']}
    monkeypatch.setitem(permissions._ROLE_MATRIX_CACHE, 'editor', rights)
    store.users.update('workflow-admin', {'role': 'editor'})
    api.token = api.json('/api/auth/login', 'POST', {
        'username': 'workflow-admin', 'password': 'workflow-password',
    }, authenticated=False)['access_token']
    for data in (api.snapshot(), api.json('/api/data/load', query={'sections': 'costCatalog'})['data']):
        assert 'costCatalog' not in data and 'costCatalog' not in data['_revisions']
    assert 'costCatalog' not in api.snapshot()['config']
    for actions in ([], ['view'], ['edit']):
        rights['finances'] = actions
        api.json('/api/data/save', 'POST', {'_snapshot': True, '_revisions': version,
                                            'costCatalog': CATALOG}, status=403)
    rights['finances'] = ['view', 'edit']
    assert api.snapshot()['costCatalog'] == CATALOG
    archived = {'items': [{**PERSON, 'archived': True}, *CATALOG['items'][1:]]}
    version = api.save(costCatalog=archived)['_revisions']
    api.json('/api/data/save', 'POST', {'_snapshot': True, '_revisions': version,
                                        'costCatalog': {'items': []}}, status=403)
    assert api.snapshot()['costCatalog'] == archived
