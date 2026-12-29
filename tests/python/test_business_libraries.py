"""Business libraries use one snapshot revision and retain historical record IDs."""
from importlib import import_module

from test_business_workflow import workflow_api
from test_resource_safety import resource_api


FIELD = dict(key='level', label='合作级别', kind='select', required=True, options=['长期', '临时'])
LIBRARY = dict(id='lib_venues', name='场地资料', group='活动筹备', desc='可复用的会场信息',
               icon='folder', color='#3498db', position=1, fields=[FIELD])
EMPTY = dict(LIBRARY, id='lib_empty', name='空库', fields=[], position=0)
RECORD = dict(id='a/b ?#', title='西馆', author='示例甲', description='北门入场', tags=['演出'],
              links=[dict(type='project', id='p', name='春季展演')],
              fields={'level': '长期', 'retired': '保留旧备注'},
              createdAt='2026-01-01', updatedAt='2026-02-01')
SNAPSHOT = dict(libraries=[LIBRARY, EMPTY], lib_venues=[RECORD], lib_empty=[])


def test_backup_export_restore_preserve_empty_libraries_and_record_counts(workflow_api):
    api = workflow_api
    assert 'libraries' not in api.snapshot()['knowledge']
    api.save(knowledge=SNAPSHOT)
    saved = api.snapshot()
    assert saved['knowledge']['libraries'] == [EMPTY, LIBRARY]
    assert saved['knowledge']['lib_empty'] == []
    assert saved['knowledge']['lib_venues'] == [dict(RECORD, type='lib_venues', date=None)]
    assert api.json('/api/data/dashboard')['data']['knowledgeCount'] == 1
    assert 'knowledgeLibraries' not in saved['config']
    exported = api.json('/api/data/export')['data']
    assert exported['knowledge'] == saved['knowledge']
    backup = api.json('/api/data/backup', 'POST', {})['backup_name']
    api.save(knowledge={'libraries': []})
    cleared = api.snapshot()['knowledge']
    assert cleared['libraries'] == []
    assert 'lib_empty' not in cleared and 'lib_venues' not in cleared
    assert api.json('/api/data/dashboard')['data']['knowledgeCount'] == 0
    cleared_backup = api.json('/api/data/backup', 'POST', {})['backup_name']
    api.json('/api/data/restore', 'POST', {'backup_name': backup})
    assert api.snapshot()['knowledge'] == saved['knowledge']
    api.json('/api/data/restore', 'POST', {'backup_name': cleared_backup})
    assert api.snapshot()['knowledge'] == cleared
    api.json('/api/data/import', 'POST', {'data': {'knowledge': exported['knowledge']}})
    assert api.snapshot()['knowledge'] == saved['knowledge']


def test_historical_import_and_old_client_save_cannot_erase_dynamic_records(workflow_api):
    api = workflow_api
    api.save(knowledge=SNAPSHOT)
    before = api.snapshot()['knowledge']
    legacy = {kind: [dict(id=kind, title=kind)] for kind in ('solutions', 'practices', 'training')}
    api.json('/api/data/import', 'POST', {'data': {'knowledge': legacy}})
    loaded = api.snapshot()['knowledge']
    for old, new in [('solutions', 'guide'), ('practices', 'tip'), ('training', 'reference')]:
        assert loaded[new][0]['id'] == old
    api.save(knowledge={'guide': [dict(id='solutions', title='旧版修改')]})
    after = api.snapshot()['knowledge']
    assert after['guide'][0]['title'] == '旧版修改'
    assert after['lib_venues'] == before['lib_venues']
    assert after['libraries'] == before['libraries']
    api.json('/api/data/import', 'POST', {'data': {'knowledge': {'case': [RECORD]}}}, status=400)
    assert api.snapshot()['knowledge'] == after


def test_json_like_text_is_not_deserialized_as_record_metadata(workflow_api):
    api = workflow_api
    text = dict(RECORD, id='[1]', title='["庆典"]', description='{"备注":"原文"}', author='[]')
    api.save(knowledge=dict(SNAPSHOT, lib_venues=[text]))
    loaded = api.snapshot()['knowledge']
    assert loaded['lib_venues'] == [dict(text, type='lib_venues', date=None)]
    api.save(knowledge=loaded)
    assert api.snapshot()['knowledge'] == loaded


def test_library_order_and_record_updates_share_one_revision(workflow_api):
    api = workflow_api
    api.save(knowledge=SNAPSHOT)
    before = api.snapshot()
    reordered = dict(before['knowledge'], libraries=[LIBRARY, EMPTY])
    unchanged = api.save(knowledge=reordered)
    assert unchanged['_revisions']['knowledge'] == before['_revisions']['knowledge']
    moved = dict(reordered, libraries=[LIBRARY, dict(EMPTY, position=2)])
    changed = api.save(knowledge=moved)
    assert changed['_revisions']['knowledge'] != before['_revisions']['knowledge']
    api.json('/api/data/save', 'POST', {'knowledge': {'libraries': []},
                                        '_revisions': before['_revisions']}, status=409)
    saved = api.snapshot()
    assert saved['knowledge'] == moved
    api.save(knowledge=dict(moved, lib_venues=[]))
    api.json('/api/data/save', 'POST', {'knowledge': reordered, '_revisions': saved['_revisions']}, status=409)
    assert api.snapshot()['knowledge']['lib_venues'] == []


