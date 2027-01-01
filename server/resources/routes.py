# -*- coding: utf-8 -*-
"""Resources API routes module（资源中心 + 数据全量读写 + 备份恢复 + 同步 + 文件上下行）。

本模块是模块化后端里「数据与文件」的中枢，`server/api/router.py` 把下列路径全部指向它：

    数据管理
      GET    /api/data/load?sections=    读取指定业务数据段，默认全部
      GET    /api/data/dashboard         概览统计和最近项目
      POST   /api/data/external-tools    只读项目和批次检索、证书交接核对
      POST   /api/data/save              按权限与加载版本保存修改的数据段
      GET    /api/data/export            管理员导出业务数据
      POST   /api/data/import            管理员导入业务数据
      POST   /api/data/restore-preview   管理员核对 JSON 业务数据恢复范围
      POST   /api/data/backup            用当前数据创建备份
      GET    /api/data/list-backups      备份列表
      POST   /api/data/restore           从备份恢复
      GET    /api/data/sync/status       旧 JSON ↔ SQLite 同步状态
      POST   /api/data/sync/import       JSON → SQLite 迁移
      POST   /api/data/sync/export       SQLite → JSON 导出

    文件管理
      GET    /api/list-files?folder=     素材库文件列表
      POST   /api/upload                 文件上传（素材库 / 归档 / 模板 / 项目·选手·机构资料）
      GET    /api/get-file?path=         文件下载（二进制）
      DELETE /api/delete-file?path=      删除文件（进回收站）
      POST   /api/open-resource          用系统默认程序打开素材
      POST   /api/open-folder            打开本地文件夹

工作流注册、快照读写、备份恢复、文件名规则和目录解析各有独立模块。
这里保留原有 HTTP 路径和历史导入名，业务处理器直接依赖各自模块。
"""

import os
import logging
import mimetypes
import platform
import subprocess
from typing import Any, Dict, Optional

from server.resources.http import FileBody, _json_body, _ok, _qp
from server.resources.catalog import catalog, library_path, list_library
from server.resources.access import authenticate, authorize
from server.resources.locations import get_archives_dir, get_resources_dir, _resolve_material_path
from server.resources.operations import OPERATIONS, dispatch_operation
from server.config import BASE_DIR
from server.database.store import data_store
from server.resources.backups import BackupService, _split_backup_name
from server.resources.file_names import (
    _compose_filename, _content_disposition, _parse_multipart, _safe_component, _safe_rel,
    _safe_under, _sanitize_filename, valid_entity_name,
)
from server.resources.snapshots import BusinessData
from server.archive.scan import InvalidPath, protected, resolve as archive_path, valid_name
from server.archive.taxonomy import ARCHIVE_TOP_DIRS, resolve_subdir_for_type
from server.utils.auth_middleware import extract_user_from_request
from server.utils.permissions import has_permission
from server.utils.trash import send_to_trash
from server.materials.metadata import store_material_file

logger = logging.getLogger(__name__)


def _admin(request_context):
    if request_context.get('user', {}).get('role') != 'admin':
        return _ok({'success': False, 'message': '此操作需要管理员权限'}, 403)
    return None


# ---------- 目录常量 ----------
DATA_DIR = os.path.join(BASE_DIR, 'data')
BACKUP_DIR = os.path.join(DATA_DIR, 'backup')

# kind -> 归档一级分类（与 materials 路由、taxonomy 保持一致）
_ENTITY_TOP_DIR = {
    'project': '01_项目资料',
    'player': '02_选手档案',
    'org': '03_合作机构',
}

# ==================== 响应与取值小工具 ====================

def _auth(ctx):
    return authenticate(ctx, extract_user_from_request)


def _perm(ctx, module, action):
    return authorize(ctx, module, action, has_permission)


# Keep former helper names available to integrations while feature modules use their owners.
RESOURCES_DIR = get_resources_dir()


def _open_in_os(path: str) -> bool:
    """用系统默认程序打开路径；无头环境失败也返回 False 而不抛异常。"""
    try:
        system = platform.system()
        if system == 'Windows':
            os.startfile(path)  # noqa: 仅 Windows 存在
        elif system == 'Darwin':
            subprocess.Popen(['open', path])
        else:
            subprocess.Popen(['xdg-open', path])
        return True
    except Exception as e:
        logger.warning(f"打开路径失败（可忽略）: {e}")
        return False


def _file_scope(request_context, fields):
    query = _qp(request_context, 'scope')
    body = fields.get('scope', '') if isinstance(fields, dict) else ''
    if query and body and query != body:
        return None
    return query or body


