"""Real JSON restore previews, stale confirmations and recovery copies in temporary homes."""
from importlib import import_module
import json
import sqlite3

import pytest
from test_business_workflow import workflow_api
from test_events import SCOPE, PATH, schedule, update

PREVIEW = '/api/data/restore-preview'
RESTORE = '/api/data/restore'
IMPORT = '/api/data/import'


def copies(api):
    return [b for b in api.json('/api/data/list-backups')['backups']
            if b['name'].startswith('pre_restore_json_')]


def test_restore_keeps_an_administrator_for_rollback(workflow_api):
    api = workflow_api
    original = api.json('/api/data/export')['data']['users']
    admin = original[0]
    for users in ([], [dict(admin, role='viewer')], [dict(admin, isActive=0)]):
        for path in (PREVIEW, IMPORT):
            result = api.json(path, 'POST', {'data': {'users': users}}, status=400)
            assert '管理员' in result['message']
    assert not copies(api) and api.json('/api/data/export')['data']['users'] == original


def test_restore_old_schedule_then_recover_scores_from_exact_pre_restore_copy(workflow_api):
    api = workflow_api
    state = schedule(api)
    first, second, _ = [r['id'] for r in state['entries']]
    update(api, state, 'attendance', attendance='present', ids=[first, second])
    old = api.json('/api/data/backup', 'POST', {})['backup_name']
    payload = {'backup_name': old, 'scope': 'business'}
    update(api, state, 'scores', changes=[{'id': first, 'score': 0}])
    preview = api.json(PREVIEW, 'POST', payload)
    assert 'password' not in str(preview)
    assert {'key': 'eventEntries', 'added': 0, 'updated': 1, 'removed': 0} in preview['sections']
    assert preview['preservedSections'] == [] and not copies(api)
    update(api, state, 'scores', changes=[{'id': second, 'score': 9710}])
    api.json(RESTORE, 'POST', dict(payload, previewVersion=preview['previewVersion']), status=409)
    live = api.json(PATH, query=SCOPE)
    assert [r['score'] for r in live['entries']] == [0, 9710, None] and not copies(api)
    fresh = api.json(PREVIEW, 'POST', payload)
    result = api.json(RESTORE, 'POST', dict(payload, previewVersion=fresh['previewVersion']))
    assert not any(r['score'] is not None for r in api.json(PATH, query=SCOPE)['entries'])
    saved, = copies(api)
    assert saved['name'] == result['rollbackBackup'] and saved['scope'] == 'business'
    assert saved['time'] and saved['date'] and not saved['is_auto']
    back = {'backup_name': saved['name'], 'scope': 'business'}
    back['previewVersion'] = api.json(PREVIEW, 'POST', back)['previewVersion']
    api.json(RESTORE, 'POST', back)
    assert api.json(PATH, query=SCOPE)['entries'] == live['entries']
    assert len(copies(api)) == 2


def test_import_preview_is_private_scoped_and_bound_to_source_and_database(workflow_api):
    api = workflow_api
    api.save(certificates=[
        {'sessionId': 'one', 'certNumber': '001', 'award': '一等奖'},
        {'sessionId': 'two', 'certNumber': '001', 'award': '二等奖'},
    ], projects=[{'id': 'keep', 'name': '保留'}])
    original = api.json('/api/data/export')['data']
    payload = {'data': {'certificates': [
        dict(original['certificates'][0], award='特别奖'), {'sessionId': 'new', 'certNumber': '001'}
    ]}}
    api.json(PREVIEW, 'POST', payload, authenticated=False, status=401)
    preview = api.json(PREVIEW, 'POST', payload)
    assert preview['sections'] == [{'key': 'certificates', 'added': 1, 'updated': 1, 'removed': 1}]
    assert 'projects' in preview['preservedSections'] and '特别奖' not in str(preview)
    assert api.json('/api/data/export')['data'] == original
    api.json(IMPORT, 'POST', {'data': {'certificates': []}, 'previewVersion': preview['previewVersion']}, status=409)
    api.json(IMPORT, 'POST', dict(payload, previewVersion=None), status=409)
    assert not copies(api)
    api.save(projects=[{'id': 'keep', 'name': '已修改'}])
    api.json(IMPORT, 'POST', dict(payload, previewVersion=preview['previewVersion']), status=409)
    preview = api.json(PREVIEW, 'POST', payload)
    result = api.json(IMPORT, 'POST', dict(payload, previewVersion=preview['previewVersion']))
    assert result['restoredSections'] == ['certificates']
    assert api.snapshot()['projects'][0]['name'] == '已修改'
    assert any(c['sessionId'] == 'new' for c in api.snapshot()['certificates'])
    assert result['rollbackBackup'] == copies(api)[0]['name']


