"""Business backup lifecycle and legacy migration. The router handles authorization."""
from datetime import datetime
import hashlib
import json
import logging
import os
import re
from typing import Any, Dict, List, Tuple
import uuid

from server.database.db import SnapshotBackupError, SnapshotConflictError, WRITABLE_SECTIONS
from server.database.libraries import LEGACY_BUCKETS
from server.database.maintenance import atomic_json, backup_scope, publish_backup
from server.resources.file_names import valid_entity_name
from server.resources.http import _json_body, _ok
from server.utils.trash import send_to_trash

logger = logging.getLogger(__name__)

# 备份目录名形如 2026-09-29_20-15-30，也兼容 migration_ 前缀
_BACKUP_NAME_RE = re.compile(r'^(?:\w+_)?(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})(?:-(\d{2}))?(?:_[0-9a-f]{8}|_retry\d{6})?$')


def _split_backup_name(name: str) -> Tuple[str, str]:
    """把备份目录名拆成 (日期, 时间)，无法识别返回 ('', '')。"""
    m = _BACKUP_NAME_RE.match(name or '')
    if not m:
        return '', ''
    date, hh, mm, ss = m.groups()
    return date, f"{hh}:{mm}:{ss or '00'}"


def _preview_version(current, restore, source, name):
    # Bind the confirmation to both the live snapshot and the proposed restore.
    # The source revisions only serve legacy imports, never concurrency checks.
    payload = [current['_revisions'], restore, source.get('knowledge'), name]
    text = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False)
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def _records(key, value, legacy=False):
    """Comparable entries by stable identity. Settings count top-level keys."""
    if key == 'certificates':
        return {(str(row.get('sessionId', row.get('session_id', ''))),
                 str(row.get('certNumber', row.get('cert_number')))): row for row in value}
    if key == 'costCatalog':
        value = value['items']
    if key == 'knowledge':
        # A backup predating custom libraries only replaces the legacy buckets.
        return {(kind, str(row['id'])): row for kind, rows in value.items()
                if not legacy or kind in LEGACY_BUCKETS for row in rows}
    if isinstance(value, list):
        return {str(row['id']): row for row in value}
    return value


def _changes(key, current, restore, exact_restore):
    legacy = key == 'knowledge' and 'libraries' not in restore and not exact_restore
    before, after = _records(key, current, legacy), _records(key, restore, legacy)
    shared = before.keys() & after.keys()
    return {'key': key, 'added': len(after) - len(shared), 'removed': len(before) - len(shared),
            'updated': sum(before[k] != after[k] for k in shared)}


def _has_admin(users):
    return isinstance(users, list) and any(
        isinstance(user, dict) and user.get('role') == 'admin'
        and user.get('isActive', user.get('is_active', 1)) in (1, '1')
        and user.get('username') and user.get('password')
        for user in users)