def _archive_upload(target, name, content, *, create_dirs=False):
    """Only old, unscoped clients may implicitly create a built-in folder."""
    if not target or not valid_name(name):
        return _ok({'success': False, 'message': '请选择有效的归档目录和文件名'}, 400)
    root = get_archives_dir()
    try:
        directory = archive_path(root, target)
        if create_dirs:
            os.makedirs(directory, exist_ok=True)
        elif not os.path.isdir(directory):
            return _ok({'success': False, 'message': '归档目录已变更，请刷新后重新选择'}, 404)
        stem, extension = os.path.splitext(name)
        index = 1
        while True:
            chosen = name if index == 1 else f'{stem}_{index}{extension}'
            relative = target.replace('\\', '/') + '/' + chosen
            path = archive_path(root, relative)
            # A missing print snapshot still owns its recorded path.
            if os.path.isdir(path) or protected(root, path):
                index += 1
                continue
            try:
                stream = open(path, 'xb')
                break
            except FileExistsError:
                index += 1
        try:
            with stream:
                stream.write(content)
        except OSError:
            os.remove(path)
            raise
    except InvalidPath:
        return _ok({'success': False, 'message': '归档目录或文件名无效'}, 400)
    except OSError:
        logger.exception('写入归档文件失败')
        return _ok({'success': False, 'message': '无法保存归档文件，请检查目录权限和可用空间'}, 500)
    return _ok({'success': True, 'message': '已归档', 'path': chosen,
                'relativePath': relative, 'renamed': chosen != name})


# ==================== 路由 ====================