def test_preview_rechecks_named_file_and_never_rolls_back_sqlite(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'keep', 'name': '保留'}])
    name = api.json('/api/data/backup', 'POST', {})['backup_name']
    payload = {'backup_name': name}
    version = api.json(PREVIEW, 'POST', payload)['previewVersion']
    folder = api.root / 'data' / 'backup' / name
    (folder / 'workbench_data.json').write_text(json.dumps({'projects': []}), encoding='utf-8')
    api.json(RESTORE, 'POST', dict(payload, previewVersion=version), status=409)
    (folder / 'workbench.db').write_bytes(b'dummy')
    (folder / 'manifest.json').write_text(json.dumps({'source': 'workbench.db'}), encoding='utf-8')
    api.json(PREVIEW, 'POST', payload, status=400)
    api.json(RESTORE, 'POST', dict(payload, previewVersion=version), status=400)
    for invalid in ({'data': {}}, {'data': {'players': [None]}}, {'backup_name': '../bad'},
                    {'data': {'settings': {}}, 'backup_name': name}):
        api.json(PREVIEW, 'POST', invalid, status=400)
    assert not copies(api) and api.snapshot()['projects'][0]['name'] == '保留'


def test_local_rollback_reverses_first_library_setup_but_old_json_preserves_it(workflow_api):
    from test_business_libraries import SNAPSHOT
    api = workflow_api
    original = api.snapshot()['knowledge']
    assert 'libraries' not in original
    result = api.json(IMPORT, 'POST', {'data': {'knowledge': SNAPSHOT}})
    before = api.snapshot()['knowledge']
    legacy = {'data': {'knowledge': original}}
    assert api.json(PREVIEW, 'POST', legacy)['sections'][0]['removed'] == 0
    api.json(IMPORT, 'POST', legacy)
    assert api.snapshot()['knowledge'] == before
    request = {'backup_name': result['rollbackBackup']}
    preview = api.json(PREVIEW, 'POST', request)
    counts = next(row for row in preview['sections'] if row['key'] == 'knowledge')
    assert counts['removed'] == len(SNAPSHOT['libraries']) + len(SNAPSHOT['lib_venues'])
    api.json(RESTORE, 'POST', dict(request, previewVersion=preview['previewVersion']))
    assert api.snapshot()['knowledge'] == original


@pytest.mark.parametrize('named', [False, True])
def test_legacy_restores_stop_when_protection_fails_and_lock_while_publishing(workflow_api, monkeypatch, named):
    api = workflow_api
    name = api.json('/api/data/backup', 'POST', {})['backup_name']
    api.save(projects=[{'id': 'keep', 'name': '不能丢'}])
    module = import_module('server.resources.backups')
    path, request = (RESTORE, {'backup_name': name}) if named else (IMPORT, {'data': {'projects': []}})
    checks = []

    def fail(file, payload):
        checks.append(payload['projects'][0]['name'])
        other = sqlite3.connect(api.root / 'data' / 'workbench.db', timeout=0)
        try:
            with pytest.raises(sqlite3.OperationalError, match='locked'):
                other.execute('BEGIN IMMEDIATE')
            checks.append('locked')
        finally:
            other.close()
        raise OSError('disk full')

    with monkeypatch.context() as m:
        m.setattr(module, 'atomic_json', fail)
        api.json(path, 'POST', request, status=500)
    assert checks == ['不能丢', 'locked']
    assert not copies(api) and api.snapshot()['projects'][0]['name'] == '不能丢'
    assert api.json(path, 'POST', request)['rollbackBackup'] == copies(api)[0]['name']
    assert not api.snapshot()['projects']
