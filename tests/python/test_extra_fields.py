"""Exercise custom fields through the real API in the isolated workflow database."""
import importlib
from pathlib import Path
import sqlite3
from unittest.mock import patch

from test_business_workflow import workflow_api

SAVE = '/api/data/save'
SIZE = {'name': '尺码', 'type': 'select', 'options': ['S', 'M']}
VENUE = {'name': '场地', 'type': 'text'}


def test_forms_export_restore_and_older_records(workflow_api):
    api = workflow_api
    room = {**VENUE, 'value': '一号厅'}
    address = {'name': '寄送要求', 'type': 'longText', 'value': '工作日\n前台签收'}
    api.save(projects=[{'id': 'old', 'name': '老项目'},
                       {'id': 'new', 'name': '新项目', 'budget': 0, 'extraFields': [room]}],
             projectFieldDefaults={'fields': [VENUE]},
             organizations=[{'id': 'org', 'name': '机构', 'extraFields': [address]}],
             organizationFieldDefaults={'fields': [{'name': '分部数量', 'type': 'number'}]})
    data = api.json('/api/data/export')['data']
    assert data['projectFieldDefaults'] == {'fields': [VENUE]}
    assert data['playerFieldDefaults'] == {'fields': []}
    assert data['organizations'][0]['extraFields'] == [address]
    api.save(projects=[], organizations=[], projectFieldDefaults={'fields': []})
    api.json('/api/data/import', 'POST', {'data': data})
    restored = api.snapshot()
    projects = {r['id']: r for r in restored['projects']}
    assert not projects['old'].get('extraFields')
    assert projects['new']['extraFields'] == [room]
    assert projects['new']['budget'] == 0
    assert restored['organizations'][0]['extraFields'] == [address]
    assert restored['projectFieldDefaults'] == data['projectFieldDefaults']
    api.save(projectFieldDefaults={'fields': []})
    assert api.snapshot()['projects'] == restored['projects']


def test_player_and_definition_are_one_write_without_roster_read(workflow_api):
    api = workflow_api
    initial = api.snapshot()['_revisions']['playerFieldDefaults']
    defaults = {'revision': initial, 'value': {'fields': [SIZE]}}
    registration = {'workName': '原作', 'instructor': '老师'}
    row = {'name': '演示选手', 'extraFields': [{**SIZE, 'value': 'S'}],
           'customFields': registration, '_fieldDefaults': defaults}
    store = importlib.import_module('server.database.store').data_store
    with patch.object(store.players, 'get_all', side_effect=AssertionError('full roster read')):
        saved = api.json(SAVE, 'POST', {'_playerCreate': row})['player']
    assert saved['extraFields'] == row['extraFields']
    assert saved['customFields'] == registration
    api.json(SAVE, 'POST', {'_playerCreate': row}, status=409)
    snapshot = api.snapshot()
    assert len(snapshot['players']) == 1
    assert snapshot['playerFieldDefaults'] == defaults['value']
    update = {'before': saved, 'changes': {'extraFields': [{**SIZE, 'value': 'M'}]},
              '_fieldDefaults': {'revision': initial, 'value': {'fields': []}}}
    api.json(SAVE, 'POST', {'_playerEdit': update}, status=409)
    assert api.snapshot()['players'][0] == saved
    update['_fieldDefaults']['revision'] = snapshot['_revisions']['playerFieldDefaults']
    api.json(SAVE, 'POST', {'_playerCreate': {**row, 'orgId': 'missing',
                                             '_fieldDefaults': update['_fieldDefaults']}}, status=400)
    assert api.snapshot()['playerFieldDefaults'] == defaults['value']
    edited = api.json(SAVE, 'POST', {'_playerEdit': update})['player']
    assert edited['extraFields'][0]['value'] == 'M'
    assert edited['customFields'] == registration
    assert api.snapshot()['playerFieldDefaults'] == {'fields': []}


def test_batch_import_only_collects_prefixed_fields_and_preserves_types(workflow_api):
    api = workflow_api
    api.save(playerFieldDefaults={'fields': [SIZE]},
             organizationFieldDefaults={'fields': [{'name': '寄送', 'type': 'boolean'}]},
             projectFieldDefaults={'fields': [{'name': '人数', 'type': 'number'}]})
    for section, rows in {
        'players': [{'姓名': '选手', '自定义·尺码': 'M', '自定义·学校': '二中', '无关': '跳过'},
                    {'姓名': '错项', '自定义·尺码': 'XS'}],
        'organizations': [{'机构名称': '机构', '自定义·寄送': '否', '自定义·空值': ''},
                          {'机构名称': '错项', '自定义·寄送': 'NO'}],
        'projects': [{'项目名称': '项目', '自定义·人数': '0', '预算': '123.50', '自定义·流程': '舞蹈\n音乐'},
                     {'项目名称': '错项', '自定义·人数': 'NaN'}],
    }.items():
        result = api.json('/api/import-' + section, 'POST', {section: rows})
        assert result['imported'] == result['failed'] == 1, result
    snap = api.snapshot()
    assert snap['players'][0]['extraFields'] == [{**SIZE, 'value': 'M'},
                                                {'name': '学校', 'type': 'text', 'value': '二中'}]
    assert snap['organizations'][0]['extraFields'] == [{'name': '寄送', 'type': 'boolean', 'value': '否'}]
    assert snap['projects'][0]['budget'] == 123.5
    assert snap['projects'][0]['extraFields'] == [{'name': '人数', 'type': 'number', 'value': '0'},
                                                 {'name': '流程', 'type': 'longText', 'value': '舞蹈\n音乐'}]