class BackupService:
    def __init__(self, store, directory):
        self.store = store
        self.directory = directory

    def restore_payload(self, payload, *, preview=False, options=None, name=''):
        if not isinstance(payload, dict) or not payload:
            return _ok({'success': False, 'message': '备份必须是包含业务数据的 JSON 对象'}, 400)
        payload = dict(payload)
        if 'settings' in payload and 'config' not in payload:
            payload['config'] = payload['settings']
        restore = {k: v for k, v in payload.items() if k in WRITABLE_SECTIONS}
        if not restore:
            return _ok({'success': False, 'message': '备份中没有可恢复的业务数据'}, 400)
        # An operator must still be able to open Backup Manager to undo the restore.
        if ('users' in restore and not _has_admin(restore['users'])
                and self.store.db.fetchval("SELECT 1 FROM users WHERE role='admin' AND is_active=1 LIMIT 1")):
            return _ok({'success': False, 'message': '备份中的账号没有可用管理员，恢复后将无法回退。请核对账号或仅导入业务数据。'}, 400)
        # 旧版导出没有包含全部数据域：只恢复备份实际提供的段，缺失段保持原样。
        source = payload.get('_revisions')
        source = source if isinstance(source, dict) else {}
        exact_restore = name.startswith('pre_restore_json_')
        if preview:
            try:
                self.store._validate_snapshot(restore)
                current = self.store.load_all_data()
                version = _preview_version(current, restore, source, name)
                sections = [_changes(key, current[key], restore[key], exact_restore) for key in sorted(restore)]
            except (ValueError, TypeError, KeyError, RecursionError):
                return _ok({'success': False, 'message': '备份数据格式无效，无法预览'}, 400)
            return _ok({'success': True, 'previewVersion': version, 'sections': sections,
                        'preservedSections': sorted(WRITABLE_SECTIONS.difference(restore))})

        options = options or {}
        rollback = datetime.now().strftime('pre_restore_json_%Y-%m-%d_%H-%M-%S_') + uuid.uuid4().hex[:8]

        def protect(current):
            if ('previewVersion' in options and
                    options['previewVersion'] != _preview_version(current, restore, source, name)):
                raise SnapshotConflictError(restore)
            self.store._validate_snapshot(current)
            with publish_backup(self.directory, rollback, 'workbench_data.json') as stage:
                atomic_json(stage / 'workbench_data.json', current)

        try:
            saved = self.store.save_all_data({**restore, '_snapshot': True}, import_revisions=source,
                                             before_restore=protect, exact_restore=exact_restore)
        except SnapshotConflictError:
            return _ok({'success': False, 'message': '预览后本机数据或备份已变化，请重新预览，当前数据未覆盖'}, 409)
        except SnapshotBackupError:
            logger.exception('无法保存恢复前的业务快照')
            return _ok({'success': False, 'message': '无法创建恢复前备份，已停止恢复。请检查可用空间和目录权限。'}, 500)
        if not saved:
            return _ok({'success': False, 'message': '备份字段或关联数据无效，未修改任何现有数据'}, 400)
        return _ok({'success': True, 'message': '业务数据已恢复',
                    'rollbackBackup': rollback, 'restoredSections': sorted(restore)})

    def backup(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """直接从服务端的一致快照创建业务数据备份，不信任客户端缓存。"""
        payload = self.store.load_all_data()
        name = datetime.now().strftime('%Y-%m-%d_%H-%M-%S') + '_' + uuid.uuid4().hex[:8]
        try:
            with publish_backup(self.directory, name, 'workbench_data.json') as stage:
                atomic_json(stage / 'workbench_data.json', payload)
        except Exception as e:
            logger.error(f"创建备份失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': f'创建备份失败: {e}'}, 500)

        # 只轮转自动备份，保留手动创建的所有备份。
        try:
            from server.database.maintenance import rotate_backups
            rotate_backups(self.directory, keep=20)
        except Exception as e:
            logger.warning(f"备份轮转跳过: {e}")

        return _ok({'success': True, 'message': '备份创建成功', 'backup_name': name})

    def list_backups(self) -> Dict[str, Any]:
        """列出 data/backup 下的备份目录。"""
        backups: List[Dict[str, Any]] = []
        if os.path.isdir(self.directory):
            try:
                names = sorted(os.listdir(self.directory), reverse=True)
            except OSError as e:
                logger.warning(f"读取备份目录失败: {e}")
                names = []
            for name in names:
                path = os.path.join(self.directory, name)
                if not os.path.isdir(path) or name.startswith('.'):
                    continue
                scope = backup_scope(path)
                date, time_str = _split_backup_name(name)
                try:
                    from server.database.maintenance import is_auto_backup
                    auto = is_auto_backup(name)
                except Exception:
                    auto = False
                backups.append({
                    'name': name,
                    'date': date,
                    'time': time_str,
                    'has_data': scope != 'invalid',
                    'scope': scope,
                    'is_auto': auto,
                })
        return _ok({'success': True, 'backups': backups})

    def restore(self, request_context: Dict[str, Any], *, preview=False) -> Dict[str, Any]:
        """服务端校验后恢复备份中所有业务段；SQLite 备份通过在线备份 API 恢复。"""
        payload = _json_body(request_context)
        if preview and isinstance(payload, dict) and 'data' in payload:
            if 'backup_name' in payload:
                return _ok({'success': False, 'message': '请只选择一个恢复来源'}, 400)
            return self.restore_payload(payload['data'], preview=True)
        raw_name = (payload or {}).get('backup_name', '') if isinstance(payload, dict) else ''
        if not valid_entity_name(raw_name) or raw_name.startswith('.'):
            return _ok({'success': False, 'message': '备份名称无效'}, 400)
        name = raw_name

        backup_path = os.path.join(self.directory, name)
        if not os.path.isdir(backup_path):
            return _ok({'success': False, 'message': f'备份不存在: {name}'}, 404)

        scope = backup_scope(backup_path)
        if scope == 'invalid':
            return _ok({'success': False, 'message': '备份不完整或来源无效，已中止恢复'}, 400)
        if payload.get('scope', scope) != scope:
            return _ok({'success': False, 'message': '备份类型发生变化，请重新确认'}, 409)
        if scope == 'database':
            if preview or 'previewVersion' in payload:
                return _ok({'success': False, 'message': '整库备份需要单独确认，不能按 JSON 快照恢复'}, 400)
            from server.database.migrate import DataMigrator
            if DataMigrator().rollback_from_backup(name):
                return _ok({'success': True, 'scope': scope, 'message': '数据库已恢复'})
            return _ok({'success': False, 'message': '数据库校验或恢复失败，未使用目录中的 JSON'}, 500)

        try:
            with open(os.path.join(backup_path, 'workbench_data.json'), encoding='utf-8') as f:
                data = json.load(f)
        except (OSError, ValueError):
            return _ok({'success': False, 'message': '备份文件损坏，已中止恢复'}, 400)
        response = self.restore_payload(data, preview=preview, options=payload, name=name)
        response['body']['scope'] = scope
        return response

    def delete_backup(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """删除一份备份。

        备份目录在 data/backup/ 下，属于用户数据；删除走回收站（`send_to_trash`），
        误删可从回收站恢复 —— 与项目里其他删除行为保持一致。
        仅允许删除 backup 目录的**直接子项**，杜绝借备份名做路径穿越。
        """
        payload = _json_body(request_context)
        raw_name = (payload or {}).get('name', '') if isinstance(payload, dict) else ''
        if not valid_entity_name(raw_name) or raw_name.startswith('.'):
            return _ok({'success': False, 'message': '备份名称无效'}, 400)
        name = raw_name

        backup_root = os.path.abspath(self.directory)
        target = os.path.abspath(os.path.join(backup_root, name))
        # 必须是 backup 目录的直接子项（父目录正好是 backup_root）
        if os.path.dirname(target) != backup_root or not os.path.isdir(target):
            return _ok({'success': False, 'message': f'备份不存在: {name}'}, 404)

        try:
            if send_to_trash(target):
                return _ok({'success': True, 'message': '备份已删除，可在回收站中恢复'})
            return _ok({'success': False, 'message': '删除失败'}, 500)
        except Exception as e:
            logger.error(f"删除备份失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': f'删除失败: {e}'}, 500)

    # ---------- 旧 JSON ↔ SQLite 同步 ----------

    def sync_status(self) -> Dict[str, Any]:
        from server.database.migrate import DataMigrator
        try:
            status = DataMigrator().get_migration_status()
        except Exception as e:
            logger.error(f"读取同步状态失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': str(e)}, 500)
        return _ok({'success': True, 'status': status})

    def sync_import(self) -> Dict[str, Any]:
        """把遗留 JSON 数据导入 SQLite（会先自动备份）。"""
        from server.database.migrate import DataMigrator, JSON_FILE
        migrator = DataMigrator()
        if not migrator.check_json_exists():
            return _ok({'success': False, 'message': f'未找到 JSON 数据文件: {JSON_FILE}'}, 404)
        try:
            with open(JSON_FILE, 'r', encoding='utf-8') as f:
                raw = json.load(f) or {}
        except Exception as e:
            return _ok({'success': False, 'message': f'读取 JSON 失败: {e}'}, 500)

        records = {k: len(v) for k, v in raw.items() if isinstance(v, list)}
        if not migrator.migrate_json_to_sqlite(create_backup=True):
            return _ok({'success': False, 'message': '迁移失败，请查看服务端日志'}, 500)
        return _ok({'success': True, 'message': '迁移成功', 'records': records})

    def sync_export(self) -> Dict[str, Any]:
        """把 SQLite 数据导出为 JSON（会先自动备份）。"""
        from server.database.migrate import DataMigrator, JSON_FILE
        migrator = DataMigrator()
        if not migrator.export_sqlite_to_json(create_backup=True):
            return _ok({'success': False, 'message': '导出失败，请查看服务端日志'}, 500)
        return _ok({'success': True, 'message': '导出成功', 'path': JSON_FILE})
