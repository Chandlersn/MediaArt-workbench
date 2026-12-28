"""离线验证首启、跨版本备份、旧库迁移与出错保护。"""
from contextlib import closing, ExitStack
import http.client
import shutil
import time
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys

import bcrypt
import pytest


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'scripts/desktop.py'


def test_cold_navigation_can_queue_a_burst_of_browser_connections():
    from server.main import ThreadingWorkbenchServer, WorkbenchHTTPRequestHandler
    # Model a busy accept loop, without sleeps or relying on thread scheduling.
    with ThreadingWorkbenchServer(('127.0.0.1', 0), WorkbenchHTTPRequestHandler) as server:
        with ExitStack() as connections:
            for _ in range(16):
                connections.enter_context(socket.create_connection(server.server_address, timeout=2))


def launch(home, *args, success=True):
    env = dict(os.environ, WORKBENCH_HOME=str(home), PYTHONDONTWRITEBYTECODE='1',
               PYTHONIOENCODING='utf-8')
    result = subprocess.run([sys.executable, SCRIPT, *args], env=env,
                            capture_output=True, encoding='utf8', timeout=20)
    assert (result.returncode == 0) == success, result.stderr
    return result.stdout


def test_empty_desktop_bootstrap_and_restart(tmp_path):
    home = tmp_path / '新用户'
    output = launch(home, '--prepare-only')
    note = home / 'data/initial_password.txt'
    password = note.read_text(encoding='utf8').split('password: ')[1].strip()
    assert 'WORKBENCH_ADMIN_CREATED' in output and password not in output
    assert 'WORKBENCH_ADMIN_CREATED' not in launch(home, '--prepare-only')
    with closing(sqlite3.connect(home / 'data/workbench.db')) as conn:
        [(name, role, digest)] = conn.execute('SELECT username, role, password FROM users')
        assert (name, role) == ('admin', 'admin')
        assert bcrypt.checkpw(password.encode(), digest.encode())


def test_desktop_upgrades_backup_with_wal_and_keeps_existing_home(tmp_path):
    from scripts.desktop import copy_workspace
    old = tmp_path / '程序' / 'resources'
    launch(old, '--prepare-only')
    data = old / 'data'
    (old / 'resources').mkdir()
    (old / 'resources/sample').write_bytes(b'old')
    (data / 'config.json').write_text(json.dumps({'resourcesPath': str(old / 'resources')}))
    dest = tmp_path / 'user'
    backup = dest / 'before-upgrade-001'
    home = dest / 'workbench'
    with closing(sqlite3.connect(data / 'workbench.db')) as db:
        db.execute("UPDATE users SET username = 'existing'")
        db.commit()
        copy_workspace(old, backup)
    assert 'WORKBENCH_ADMIN_CREATED' not in launch(home, '--prepare-only')
    assert (backup / 'resources/sample').read_bytes() == b'old'
    assert (home / 'resources/sample').read_bytes() == b'old'
    assert json.loads((home / 'data/config.json').read_text())['resourcesPath'] == 'resources'
    with closing(sqlite3.connect(home / 'data/workbench.db')) as db:
        assert db.execute('SELECT username FROM users').fetchall() == [('existing',)]
        db.execute("UPDATE users SET username = 'new'")
        db.commit()
    launch(home, '--prepare-only', '--legacy-root', old)
    with closing(sqlite3.connect(home / 'data/workbench.db')) as db:
        assert db.execute('SELECT username FROM users').fetchall() == [('new',)]
    with pytest.raises(ValueError):
        copy_workspace(old, home)