class ResourcesRouter:
    """Router for data load/save/backup and resource file endpoints."""

    def handle_request(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        path = request_context.get('path', '')
        method = request_context.get('method', 'GET')
        norm = path.split('?')[0]

        try:
            # ---------- 数据管理 ----------
            if norm == '/api/data/dashboard' and method == 'GET':
                if (a := _auth(request_context)):
                    return a
                return self.dashboard_data(request_context)

            operation = OPERATIONS.get((method, norm))
            if operation:
                return dispatch_operation(operation, request_context, _auth, _perm)

            if norm == '/api/data/load' and method == 'GET':
                if (a := _auth(request_context)):
                    return a
                return self.load_data(request_context)

            if norm == '/api/data/save' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                return self.save_data(request_context)

            if norm in ('/api/data/export', '/api/data/import'):
                if (a := _auth(request_context)):
                    return a
                if (a := _admin(request_context)):
                    return a
                if norm.endswith('/export') and method == 'GET':
                    return _ok({'success': True, 'data': data_store.load_all_data()})
                if norm.endswith('/import') and method == 'POST':
                    payload = _json_body(request_context)
                    return self._restore_payload(payload.get('data') if isinstance(payload, dict) else None,
                                                 options=payload)

            if norm == '/api/data/backup' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                if (p := _admin(request_context)):
                    return p
                return self.backups.backup(request_context)

            if norm == '/api/data/list-backups' and method == 'GET':
                if (a := _auth(request_context)):
                    return a
                return self.backups.list_backups()

            if norm in ('/api/data/restore', '/api/data/restore-preview') and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                # 恢复会覆盖全库，按规范要求 admin（只有 admin 有 settings:edit）
                if (p := _admin(request_context)):
                    return p
                return self.backups.restore(request_context, preview=norm.endswith('/restore-preview'))

            if norm == '/api/data/delete-backup' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                # 与「恢复备份」同为系统管理动作，要求 admin
                if (p := _perm(request_context, 'settings', 'edit')):
                    return p
                return self.backups.delete_backup(request_context)

            if norm == '/api/data/sync/status' and method == 'GET':
                if (a := _auth(request_context)):
                    return a
                return self.backups.sync_status()

            if norm == '/api/data/sync/import' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                if (p := _admin(request_context)):
                    return p
                return self.backups.sync_import()

            if norm == '/api/data/sync/export' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                if (p := _admin(request_context)):
                    return p
                return self.backups.sync_export()

            # ---------- 文件管理 ----------
            if norm in ('/api/list-files', '/api/resources') and method == 'GET':
                if (a := _auth(request_context)):
                    return a
                if (p := _perm(request_context, 'resources', 'view')):
                    return p
                return self.list_files(request_context)

            if norm == '/api/upload' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                if (p := _perm(request_context, 'resources', 'edit')):
                    return p
                return self.upload(request_context)

            if norm == '/api/get-file' and method == 'GET':
                if (a := _auth(request_context)):
                    return a
                if (p := _perm(request_context, 'resources', 'view')):
                    return p
                return self.get_file(request_context)

            if norm == '/api/delete-file' and method == 'DELETE':
                if (a := _auth(request_context)):
                    return a
                if (p := _perm(request_context, 'resources', 'delete')):
                    return p
                return self.delete_file(request_context)

            if norm == '/api/open-resource' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                if (p := _perm(request_context, 'resources', 'view')):
                    return p
                return self.open_resource(request_context)

            if norm == '/api/open-folder' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                if (p := _perm(request_context, 'resources', 'view')):
                    return p
                return self.open_folder(request_context)

            return _ok({'success': False, 'error': 'Not Found',
                        'message': f'未处理的资源接口: {method} {norm}'}, 404)

        except Exception as e:
            logger.error(f"处理资源请求失败 {method} {norm}: {e}", exc_info=True)
            return _ok({'success': False, 'error': 'Internal Server Error',
                        'message': str(e)}, 500)

    # ---------- 数据管理 ----------

    def _data_api(self):
        return BusinessData(data_store, has_permission, _perm)

    def dashboard_data(self, request_context):
        return self._data_api().dashboard_data(request_context)

    def load_data(self, request_context):
        return self._data_api().load_data(request_context)

    def save_data(self, request_context):
        return self._data_api().save_data(request_context)

    @property
    def backups(self):
        return BackupService(data_store, BACKUP_DIR)

    def _restore_payload(self, payload, *, options=None):
        return self.backups.restore_payload(payload, options=options)

    # ---------- 文件管理 ----------

    def list_files(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        def config():
            return data_store.load_all_data(sections={'config'}).get('config') or {}

        try:
            return _ok(list_library(get_resources_dir(), request_context, config))
        except ValueError as exc:
            return _ok({'success': False, 'message': str(exc)}, 400)
        except OSError:
            return _ok({'success': False, 'message': '无法读取素材库，请检查目录权限或磁盘连接'}, 503)

    def upload(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """文件上传，按表单字段分流到素材库 / 归档 / 资料目录。

        字段约定（来自各前端页面）：
          - ``targetPath``            素材库（或归档）相对目录，如 ``templates``、``images``
          - ``scope``                 archive 指定已存在的归档目录，library 指定素材库
          - ``projectName``           项目资料 → 01_项目资料/<项目名>/<类型目录>/
          - ``playerName``            选手资料 → 02_选手档案/<姓名>/<类型目录>/
          - ``orgName``               机构资料 → 03_合作机构/<机构名>/<类型目录>/
          - ``materialType``/``title``/``stage``  配合上面的资料类型与命名
        """
        body = request_context.get('body', b'') or b''
        headers = request_context.get('headers', {}) or {}
        content_type = headers.get('Content-Type', headers.get('content-type', ''))

        if 'multipart/form-data' not in (content_type or ''):
            return _ok({'success': False, 'message': 'Content-Type 必须是 multipart/form-data'}, 400)

        fields, raw_filename, file_data = _parse_multipart(body, content_type)
        if not file_data or not raw_filename:
            return _ok({'success': False, 'message': '未收到文件'}, 400)

        title = (fields.get('title') or '').strip()
        material_type = (fields.get('materialType') or '').strip()
        scope = _file_scope(request_context, fields)
        if scope not in ('', 'archive', 'library'):
            return _ok({'success': False, 'message': '无效的文件来源'}, 400)
        if scope == 'archive':
            if any(fields.get(key) for key in ('projectName', 'playerName', 'playerId', 'orgName')):
                return _ok({'success': False, 'message': '请分别使用归档和业务资料上传'}, 400)
            return _archive_upload(fields.get('targetPath'), _compose_filename(raw_filename, title), file_data)

        dest_dir: Optional[str] = None
        library_root = None
        entity_material = False
        material_stage = ''
        final_name = _sanitize_filename(raw_filename)

        for kind, field in (('project', 'projectName'),
                            ('player', 'playerName'),
                            ('org', 'orgName')):
            if scope == 'library':
                break
            entity = fields.get(field)
            if not entity:
                continue
            if not valid_entity_name(entity):
                return _ok({'success': False, 'message': '名称无法原样用作归档目录，请检查斜杠和特殊字符'}, 400)
            top = _ENTITY_TOP_DIR[kind]
            sub = resolve_subdir_for_type(top, material_type)
            if kind == 'player' and fields.get('playerId'):
                from server.materials.intake import player_directory
                if (denied := _perm(request_context, 'players', 'edit')):
                    return denied
                pid = fields['playerId']
                base = player_directory(get_archives_dir(), pid)
                row = data_store.db.fetchone('SELECT name FROM players WHERE id=?', (pid,))
                if not base or not row or row['name'] != entity:
                    return _ok({'success': False, 'message': '选手信息已变化，请重新打开详情'}, 409)
                dest_dir = _safe_under(base, sub)
            else:
                dest_dir = _safe_under(get_archives_dir(), top, entity, sub)
            entity_material = True
            material_stage = (fields.get('stage') or '').strip() if kind == 'player' else ''
            final_name = _compose_filename(
                raw_filename, title=title, subject=entity,
                stage=material_stage)
            break

        if dest_dir is None:
            # 素材库 / 归档 / 模板：按 targetPath 落位
            target = fields.get('targetPath', '')
            if not scope:
                target = _safe_rel(target)
            if target is None:
                return _ok({'success': False, 'message': '非法目标路径'}, 400)
            final_name = _compose_filename(raw_filename, title=title)
            if not scope and target.split('/', 1)[0] in ARCHIVE_TOP_DIRS:
                return _archive_upload(target, final_name, file_data, create_dirs=True)
            library_root = get_resources_dir()
            dest_dir = library_path(library_root, target) if target else library_root

        if not dest_dir:
            return _ok({'success': False, 'message': '目标路径越界'}, 400)

        try:
            if entity_material:
                final_name = store_material_file(dest_dir, final_name, file_data,
                                                 material_type, material_stage)
            else:
                os.makedirs(dest_dir, exist_ok=True)
                file_path = os.path.join(dest_dir, final_name)
                if library_root and not library_path(library_root, os.path.relpath(file_path, library_root)):
                    return _ok({'success': False, 'message': '无法写入此素材路径'}, 400)
                with open(file_path, 'wb') as f:
                    f.write(file_data)
                if library_root:
                    catalog.invalidate()
        except Exception as e:
            logger.error(f"写入上传文件失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': f'保存文件失败: {e}'}, 500)

        return _ok({'success': True, 'message': 'File uploaded successfully',
                    'path': final_name})

    def get_file(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """下载 / 预览文件，返回二进制。"""
        rel = _qp(request_context, 'path', '')
        target = _resolve_material_path(rel, scope=_qp(request_context, 'scope'))
        if not target or not os.path.isfile(target):
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        try:
            data = FileBody(target)
        except Exception as e:
            return _ok({'success': False, 'message': f'读取文件失败: {e}'}, 500)

        ctype = mimetypes.guess_type(target)[0] or 'application/octet-stream'
        return {
            'status': 200,
            'body': data,
            'headers': {
                'Content-Type': ctype,
                'Content-Disposition': _content_disposition('inline', os.path.basename(target)),
                'Cache-Control': 'no-store',
            },
        }

    def delete_file(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """删除文件（进回收站，可恢复）。"""
        rel = _qp(request_context, 'path', '')
        scope = _qp(request_context, 'scope')
        root = get_archives_dir() if scope != 'library' else None
        target = _resolve_material_path(rel, scope=scope, archive_root=root)
        if not rel or not target or not os.path.isfile(target):
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        try:
            archived = root and os.path.normcase(target).startswith(os.path.normcase(os.path.join(root, '')))
            if archived and protected(root, target):
                return _ok({'success': False, 'message': '打印件请在打印记录中管理'}, 403)
            rid = send_to_trash(target)
            if rid:
                if not archived:
                    catalog.invalidate()
                return _ok({'success': True, 'message': '文件已移入回收站', 'trash_id': rid})
            return _ok({'success': False, 'message': '删除失败'}, 500)
        except Exception as e:
            logger.error(f"删除文件失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': f'删除失败: {e}'}, 500)

    def open_resource(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """用系统默认程序打开素材文件。"""
        payload = _json_body(request_context)
        rel = (payload or {}).get('path', '') if isinstance(payload, dict) else ''
        scope = _file_scope(request_context, payload)
        target = _resolve_material_path(rel, scope=scope)
        if not target or not os.path.exists(target):
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        if not _open_in_os(target):
            return _ok({'success': False, 'message': '无法打开文件，请检查默认应用'}, 500)
        return _ok({'success': True, 'message': f'Opened: {rel}'})

    def open_folder(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """按来源打开本地目录。归档目录失效时不得重新创建或改用素材库。"""
        payload = _json_body(request_context)
        rel = (payload or {}).get('path', '') if isinstance(payload, dict) else ''
        scope = _file_scope(request_context, payload)
        if scope == 'archive':
            try:
                target = archive_path(get_archives_dir(), rel)
            except (InvalidPath, OSError):
                return _ok({'success': False, 'message': '归档目录无效'}, 400)
            if not os.path.isdir(target):
                return _ok({'success': False, 'message': '找不到归档目录，请刷新后重试'}, 404)
        elif scope in ('', 'library') and isinstance(rel, str):
            root = get_resources_dir()
            norm = rel if scope == 'library' else _safe_rel(rel)
            target = root if norm == '' else library_path(root, norm)
            if not target:
                return _ok({'success': False, 'message': '非法路径'}, 400)
            if not os.path.isdir(target):
                os.makedirs(target, exist_ok=True)
        else:
            return _ok({'success': False, 'message': '目录来源或路径无效'}, 400)
        if not _open_in_os(target):
            return _ok({'success': False, 'message': '无法打开本地文件夹'}, 500)
        return _ok({'success': True, 'message': '已打开本地文件夹', 'path': target})
