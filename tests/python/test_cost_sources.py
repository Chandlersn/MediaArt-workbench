"""Project-specific cost inputs, redaction and write-time freshness."""
from importlib import import_module

from test_business_workflow import workflow_api


PATH = '/api/data/cost-sources'
QUERY = {'projectId': 'show'}
LIBRARY = {'id': 'lib_supply_lists', 'name': '物料清单', 'group': '活动', 'desc': '',
           'icon': 'folder', 'color': '#123abc', 'position': 1, 'fields': []}
ITEMS = '物料名称,规格型号,单位,数量,备注\n彩带,红色,米,3.75,'


def supply(key, project='show', *, items=ITEMS):
    return {'id': key, 'title': '物料' + key, 'description': '内部备注', 'author': '制表人',
            'fields': {'scope': '项目清单' if project else '常用清单', 'items': items, 'other': '其他字段'},
            'links': [{'type': 'project', 'id': project, 'name': '关联项目'}] if project else []}


def test_require_one_existing_project_and_both_permissions(workflow_api, monkeypatch):
    api = workflow_api
    api.json(PATH, query=QUERY, authenticated=False, status=401)
    api.json(PATH, status=400)
    api.json(PATH + '?projectId=a&projectId=b', status=400)
    api.json(PATH, query={**QUERY, 'view': 'extra'}, status=400)
    for invalid in ('  ', 'a\tb', 'a' * 501):
        api.json(PATH, query={'projectId': invalid}, status=400)
    api.json(PATH, query=QUERY, status=404)
    api.save(projects=[{'id': 'show', 'name': '活动'}])
    result = api.response(PATH, query=QUERY)
    assert result['headers']['Cache-Control'] == 'no-store'
    body = result['body']
    assert body['startDate'] == body['endDate'] == ''
    assert body['certificates'] == {'active': 0, 'withdrawn': 0}
    assert body['supplies'] == []
    module = import_module('server.resources.cost_sources')
    for denied in ('projects', 'finances'):
        monkeypatch.setattr(module, 'has_permission', lambda role, name, action: name != denied)
        api.json(PATH, query=QUERY, status=403)
        with module.data_store.db.transaction() as conn:
            assert module.fetch_sources(conn, 'show', 'admin') is None


def test_same_certificate_totals_as_report_and_only_owned_lists(workflow_api, monkeypatch):
    api = workflow_api
    projects = [{'id': 'show', 'name': '展演', 'startDate': '2027-01-01', 'endDate': '2027-01-03'},
                {'id': 'other', 'name': '展演'}]
    cert = {'projectId': 'show', 'sessionId': 's', 'certNumber': '0001', 'playerName': '证书姓名'}
    mixed = supply('mixed')
    mixed['links'].extend(supply('second', 'other')['links'])
    records = [supply('z'), supply('b'), mixed, supply('common', ''), supply('other', 'other')]
    api.save(projects=projects, knowledge={'libraries': [LIBRARY], 'lib_supply_lists': records},
             certificates=[cert, dict(cert, sessionId='next'), dict(cert, certNumber='2', award='已退赛'),
                           dict(cert, certNumber='3', isWithdrawn=1), dict(cert, certNumber='4', projectId='other')])
    before = api.snapshot()['_revisions']
    sources = api.json(PATH, query=QUERY)
    assert set(sources) == {'success', 'projectId', 'startDate', 'endDate', 'certificates', 'supplies',
                            'sourceVersion', 'generatedAt'}
    assert sources['projectId'] == 'show'
    assert sources['startDate'] == projects[0]['startDate'] and sources['endDate'] == projects[0]['endDate']
    totals = api.json('/api/data/project-report', query=QUERY)['report']['certificates']
    assert sources['certificates'] == {k: totals[k] for k in ('active', 'withdrawn')} == {'active': 2, 'withdrawn': 2}
    assert sources['supplies'] == [
        {'id': key, 'title': '物料' + key, 'fields': {'scope': '项目清单', 'items': ITEMS},
         'links': [{'type': 'project', 'id': 'show'}]} for key in ('b', 'z')]
    assert api.snapshot()['_revisions'] == before
    module = import_module('server.resources.cost_sources')
    monkeypatch.setattr(module, 'has_permission', lambda role, name, action: name != 'knowledge')
    restricted = api.json(PATH, query=QUERY)
    assert restricted['supplies'] is None
    assert restricted['sourceVersion'] != sources['sourceVersion']
    api.save(knowledge={'libraries': [LIBRARY], 'lib_supply_lists': [supply('new')]})
    assert api.json(PATH, query=QUERY)['sourceVersion'] == restricted['sourceVersion']


def test_write_lock_rechecks_only_relevant_sources(workflow_api):
    api = workflow_api
    projects = [{'id': 'show', 'name': '活动'}, {'id': 'other', 'name': '其他活动'}]
    api.save(projects=projects, knowledge={'libraries': [LIBRARY], 'lib_supply_lists': [supply('s')]})
    module = import_module('server.resources.cost_sources')

    def version():
        return api.json(PATH, query=QUERY)['sourceVersion']

    original = version()
    api.save(knowledge={'libraries': [LIBRARY], 'lib_supply_lists': [supply('another', 'other'), supply('s')]},
             certificates=[{'projectId': 'other', 'certNumber': 'C'}])
    assert version() == original
    with module.data_store.db.transaction(immediate=True) as conn:
        def matches():
            current = module.fetch_sources(conn, 'show', 'admin')
            return current is not None and current['sourceVersion'] == original
        assert matches()
        assert module.fetch_sources(conn, 'other', 'admin')['sourceVersion'] != original
        assert module.fetch_sources(conn, '', 'admin') is None
        conn.execute("UPDATE projects SET end_date='2027-01-03' WHERE id='show'")
        assert not matches()
        conn.execute("UPDATE projects SET end_date=NULL WHERE id='show'")
        conn.execute("UPDATE certificates SET project_id='show'")
        assert not matches()
        conn.execute("UPDATE certificates SET project_id='other'")
        assert matches()
        conn.execute("UPDATE knowledge SET fields=replace(fields,'3.75','4.25') WHERE id='s'")
        assert not matches()
        conn.execute("UPDATE knowledge SET fields=replace(fields,'4.25','3.75') WHERE id='s'")
        assert matches()
        conn.execute("DELETE FROM projects WHERE id='show'")
        assert not matches()
