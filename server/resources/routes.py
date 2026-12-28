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
from typing import Any, Dict, List, Optional

from server.resources.http import _json_body, _ok, _qp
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
                    return self._restore_payload(payload.get('data') if isinstance(payload, dict) else None)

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

            if norm == '/api/data/restore' and method == 'POST':
                if (a := _auth(request_context)):
                    return a
                # 恢复会覆盖全库，按规范要求 admin（只有 admin 有 settings:edit）
                if (p := _admin(request_context)):
                    return p
                return self.backups.restore(request_context)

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

    def _restore_payload(self, payload):
        return self.backups.restore_payload(payload)

    # ---------- 文件管理 ----------

    def list_files(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """列出素材库文件。

        ``folder`` 为空 → 递归收集全部文件（资源中心要按类型筛选，需看到分类子目录）；
        指定目录 → 只列该目录的直接子项（含子目录，便于逐层浏览）。
        """
        folder = _qp(request_context, 'folder', '')
        norm = _safe_rel(folder)
        if norm is None:
            return _ok({'success': False, 'message': '非法路径'}, 400)

        root = get_resources_dir()
        base = os.path.join(root, *norm.split('/')) if norm else root
        files: List[Dict[str, Any]] = []

        if os.path.isdir(base):
            if norm:
                for name in sorted(os.listdir(base)):
                    fp = os.path.join(base, name)
                    try:
                        st = os.stat(fp)
                    except OSError:
                        continue
                    files.append({
                        'name': name,
                        'path': f"{norm}/{name}",
                        'size': st.st_size if os.path.isfile(fp) else 0,
                        'modifiedTime': int(st.st_mtime * 1000),
                        'type': 'file' if os.path.isfile(fp) else 'folder',
                    })
            else:
                for dirpath, dirnames, filenames in os.walk(base):
                    dirnames.sort()
                    for name in sorted(filenames):
                        fp = os.path.join(dirpath, name)
                        try:
                            st = os.stat(fp)
                        except OSError:
                            continue
                        rel = os.path.relpath(fp, root).replace('\\', '/')
                        files.append({
                            'name': name,
                            'path': rel,
                            'size': st.st_size,
                            'modifiedTime': int(st.st_mtime * 1000),
                            'type': 'file',
                        })

        return _ok({'success': True, 'files': files})

    def upload(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """文件上传，按表单字段分流到素材库 / 归档 / 资料目录。

        字段约定（来自各前端页面）：
          - ``targetPath``            素材库（或归档）相对目录，如 ``templates``、``images``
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

        dest_dir: Optional[str] = None
        entity_material = False
        material_stage = ''
        final_name = _sanitize_filename(raw_filename)

        for kind, field in (('project', 'projectName'),
                            ('player', 'playerName'),
                            ('org', 'orgName')):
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
            target = _safe_rel(fields.get('targetPath', ''))
            if target is None:
                return _ok({'success': False, 'message': '非法目标路径'}, 400)
            if target.split('/', 1)[0] in ARCHIVE_TOP_DIRS:
                dest_dir = _safe_under(get_archives_dir(), *target.split('/'))
            else:
                dest_dir = _safe_under(get_resources_dir(), *target.split('/'))
            final_name = _compose_filename(raw_filename, title=title)

        if not dest_dir:
            return _ok({'success': False, 'message': '目标路径越界'}, 400)

        try:
            if entity_material:
                final_name = store_material_file(dest_dir, final_name, file_data,
                                                 material_type, material_stage)
            else:
                os.makedirs(dest_dir, exist_ok=True)
                file_path = os.path.join(dest_dir, final_name)
                with open(file_path, 'wb') as f:
                    f.write(file_data)
        except Exception as e:
            logger.error(f"写入上传文件失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': f'保存文件失败: {e}'}, 500)

        return _ok({'success': True, 'message': 'File uploaded successfully',
                    'path': final_name})

    def get_file(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """下载 / 预览文件，返回二进制。"""
        rel = _qp(request_context, 'path', '')
        target = _resolve_material_path(rel)
        if not target or not os.path.isfile(target):
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        try:
            with open(target, 'rb') as f:
                data = f.read()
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
        target = _resolve_material_path(rel)
        if not target or not os.path.exists(target):
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        try:
            if send_to_trash(target):
                return _ok({'success': True, 'message': 'File deleted'})
            return _ok({'success': False, 'message': '删除失败'}, 500)
        except Exception as e:
            logger.error(f"删除文件失败: {e}", exc_info=True)
            return _ok({'success': False, 'message': f'删除失败: {e}'}, 500)

    def open_resource(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """用系统默认程序打开素材文件。"""
        payload = _json_body(request_context)
        rel = (payload or {}).get('path', '') if isinstance(payload, dict) else ''
        target = _resolve_material_path(rel)
        if not target or not os.path.exists(target):
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        _open_in_os(target)
        return _ok({'success': True, 'message': f'Opened: {rel}'})

    def open_folder(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """打开本地素材文件夹（path 为空即素材库根目录）。"""
        payload = _json_body(request_context)
        rel = (payload or {}).get('path', '') if isinstance(payload, dict) else ''
        norm = _safe_rel(rel)
        if norm is None:
            return _ok({'success': False, 'message': '非法路径'}, 400)
        root = get_resources_dir()
        target = os.path.join(root, *norm.split('/')) if norm else root
        if not os.path.isdir(target):
            os.makedirs(target, exist_ok=True)
        _open_in_os(target)
        return _ok({'success': True, 'message': '已打开本地文件夹', 'path': target})
