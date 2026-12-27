"""启动期维护：数据库完整性自检 + 每日自动备份 + 备份轮转。

背景：
- 本项目曾出现过 `workbench.db` 损坏，直到启动时报错才发现，缺乏主动体检；
- `data/backup` 的自动备份长期只增不减（一度 143 份 / 124MB），既占空间，
  也让「该恢复哪一份」难以判断；
- **`rotate_backups` 只删旧的、从不创建，手动备份又要用户自己点** ——
  结果是 `data/backup` 可能长期为空，本地单机一旦数据库损坏就无从恢复。
  所以补上 `ensure_daily_backup`（每日一份）。

这里把三件事收进启动流程：先体检、再备份、最后按需轮转。任一步出错都不阻断启动。
"""

import os
import re
import json
import shutil
import logging
import tempfile
import threading
from pathlib import Path
from contextlib import contextmanager
from datetime import datetime

logger = logging.getLogger(__name__)

# 备份目录名形如 2026-09-11_18-49 或 2026-05-02_14-03-21（秒可选）
# 带前缀的（如 migration_xxx）是迁移快照，不在自动轮转范围内，避免误删
#
# 这里区分两种备份：
#   _ANY_BACKUP_NAME  全部备份（自动 + 手动）—— 用于「今天是否已有备份」判断
#   _AUTO_BACKUP_NAME 仅自动备份（纯时间戳，无 uuid）—— **只有这类才参与轮转**
#
# 为什么手动备份不轮转：手动备份是用户主动创建的（通常在重要操作前），
# 被自动轮转删掉会让他在真正需要时找不到 —— 而每份只有几十 KB、创建频率也低，
# 不构成空间问题。
_ANY_BACKUP_NAME = re.compile(r'^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(?:-\d{2})?(?:_[0-9a-f]{8}|_retry\d{6})?$')
_AUTO_BACKUP_NAME = re.compile(r'^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}(?:-\d{2})?(?:_retry\d{6})?$')

_daily_lock = threading.Lock()
_last_valid = None


def atomic_json(path, payload):
    """同卷临时文件完成写入后再替换，失败保留原件。"""
    path = Path(path)
    with tempfile.TemporaryDirectory(dir=path.parent, prefix='.pending-') as tmp:
        stage = Path(tmp) / path.name
        with stage.open('w', encoding='utf-8') as stream:
            json.dump(payload, stream, ensure_ascii=False, indent=2, allow_nan=False)
            stream.flush()
            os.fsync(stream.fileno())
        with stage.open(encoding='utf-8') as stream:
            json.load(stream)
        os.replace(stage, path)


@contextmanager
def publish_backup(root, name, source):
    root = Path(root)
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root, prefix='.pending-') as tmp:
        stage = Path(tmp) / 'snapshot'
        stage.mkdir()
        yield stage
        atomic_json(stage / 'manifest.json', {
            'source': source, 'createdAt': datetime.now().isoformat(timespec='seconds'),
            'scope': 'database' if source == 'workbench.db' else 'business',
        })
        stage.rename(root / name)


def backup_scope(directory):
    """旧迁移目录中的 JSON 是同步输入或旧导出，不能用来回滚数据库。"""
    path = Path(directory)
    manifest = path / 'manifest.json'
    if manifest.exists():
        try:
            info = json.loads(manifest.read_text(encoding='utf-8'))
            source = info.get('source') if isinstance(info, dict) else None
            if source not in ('workbench.db', 'workbench_data.json'):
                return 'invalid'
        except (ValueError, OSError):
            return 'invalid'
    elif (path / 'workbench.db').is_file() or path.name.startswith(('pre_migration_', 'pre_export_', 'pre_restore_', 'migration_')):
        source = 'workbench.db'
    else:
        source = 'workbench_data.json'
    if not (path / source).is_file():
        return 'invalid'
    return 'database' if source == 'workbench.db' else 'business'


def check_db_integrity(db_path):
    """对 SQLite 做完整性自检。

    @return: (是否完好, 结果摘要)
    """
    if not db_path or not os.path.isfile(db_path):
        return False, f'数据库文件不存在: {db_path}'
    import sqlite3
    try:
        conn = sqlite3.connect(db_path)
        try:
            row = conn.execute('PRAGMA integrity_check').fetchone()
            result = row[0] if row else 'unknown'
        finally:
            conn.close()
        ok = str(result).strip().lower() == 'ok'
        return ok, result
    except Exception as e:
        return False, f'自检失败: {e}'