def test_cannot_delete_records_or_even_empty_libraries_without_permission(resource_api, monkeypatch):
    request, store, module, _ = resource_api
    assert store.save_all_data({'knowledge': {'case': [RECORD]}})

    def save(value, role='editor'):
        return request('/api/data/save', {'knowledge': value,
                       '_revisions': store.load_all_data(sections=['knowledge'])['_revisions']}, role=role)['status']

    migrated = dict(libraries=[dict(LIBRARY, id='lib_history', name='历史资料'), EMPTY],
                    lib_history=[RECORD], lib_empty=[])
    assert save(migrated, 'viewer') == 403
    assert save(migrated) == 200
    assert save({'case': []}) == 200  # An old editor cannot see custom libraries.
    assert save(dict(migrated, lib_history=[])) == 403
    assert save(dict(libraries=migrated['libraries'][:1], lib_history=[RECORD])) == 403
    assert save({'libraries': []}) == 403
    assert store.knowledge.count() == 1
    monkeypatch.setattr(module, 'has_permission', lambda role, key, action: key != 'knowledge' or action != 'view')
    assert save(migrated) == 403
    assert 'knowledge' not in request('/api/data/load', method='GET', role='editor')['body']['data']
    assert 'knowledgeCount' not in request('/api/data/dashboard', method='GET', role='editor')['body']['data']


def test_search_indexes_records_and_refreshes_on_library_rename(workflow_api, monkeypatch):
    api = workflow_api
    api.save(knowledge=dict(SNAPSHOT, guide=[dict(id='old', title='旧操作手册')]))

    def search(q, **options):
        return api.json('/api/search', query={'modules': 'knowledge', 'q': q, **options})['results'].get('knowledge', [])

    assert search('旧操作手册')[0]['sub'] == '历史资料'
    for text in ('北门入场', '保留旧备注', '场地资料', '活动筹备', '示例甲', '春季展演', '演出'):
        result, = search(text)
        assert result['route'] == '/libraries/records/a%2Fb%20%3F%23'
        assert result['sub'] == result['category'] == '场地资料'
    assert search('空库') == []
    assert search('西馆', entity='春季展演', type='场地资料')
    api.save(knowledge=dict(SNAPSHOT, libraries=[EMPTY, dict(LIBRARY, name='备选场馆')]))
    assert search('场地资料') == []
    assert search('备选场馆')[0]['sub'] == '备选场馆'
    routes = import_module('server.search.routes')
    monkeypatch.setattr(routes, 'has_permission', lambda role, module, action: module != 'knowledge')
    assert search('西馆') == []


def test_invalid_library_definitions_and_unknown_buckets_roll_back(workflow_api):
    api = workflow_api
    api.save(knowledge=SNAPSHOT)
    before = api.snapshot()
    invalid = [
        {'libraries': None}, {'libraries': [[]]}, {'lib_missing': []},
        dict(SNAPSHOT, lib_unknown=[RECORD]), dict(SNAPSHOT, case=[RECORD]),
        dict(SNAPSHOT, lib_venues=[dict(RECORD, fields=[])]),
        dict(SNAPSHOT, lib_venues=[dict(RECORD, title=' ')]),
        dict(SNAPSHOT, libraries=[LIBRARY, dict(EMPTY, name=' 场地资料 ')]),
        dict(SNAPSHOT, libraries=[LIBRARY, dict(EMPTY, id=LIBRARY['id'])]),
    ]
    changes = [dict(id='lib_Invalid'), dict(id='lib_' + 'x' * 61), dict(name=' '), dict(name='甲' * 41),
               dict(group='组' * 33), dict(color='red'), dict(icon='<bad>'), dict(desc='甲' * 161),
               dict(position=-1), dict(position=True), dict(extra=True), dict(fields={}),
               dict(fields=[FIELD, dict(FIELD, key='other')]), dict(fields=[FIELD, dict(FIELD, label='另一个')]),
               dict(fields=[dict(FIELD, label=str(i), key=f'key{i}') for i in range(51)])]
    changes += [dict(fields=[dict(FIELD, **change)]) for change in (
        dict(key='1bad'), dict(key='x' * 65), dict(label=' '), dict(kind='html'),
        dict(required=0), dict(options=[]), dict(options=[1]), dict(options=['A', ' ａ ']),
        dict(unknown='unexpected'))]
    invalid.extend(dict(libraries=[dict(LIBRARY, **change)]) for change in changes)
    for value in invalid:
        api.json('/api/data/import', 'POST', {'data': {'knowledge': value,
                 'projects': [{'id': 'p', 'name': '不能写入'}]}}, status=400)
    assert api.snapshot()['_revisions'] == before['_revisions']