def test_desktop_rejects_corrupt_legacy_and_occupied_port(tmp_path):
    from scripts.desktop import require_stopped
    old, home = tmp_path / 'old', tmp_path / 'home'
    (old / 'data').mkdir(parents=True)
    db = old / 'data/workbench.db'
    db.write_bytes(b'broken')
    error = launch(home, '--prepare-only', '--legacy-root', old, success=False)
    assert 'WORKBENCH_ERROR:DATABASE' in error
    assert not home.exists() and db.read_bytes() == b'broken'
    with socket.socket() as busy:
        busy.bind(('127.0.0.1', 0))
        busy.listen()
        with pytest.raises(OSError):
            require_stopped(busy.getsockname()[1])
        env = dict(os.environ, WORKBENCH_HOME=str(home), WORKBENCH_PORT=str(busy.getsockname()[1]))
        result = subprocess.run([sys.executable, SCRIPT], env=env, capture_output=True, timeout=10)
        assert result.returncode and b'WORKBENCH_ERROR:PORT' in result.stdout
        assert not home.exists()


def test_desktop_upgrade_rehearses_schema_before_switch(tmp_path):
    old, home = tmp_path / 'legacy', tmp_path / 'home'
    (old / 'data').mkdir(parents=True)
    with closing(sqlite3.connect(old / 'data/workbench.db')) as db:
        for table in ('users', 'players', 'projects'):
            db.execute(f'CREATE TABLE {table}(id TEXT PRIMARY KEY)')
    launch(home, '--prepare-only', '--legacy-root', old, success=False)
    assert not home.exists()
    assert (old / 'data/workbench.db').is_file()


@pytest.mark.skipif(sys.platform != 'win32' or sys.maxsize <= 2**32, reason='Windows x64 desktop only')
def test_packaged_runtime_boots_and_authenticates_without_host_python(tmp_path):
    resources = tmp_path / '安装 路径' / 'resources'
    home = tmp_path / '用户数据'
    shutil.copytree(ROOT / 'server', resources / 'server',
                    ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
    (resources / 'scripts').mkdir()
    for name in ('desktop.py', 'init_admin.py'):
        shutil.copyfile(ROOT / 'scripts' / name, resources / 'scripts' / name)
    (resources / 'dist').mkdir()
    (resources / 'dist/index.html').write_bytes(b'workbench-test')
    subprocess.run([sys.executable, ROOT / 'scripts/build_desktop_runtime.py', resources],
                   check=True, timeout=90)
    runtime = resources / 'runtime'
    assert not (runtime / 'packages/pytest').exists()
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', 0))
        port = probe.getsockname()[1]
    env = dict(os.environ, WORKBENCH_HOME=str(home), WORKBENCH_PORT=str(port),
               WORKBENCH_HOST='127.0.0.1', WORKBENCH_DESKTOP_INSTANCE='test-instance',
               PYTHONPATH='invalid', PYTHONHOME='invalid', PATH=os.environ['SystemRoot'] + r'\System32')
    process = subprocess.Popen([runtime / 'python.exe', '-I', '-B', '-X', 'utf8',
                                resources / 'scripts/desktop.py', '--legacy-root', resources],
                               env=env, cwd=resources, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        for _ in range(100):
            assert process.poll() is None, process.stdout.read().decode('utf8', 'replace')
            with closing(http.client.HTTPConnection('127.0.0.1', port, timeout=3)) as conn:
                try:
                    conn.request('GET', '/api/status')
                except ConnectionRefusedError:
                    time.sleep(0.1)
                    continue
                result = conn.getresponse()
                assert result.getheader('X-Workbench-Instance') == 'test-instance'
                assert json.loads(result.read())['counts']['users'] == 1
                break
        else:
            pytest.fail('desktop runtime did not start')
        with closing(http.client.HTTPConnection('127.0.0.1', port, timeout=5)) as conn:
            credentials = (home / 'data/initial_password.txt').read_text(encoding='utf8')
            pwd = credentials.split('password: ')[1].strip()
            conn.request('POST', '/api/auth/login', json.dumps({'username': 'admin', 'password': pwd}),
                         headers={'Content-Type': 'application/json'})
            assert json.loads(conn.getresponse().read())['success']
        assert not (resources / 'data').exists()
    finally:
        if process.poll() is None:
            process.terminate()
        process.communicate(timeout=10)