def test_invalid_names_values_and_defaults_rejected_by_all_write_paths(workflow_api):
    api = workflow_api
    revision = api.snapshot()['_revisions']
    for fields in [
        [{**SIZE, 'value': 'XL'}],
        [{**SIZE, 'value': '', 'options': ['M', 'Ｍ']}],
        [{'name': 'a', 'type': 'text', 'value': ''}, {'name': 'Ａ', 'type': 'text', 'value': ''}],
        [{'name': '日期', 'type': 'date', 'value': '2026-02-29'}],
        [{'name': '次序', 'type': 'number', 'value': 'nan'}],
        [{'name': 'x', 'type': 'boolean', 'value': 'n'}],
        [{'name': '备注\n', 'type': 'longText', 'value': ''}],
        [{'name': str(i), 'type': 'text', 'value': ''} for i in range(101)]
    ]:
        api.json(SAVE, 'POST', {'_playerCreate': {'name': '错误', 'extraFields': fields}}, status=400)
    api.json(SAVE, 'POST', {'_snapshot': True, '_revisions': {'projects': revision['projects']},
                            'projects': [{'id': 'x', 'name': '错误', 'extraFields': [
                                {'name': '预算', 'type': 'text', 'value': '1'}]}]}, status=400)
    key = 'organizationFieldDefaults'
    api.json(SAVE, 'POST', {'_snapshot': True, '_revisions': {key: revision[key]},
                            key: {'fields': [{**VENUE, 'value': '私有值'}]}}, status=400)
    assert api.snapshot()['_revisions'] == revision


def test_defaults_follow_business_permissions_and_not_admin_settings(workflow_api, monkeypatch):
    api = workflow_api
    store = importlib.import_module('server.database.store').data_store
    permissions = importlib.import_module('server.utils.permissions')
    api.save(playerFieldDefaults={'fields': [SIZE]})
    monkeypatch.setitem(permissions._ROLE_MATRIX_CACHE, 'editor', {
        'organizations': ['view', 'edit'], 'projects': ['view']})
    store.users.update('workflow-admin', {'role': 'editor'})
    api.token = api.json('/api/auth/login', 'POST', {
        'username': 'workflow-admin', 'password': 'workflow-password',
    }, authenticated=False)['access_token']
    snap = api.snapshot()
    assert 'playerFieldDefaults' not in snap and 'playerFieldDefaults' not in snap['_revisions']
    api.save(organizationFieldDefaults={'fields': [VENUE]})
    assert api.snapshot()['organizationFieldDefaults']['fields'] == [VENUE]
    api.json(SAVE, 'POST', {'_snapshot': True, '_revisions': snap['_revisions'],
                            'projectFieldDefaults': {'fields': [VENUE]}}, status=403)
    api.json(SAVE, 'POST', {'_playerCreate': {'name': '无权限', '_fieldDefaults': {}}}, status=403)


def test_upgrade_is_idempotent_and_keeps_legacy_rows(tmp_path):
    from server.database.db import DataStore, Database
    path = tmp_path / 'old.db'
    schema = Path('server/database/schema.sql').read_text(encoding='utf-8')
    old = schema.replace('    extra_fields TEXT,', '').replace('    budget REAL,', '')
    old = '\n'.join(line for line in old.splitlines() if 'stage_names TEXT' not in line)
    with sqlite3.connect(path) as conn:
        conn.executescript(old)
        for table in ('projects', 'organizations', 'players'):
            assert 'extra_fields' not in [r[1] for r in conn.execute(f'PRAGMA table_info({table})')]
            conn.execute(f"INSERT INTO {table} (id,name) VALUES ('old','原有记录')")
    conn.close()
    for _ in range(2):
        store = DataStore(Database(str(path)))
        try:
            for table in ('projects', 'organizations', 'players'):
                record = getattr(store, table).get_by_id('old')
                assert record['name'] == '原有记录'
                assert record['extraFields'] is None
            assert store.projects.get_by_id('old')['budget'] is None
            assert store.projects.get_by_id('old')['stageNames'] is None
        finally:
            store.db.close_connection()