def test_library_writing_settings_round_trip_and_reject_unexpected_sources(workflow_api):
    api = workflow_api
    notes = dict(key='notes', label='执行摘要', kind='textarea', required=False,
                 hint='仅记录事实', outline='准备\n\n执行', reviewSource='activity')

    def snapshot(field):
        return dict(libraries=[dict(LIBRARY, fields=[field])], lib_venues=[])

    api.save(knowledge=snapshot(notes))
    saved = api.snapshot()
    assert saved['knowledge']['libraries'] == [dict(LIBRARY, fields=[notes])]
    assert saved['knowledge']['lib_venues'] == []
    for change in [dict(hint=5), dict(outline='甲' * 4001), dict(hint='乙' * 241),
                   dict(kind='text'), dict(reviewSource='finance'), dict(reviewSource=[])]:
        api.json('/api/data/import', 'POST', {'data': {'knowledge': snapshot(dict(notes, **change))}}, status=400)
    assert api.snapshot()['_revisions'] == saved['_revisions']


def test_dynamic_field_values_are_checked_on_create_and_change(workflow_api):
    api = workflow_api
    fields = [FIELD] + [dict(key=kind, label=kind, kind=kind, required=False)
                        for kind in ('number', 'date', 'url', 'text', 'textarea')]
    lib = dict(LIBRARY, fields=fields)
    values = dict(level='长期', number='-.75', date='2024-02-29', url='https://示例.cn/场馆',
                  text='示例', textarea='一楼\n展厅')

    def payload(row):
        return dict(libraries=[lib], lib_venues=[row])

    api.save(knowledge=payload(dict(RECORD, fields=values)))
    before = api.snapshot()
    for changes in (dict(level=''), dict(level='  '), dict(level='无效'), dict(level=['长期']),
                    dict(number=1), dict(number='3e2'), dict(number='4.'), dict(number='＋4'),
                    dict(date='2025-02-29'), dict(date='20250101'), dict(date='0000-01-01'),
                    dict(url='file:///tmp'), dict(url='https://'), dict(url='https://[bad'),
                    dict(url='https://bad host'), dict(url='https://host:65536/'),
                    dict(text=None), dict(textarea={})):
        row = dict(RECORD, fields={**values, **changes})
        api.json('/api/data/save', 'POST', {'knowledge': payload(row), '_snapshot': True,
                '_revisions': before['_revisions']}, status=400)
        api.json('/api/data/import', 'POST', {'data': {'knowledge': payload(row)}}, status=400)
    for row in (dict(RECORD, fields={}), dict(RECORD, id='new', fields={}),
                dict(RECORD, id='new', fields={'level': '长期', 'number': 'NaN'})):
        api.json('/api/data/save', 'POST', {'knowledge': payload(row), '_snapshot': True,
                '_revisions': before['_revisions']}, status=400)
    assert api.snapshot()['knowledge'] == before['knowledge']
    api.save(knowledge=payload(dict(RECORD, fields={**values, 'number': '+20', 'url': 'http://localhost:8000'})))


def test_preserve_legacy_values_during_migration_template_edits_and_restore(workflow_api):
    api = workflow_api
    old = dict(RECORD, fields={'url': '原文档路径', 'level': '长期', 'obsolete': '旧内容'})
    api.save(knowledge={'reference': [old]})
    history = dict(LIBRARY, id='lib_history', fields=[
        FIELD, dict(key='url', label='链接', kind='url', required=False)])
    api.save(knowledge={'libraries': [history], 'lib_history': [old]})
    changed = dict(history, fields=[dict(FIELD, options=['临时']), history['fields'][1],
                                     dict(key='new', label='新增要求', kind='text', required=True)])
    api.save(knowledge={'libraries': [changed], 'lib_history': [dict(old, title='新标题')]})
    exported = api.json('/api/data/export')['data']
    original = exported['knowledge']
    assert original['lib_history'][0]['fields'] == old['fields']
    backup = api.json('/api/data/backup', 'POST', {})['backup_name']
    api.save(knowledge={'libraries': []})
    api.json('/api/data/restore', 'POST', {'backup_name': backup})
    assert api.snapshot()['knowledge'] == original
    api.save(knowledge={'libraries': []})
    api.json('/api/data/import', 'POST', {'data': exported})
    assert api.snapshot()['knowledge'] == original
    invalid = dict(old, fields={**old['fields'], 'url': '非法修改'})
    api.json('/api/data/save', 'POST', {'knowledge': dict(original, lib_history=[invalid]),
             '_revisions': api.snapshot()['_revisions']}, status=400)
    api.json('/api/data/import', 'POST', {'data': {**exported, 'knowledge': dict(original, lib_history=[invalid])}},
             status=400)
    assert api.snapshot()['knowledge'] == original
    api.save(knowledge={'libraries': []})
    partial = dict(old, fields={'level': '临时'})
    api.json('/api/data/import', 'POST', {'data': {'knowledge': dict(original, lib_history=[partial])}})
    assert api.snapshot()['knowledge']['lib_history'][0]['fields'] == partial['fields']