def is_auto_backup(name):
    """该备份目录名是否为自动备份（纯时间戳，无 uuid）。

    自动备份由系统每日创建、受 keep=20 的保留策略约束；
    手动备份（用户主动创建）不参与轮转，一律保留。
    """
    return bool(_AUTO_BACKUP_NAME.match(name or ''))


def _signature(path):
    stat = path.stat()
    return stat.st_size, stat.st_mtime_ns


def _validate_business_backup(data):
    from server.database.db import DataStore, WRITABLE_SECTIONS
    if not isinstance(data, dict) or not WRITABLE_SECTIONS.intersection(data):
        raise ValueError('备份不包含业务数据')
    DataStore._validate_snapshot(data)


def has_backup_for_day(backup_dir, day):
    """只认能读取的业务快照，空目录或半写入的文件不影响重试。"""
    global _last_valid
    if not backup_dir:
        return False
    root = Path(backup_dir).resolve()
    try:
        for path in root.iterdir():
            if not path.name.startswith(day + '_') or not _ANY_BACKUP_NAME.fullmatch(path.name):
                continue
            if backup_scope(path) != 'business':
                continue
            source = path / 'workbench_data.json'
            try:
                data = json.loads(source.read_text(encoding='utf-8'))
                _validate_business_backup(data)
                _last_valid = (root, day, source, _signature(source))
                return True
            except (ValueError, OSError):
                continue
    except OSError:
        return False
    return False


def ensure_daily_backup(backup_dir, payload_provider, keep=20, force=False):
    """多线程写入只发布一份。目录和日期均匹配、文件未变时复用校验结果。"""
    global _last_valid
    if not backup_dir:
        return None
    with _daily_lock:
        try:
            root = Path(backup_dir).resolve()
            now = datetime.now()
            day = now.strftime('%Y-%m-%d')
            if not force and _last_valid and _last_valid[:2] == (root, day):
                try:
                    if _signature(_last_valid[2]) == _last_valid[3]:
                        return None
                except OSError:
                    pass
            if has_backup_for_day(root, day):
                return None
            # 同一秒内重试也不覆盖已有的残缺文件。
            name = now.strftime('%Y-%m-%d_%H-%M-%S')
            if (root / name).exists():
                name += now.strftime('_retry%f')
            payload = payload_provider()
            _validate_business_backup(payload)
            filename = 'workbench_data.json'
            with publish_backup(root, name, filename) as stage:
                atomic_json(stage / filename, payload)
            source = root / name / filename
            _last_valid = (root, day, source, _signature(source))
            rotate_backups(root, keep=keep)
            logger.info('已创建每日自动备份 %s', name)
            return name
        except Exception as e:
            logger.warning('创建每日自动备份失败（不影响使用）: %s', e)
            return None


def rotate_backups(backup_dir, keep=20):
    """只保留最新的 keep 份**自动**备份，其余删除。

    ⚠️ **手动备份（带 uuid 的那种）不参与轮转，一律保留** ——
    那是用户主动创建的（通常在重要操作前），被自动清理掉会让他在真正需要时找不到。
    带前缀的（migration_* 等）迁移快照同样保留。

    自动备份名为纯时间戳 `YYYY-MM-DD_HH-MM(-SS)`，字典序即时间序，
    直接按名倒序即可取最新。

    @return: 被删除的份数
    """
    if not backup_dir or not os.path.isdir(backup_dir) or keep < 0:
        return 0
    try:
        names = [d for d in os.listdir(backup_dir)
                 if _AUTO_BACKUP_NAME.match(d) and os.path.isdir(os.path.join(backup_dir, d))]
    except OSError as e:
        logger.warning(f"读取备份目录失败: {e}")
        return 0

    names.sort(reverse=True)
    removed = 0
    for name in names[keep:]:
        shutil.rmtree(os.path.join(backup_dir, name), ignore_errors=True)
        if not os.path.exists(os.path.join(backup_dir, name)):
            removed += 1
    return removed
