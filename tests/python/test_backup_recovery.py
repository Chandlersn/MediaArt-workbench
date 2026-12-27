"""Real SQLite backups with disposable roots, including failed writes and legacy formats."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import importlib
import json
from pathlib import Path
from unittest.mock import patch

import pytest
from test_business_workflow import workflow_api
from server.database.db import Database, DataStore
from server.database import maintenance


def test_backups_follow_each_database_not_the_process(tmp_path, monkeypatch):
    import server.config
    monkeypatch.setattr(server.config, 'BASE_DIR', str(tmp_path / 'business'))
    for name in ('a', 'b'):
        db = Database(str(tmp_path / name / 'workbench.db'))
        try:
            assert DataStore(db).save_all_data({'projects': [{'id': name, 'name': name}]})
        finally:
            db.close_connection()
        files = list((tmp_path / name / 'backup').glob('*/workbench_data.json'))
        assert len(files) == 1
        assert json.loads(files[0].read_text(encoding='utf8'))['projects'][0]['id'] == name
    assert not (tmp_path / 'business').exists()


def test_retry_daily_backup_with_partial_data_and_simultaneous_saves(tmp_path):
    today = datetime.now().strftime('%Y-%m-%d')
    for suffix, content in [('00-01', None), ('03-01', '{"projects":'), ('03-02', '{}'),
                            ('03-03', '{"projects": "bad"}'), ('03-04', '{"players":[{}]}')]:
        directory = tmp_path / (today + '_' + suffix)
        directory.mkdir()
        if content:
            (directory / 'workbench_data.json').write_text(content)
    assert not maintenance.has_backup_for_day(tmp_path, today)
    assert maintenance.ensure_daily_backup(tmp_path, lambda: {"players": [None]}) is None
    calls = []

    def provide():
        calls.append(1)
        if len(calls) == 1:
            raise OSError('simulated failure')
        return {'projects': []}

    assert maintenance.ensure_daily_backup(tmp_path, provide) is None
    with ThreadPoolExecutor(6) as pool:
        results = list(pool.map(lambda _: maintenance.ensure_daily_backup(tmp_path, provide), range(8)))
    created, = [r for r in results if r]
    assert len(calls) == 2
    assert maintenance.has_backup_for_day(tmp_path, today)
    target = tmp_path / created / 'workbench_data.json'
    assert json.loads(target.read_text()) == {'projects': []}
    target.write_text('{')
    assert maintenance.ensure_daily_backup(tmp_path, provide)


@pytest.mark.parametrize('kind', ['import', 'export'])
def test_sync_recovery_uses_db_even_with_stale_json(workflow_api, kind):
    api = workflow_api
    store = importlib.import_module('server.database.store').data_store
    migration = importlib.import_module('server.database.migrate')
    assert Path(migration.JSON_FILE).parent == api.root / 'data'
    api.save(projects=[{'id': 'p', 'name': 'existing'}])
    with store.db.transaction():
        store.db.execute("INSERT INTO print_logs (id, doc_type, title) VALUES ('log','certificate','test')")
    Path(migration.JSON_FILE).write_text(json.dumps({'projects': [{'id': 'p', 'name': 'incoming'}]}))
    api.json('/api/data/sync/' + kind, 'POST', {})
    entry, = [b for b in api.json('/api/data/list-backups')['backups'] if b['name'].startswith('pre_')]
    assert entry['scope'] == 'database'
    api.json('/api/data/restore', 'POST', {'backup_name': entry['name'], 'scope': 'business'}, status=409)
    api.json('/api/data/restore', 'POST', {'backup_name': '../' + entry['name']}, status=400)
    source = api.root / 'data' / 'backup' / entry['name']
    assert json.loads((source / 'manifest.json').read_text())['source'] == 'workbench.db'
    (source / 'manifest.json').unlink()  # legacy double-file backup
    api.save(projects=[{'id': 'p', 'name': 'later'}])
    with store.db.transaction():
        store.db.execute("DELETE FROM print_logs")
    result = api.json('/api/data/restore', 'POST', {'backup_name': entry['name']})
    assert result['scope'] == 'database'
    assert api.snapshot()['projects'][0]['name'] == 'existing'
    assert store.db.fetchone('SELECT id FROM print_logs')['id'] == 'log'
    assert api.json('/api/search', query={'modules': 'projects', 'q': 'existing'})['total'] == 1
    api.save(projects=[{'id': 'p', 'name': 'after-restore'}])
    assert api.json('/api/search', query={'modules': 'projects', 'q': 'existing'})['total'] == 0


def test_failed_safety_copy_aborts_sync_and_bad_db_never_falls_back(workflow_api):
    api = workflow_api
    migration = importlib.import_module('server.database.migrate')
    assert Path(migration.JSON_FILE).parent == api.root / 'data'
    api.save(projects=[{'id': 'p', 'name': 'kept'}])
    incoming = json.dumps({'projects': []})
    Path(migration.JSON_FILE).write_text(incoming)
    with patch.object(migration.DataMigrator, 'create_backup', return_value=None):
        for kind in ('import', 'export'):
            api.json('/api/data/sync/' + kind, 'POST', {}, status=500)
    assert Path(migration.JSON_FILE).read_text() == incoming
    directory = Path(migration.BACKUP_DIR) / 'pre_migration_2001-03-04_12-00-00'
    directory.mkdir(parents=True)
    (directory / 'workbench_data.json').write_text(incoming)
    (directory / 'workbench.db').write_bytes(b'bad db')
    api.json('/api/data/restore', 'POST', {'backup_name': directory.name}, status=500)
    assert api.snapshot()['projects'][0]['name'] == 'kept'
    (directory / 'workbench.db').unlink()
    api.json('/api/data/restore', 'POST', {'backup_name': directory.name}, status=400)
    assert api.snapshot()['projects'][0]['name'] == 'kept'
