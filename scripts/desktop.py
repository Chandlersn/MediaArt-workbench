"""Desktop data preparation. The installer can run --preserve with Python -I."""
import argparse
from contextlib import closing
from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import sys
import tempfile
import uuid

DIRECTORIES = ('data', 'config', 'resources', 'MediaArt_Archives', 'assets', 'templates')
DATABASE = Path('data/workbench.db')


def require_stopped(port):
    with socket.socket() as probe:
        probe.bind(('127.0.0.1', port))


def copy_workspace(source, destination, *, upgrade=False):
    """Never replace either workspace. Publish only a complete, verified copy."""
    source = source.resolve(strict=True)
    target = destination.resolve()
    if target.exists() or source == target or source in target.parents:
        raise ValueError('目标目录已存在或位于旧目录中')
    db = source / DATABASE
    if not db.is_file() or not db.stat().st_size:
        raise ValueError('未找到有效旧库，已停止自动迁移')
    target.parent.mkdir(parents=True, exist_ok=True)

    def exclude(folder, names):
        for name in names:
            child = Path(folder) / name
            if child.is_symlink() or getattr(child, 'is_junction', lambda: False)():
                raise ValueError(f'请先核对链接目录 {child}')
        if Path(folder) == db.parent:
            return ['workbench.db', 'workbench.db-shm', 'workbench.db-wal', 'workbench.db-journal']
        return []

    with tempfile.TemporaryDirectory(dir=target.parent, prefix='.preparing-') as tmp:
        stage = Path(tmp) / 'workspace'
        for name in DIRECTORIES:
            original = source / name
            if original.exists():
                exclude(source, [name])
                shutil.copytree(original, stage / name, ignore=exclude)
        with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)) as old, \
                closing(sqlite3.connect(stage / DATABASE)) as new:
            old.backup(new)
            tables = {r[0] for r in new.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not {'users', 'players', 'projects'} <= tables or new.execute(
                    'PRAGMA integrity_check').fetchall() != [('ok',)]:
                raise ValueError('旧数据库校验失败')
        config = stage / 'data/config.json'
        if config.exists():
            settings = json.loads(config.read_text(encoding='utf-8-sig'))
            for key in ('resourcesPath', 'archivePath'):
                value = Path(settings.get(key) or '.')
                if value.is_absolute() and source in value.parents:
                    relative = value.relative_to(source)
                    if relative.parts[0] not in DIRECTORIES:
                        raise ValueError(f'请先迁移自定义目录 {value}')
                    settings[key] = str(relative)
            config.write_text(json.dumps(settings, ensure_ascii=False, indent=2), encoding='utf-8')
        if upgrade:
            # The standalone installer only has stdlib. Run the actual schema upgrade
            # on the disposable copy once the full application is available.
            from server.database.db import Database, DataStore
            candidate = Database(str(stage / DATABASE))
            try:
                DataStore(candidate).load_all_data()
            finally:
                candidate.close_connection()
        stage.rename(target)


def prepare(home, legacy=None):
    os.environ['WORKBENCH_HOME'] = str(home)
    os.environ['WORKBENCH_DATA_DIR'] = str(home / 'data')
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    if not home.exists():
        preserved = sorted(home.parent.glob('before-upgrade-*'), reverse=True)
        if legacy and (legacy / 'data').exists():
            copy_workspace(legacy, home, upgrade=True)
        elif preserved:
            copy_workspace(preserved[0], home, upgrade=True)
    elif not (home / DATABASE).is_file() or not (home / DATABASE).stat().st_size:
        if any(home.iterdir()) or (legacy and (legacy / 'data').exists()) or any(
                home.parent.glob('before-upgrade-*')):
            raise ValueError('用户目录存在但缺少有效数据库，请先核对已有数据')

    import bcrypt
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import init_admin
    from server.database.store import data_store

    with data_store.db.transaction(immediate=True):
        if data_store.users.count() == 0:
            password = init_admin.generate_password()
            data_store.users.create({
                'id': str(uuid.uuid4()), 'username': 'admin', 'role': 'admin', 'real_name': 'admin',
                'password': bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode(),
            })
            if not init_admin.save_initial_password('admin', password):
                raise OSError('初始密码写入失败')
            print('WORKBENCH_ADMIN_CREATED', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--preserve', nargs=2, type=Path, metavar=('LEGACY', 'BACKUPS'))
    parser.add_argument('--legacy-root', type=Path)
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    if args.preserve:
        require_stopped(8080)
        legacy, parent = args.preserve
        copy_workspace(legacy, parent / datetime.now().strftime('before-upgrade-%Y%m%d-%H%M%S-%f'))
        return
    if not args.prepare_only:
        try:
            require_stopped(int(os.environ.get('WORKBENCH_PORT', '8080')))
        except OSError:
            print('WORKBENCH_ERROR:PORT', flush=True)
            raise
    prepare(Path(os.environ['WORKBENCH_HOME']).resolve(), args.legacy_root)
    if not args.prepare_only:
        print("WORKBENCH_PREPARED", flush=True)
        from server.main import main as serve
        serve()


if __name__ == '__main__':
    try:
        main()
    except ImportError:
        print('WORKBENCH_ERROR:RUNTIME', flush=True)
        raise
    except PermissionError:
        print('WORKBENCH_ERROR:PERMISSION', flush=True)
        raise
    except (sqlite3.Error, ValueError):
        print('WORKBENCH_ERROR:DATABASE', flush=True)
        raise
