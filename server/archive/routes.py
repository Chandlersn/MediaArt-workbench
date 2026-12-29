"""
Archive file system API routes module.
Handles file browsing, upload, download, and management in MediaArt_Archives folder.
"""

import os
import json
import logging
from typing import Dict, Any

from server.archive.icon_extractor import get_file_icon, get_folder_icon
from server.archive.owners import can_view_players, label_owners
from server.archive.scan import ArchiveScan, InvalidPath, protected, resolve, valid_name
from server.archive.taxonomy import ARCHIVE_TOP_DIRS, as_dict
from server.materials.metadata import move_metadata
from server.resources.locations import get_archives_dir
from server.utils.auth_middleware import require_permission
from server.utils.trash import send_to_trash

logger = logging.getLogger(__name__)

# 原生图标依赖 Windows Shell 与可选 Pillow；缺失时仍提供可直接用于 <img> 的图标。
_FALLBACK_ICON_PATHS = {
    'folder': (
        '<path fill="#e7a827" d="M4 12a4 4 0 0 1 4-4h11l5 5h16a4 4 0 0 1 4 4v19'
        'a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/>'
        '<path fill="#ffd166" d="M4 20a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v16'
        'a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/>'
    ),
    'file': (
        '<path fill="#f1f5f9" stroke="#64748b" stroke-width="2" stroke-linejoin="round" '
        'd="M11 4h17l10 10v30H11z"/>'
        '<path fill="#cbd5e1" stroke="#64748b" stroke-width="2" stroke-linejoin="round" '
        'd="M28 4v10h10"/>'
        '<path stroke="#94a3b8" stroke-width="2" stroke-linecap="round" '
        'd="M18 23h13M18 29h13M18 35h9"/>'
    ),
}


def __getattr__(name):
    if name == 'ARCHIVE_DIR':  # 为旧调用方保留读取入口，配置切换后不再使用启动时的旧路径。
        return get_archives_dir()
    raise AttributeError(name)


def _json(body, status=200):
    return {'status': status, 'body': body,
            'headers': {'Content-Type': 'application/json', 'Cache-Control': 'no-store'}}


def _scan(ctx):
    # HTTP 层已经 parse_qs，不能对合法文件名中的 %xx 再做一次解码。
    return ArchiveScan(get_archives_dir(), ctx.get('query_params', {}).get('folder', [''])[0])


def ensure_archive_dir():
    """仅启动时补齐缺少的默认分类，不改名、不移动既有文件。"""
    root = resolve(get_archives_dir(), '')
    os.makedirs(root, exist_ok=True)
    for folder in ARCHIVE_TOP_DIRS:
        folder_path = os.path.join(root, folder)
        if not os.path.lexists(folder_path):
            os.makedirs(folder_path, exist_ok=True)


class ArchiveRouter:
    """Router for archive file system operations."""

    def __init__(self):
        try:
            ensure_archive_dir()
        except (OSError, InvalidPath) as exc:
            logger.warning("归档目录暂不可用: %s", exc)

    def handle_request(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """Handle archive-related requests."""
        path = request_context.get('path', '')
        method = request_context.get('method', 'GET')

        try:
            if method == 'GET' and path == '/api/count-files':
                return self.count_files(request_context)
            elif method == 'GET' and path == '/api/file-icon':
                return self.file_icon(request_context)
            elif method == 'GET' and path == '/api/list-archives':
                return self.list_archives(request_context)
            elif method == 'GET' and path == '/api/archive-summary':
                return self.archive_summary(request_context)
            elif method == 'POST' and path == '/api/open-archive':
                return self.open_archive(request_context)
            elif method == 'DELETE' and path == '/api/delete-file':
                return self.delete_file(request_context)
            elif method == 'DELETE' and path == '/api/delete-folder':
                return self.delete_folder(request_context)
            elif method == 'POST' and path == '/api/create-folder':
                return self.create_folder(request_context)
            elif method == 'POST' and path == '/api/upload':
                return self.upload_file(request_context)
            elif method == 'PUT' and path == '/api/rename-folder':
                return self.rename_folder(request_context)
            elif method == 'PUT' and path == '/api/rename-file':
                return self.rename_file(request_context)
            elif method == 'GET' and path == '/api/archive-taxonomy':
                return self.archive_taxonomy(request_context)
            elif method == 'GET' and path == '/api/search-archives':
                return self.search_archives(request_context)
            else:
                return {
                    'status': 405,
                    'body': {'success': False, 'error': 'Method Not Allowed'},
                    'headers': {'Content-Type': 'application/json'}
                }
        except InvalidPath as e:
            return _json({'success': False, 'message': str(e)}, 400)
        except json.JSONDecodeError:
            return _json({'success': False, 'message': '请求内容无效'}, 400)
        except PermissionError:
            return _json({'success': False, 'message': '无权读取归档目录'}, 403)
        except Exception as e:
            logger.error(f"Error handling archive request: {e}")
            return {
                'status': 500,
                'body': {'success': False, 'error': 'Internal Server Error', 'message': str(e)},
                'headers': {'Content-Type': 'application/json'}
            }

    def archive_taxonomy(self, request_context=None) -> Dict[str, Any]:
        """归档分类的单一权威定义（供前端取分类描述与二级目录）。

        定义来源：server/archive/taxonomy.py。只读、无需鉴权。
        """
        return {
            'status': 200,
            'body': as_dict(),
            'headers': {'Content-Type': 'application/json'}
        }

    @require_permission('resources', 'view')
    def search_archives(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        query = request_context.get('query_params', {}).get('q', [''])[0]
        result = _scan(request_context).search(query, by_player=can_view_players(request_context))
        label_owners(request_context, result['results'])
        return _json(result)

    @require_permission('resources', 'view')
    def archive_summary(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        scan = _scan(request_context)
        summary = scan.summary()
        label_owners(request_context, summary['recent'], folder=scan.prefix, summary=summary)
        return _json(summary)

    @require_permission('resources', 'edit')
    def rename_file(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        data = json.loads(request_context.get('body') or '{}')
        return self._rename(data.get('path', ''), data.get('newName', ''), directory=False)

    @require_permission('resources', 'edit')
    def rename_folder(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        data = json.loads(request_context.get('body') or '{}')
        return self._rename(data.get('oldPath', ''), data.get('newPath', ''), directory=True)

    @staticmethod
    def _rename(relative, name, *, directory):
        if not valid_name(name):
            raise InvalidPath('文件或文件夹名称无效')
        root = get_archives_dir()
        source = resolve(root, relative)
        if protected(root, source):
            return _json({'success': False, 'message': '系统分类、选手关联目录和打印留痕不能重命名'}, 403)
        exists = os.path.isdir if directory else os.path.isfile
        if not exists(source):
            return _json({'success': False, 'message': '文件或文件夹不存在'}, 404)
        target = os.path.join(os.path.dirname(source), name)
        if os.path.lexists(target):
            return _json({'success': False, 'message': '文件或文件夹已存在'}, 409)
        if protected(root, target):
            return _json({'success': False, 'message': '目标路径由系统保留'}, 403)
        os.rename(source, target)
        try:
            move_metadata(source, target)
        except Exception:
            os.rename(target, source)
            raise
        message = 'Folder renamed' if directory else 'File renamed'
        return _json({'success': True, 'message': message, 'newName': name})

    def _get_full_path(self, rel_path: str) -> str:
        return resolve(get_archives_dir(), rel_path)

    @require_permission('resources', 'view')
    def count_files(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        recursive = request_context.get('query_params', {}).get('recursive', [''])[0].lower() == 'true'
        return _json(_scan(request_context).count(recursive))

    def file_icon(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        query_params = request_context.get('query_params', {})
        ext = query_params.get('ext', [''])[0]
        icon_type = query_params.get('type', ['file'])[0]
        size = 48

        try:
            size_str = query_params.get('size', ['48'])[0]
            size = int(size_str)
            if size < 16:
                size = 16
            elif size > 256:
                size = 256
        except (ValueError, IndexError):
            size = 48

        png_data = None
        try:
            if icon_type == 'folder':
                png_data = get_folder_icon(size)
            else:
                png_data = get_file_icon(ext, size)
        except Exception as e:
            logger.warning(f"Native icon unavailable, using built-in icon: {e}")

        if png_data:
            return {
                'status': 200,
                'body': png_data,
                'headers': {
                    'Content-Type': 'image/png',
                    'Cache-Control': 'public, max-age=86400',
                }
            }

        paths = _FALLBACK_ICON_PATHS['folder' if icon_type == 'folder' else 'file']
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" '
               f'viewBox="0 0 48 48">{paths}</svg>')
        return {
            'status': 200,
            'body': svg.encode('utf-8'),
            'headers': {
                'Content-Type': 'image/svg+xml; charset=utf-8',
                'Cache-Control': 'public, max-age=300',
                'X-Content-Type-Options': 'nosniff',
            }
        }

    @require_permission('resources', 'view')
    def list_archives(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        items = _scan(request_context).listing()
        label_owners(request_context, items)
        return _json(items)

    @require_permission('resources', 'view')
    def open_archive(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """Open a file with default application."""
        body = request_context.get('body', b'')
        data = json.loads(body) if body else {}
        path = data.get('path', '')
        full_path = self._get_full_path(path)

        try:
            if not os.path.exists(full_path):
                return {
                    'status': 404,
                    'body': {'success': False, 'message': 'File not found'},
                    'headers': {'Content-Type': 'application/json'}
                }

            # Use os.startfile on Windows, xdg-open on Linux
            import platform
            if platform.system() == 'Windows':
                os.startfile(full_path)
            else:
                import subprocess
                subprocess.call(['xdg-open', full_path])

            return {
                'status': 200,
                'body': {'success': True, 'message': 'File opened'},
                'headers': {'Content-Type': 'application/json'}
            }
        except Exception as e:
            return {
                'status': 500,
                'body': {'success': False, 'message': str(e)},
                'headers': {'Content-Type': 'application/json'}
            }

    @require_permission('resources', 'delete')
    def delete_file(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        return self._delete(request_context, directory=False)

    @require_permission('resources', 'delete')
    def delete_folder(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        return self._delete(request_context, directory=True)

    @staticmethod
    def _delete(request_context, *, directory):
        root = get_archives_dir()
        relative = request_context.get('query_params', {}).get('path', [''])[0]
        path = resolve(root, relative)
        if protected(root, path):
            return _json({'success': False, 'message': '系统分类、选手关联目录和打印留痕不能从归档页删除'}, 403)
        exists = os.path.isdir if directory else os.path.isfile
        if not exists(path):
            return _json({'success': False, 'message': '文件或文件夹不存在'}, 404)
        rid = send_to_trash(path)
        if not rid:
            raise OSError('未能移入回收站')
        return _json({'success': True, 'message': '已移入回收站', 'trash_id': rid})

    @require_permission('resources', 'edit')
    def create_folder(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """Create a new folder."""
        body = request_context.get('body', b'')
        data = json.loads(body) if body else {}
        path = data.get('path', '')
        full_path = self._get_full_path(path)

        try:
            if os.path.exists(full_path):
                return {
                    'status': 409,
                    'body': {'success': False, 'message': 'Folder already exists'},
                    'headers': {'Content-Type': 'application/json'}
                }

            os.makedirs(full_path, exist_ok=True)

            return {
                'status': 201,
                'body': {'success': True, 'message': 'Folder created'},
                'headers': {'Content-Type': 'application/json'}
            }
        except Exception as e:
            return {
                'status': 500,
                'body': {'success': False, 'message': str(e)},
                'headers': {'Content-Type': 'application/json'}
            }

    @require_permission('resources', 'edit')
    def upload_file(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """Upload a file to archive directory."""
        body = request_context.get('body', b'')
        headers = request_context.get('headers', {})
        content_type = headers.get('Content-Type', headers.get('content-type', ''))

        if 'multipart/form-data' not in content_type:
            return {
                'status': 400,
                'body': {'success': False, 'message': 'Content-Type must be multipart/form-data'},
                'headers': {'Content-Type': 'application/json'}
            }

        try:
            boundary = None
            for part in content_type.split(';'):
                part = part.strip()
                if part.startswith('boundary='):
                    boundary = part[len('boundary='):]
                    break

            if not boundary:
                return {
                    'status': 400,
                    'body': {'success': False, 'message': 'Missing boundary in multipart data'},
                    'headers': {'Content-Type': 'application/json'}
                }

            boundary_bytes = boundary.encode('utf-8')
            parts = body.split(b'--' + boundary_bytes)

            target_path = ''
            file_data = None
            file_name = ''

            for part in parts:
                if not part or part.strip() == b'--' or part.strip() == b'':
                    continue

                if b'\r\n\r\n' not in part:
                    continue

                header_section, file_content = part.split(b'\r\n\r\n', 1)
                if file_content.endswith(b'\r\n'):
                    file_content = file_content[:-2]

                header_str = header_section.decode('utf-8', errors='replace')

                if 'name="targetPath"' in header_str:
                    target_path = file_content.decode('utf-8', errors='replace')
                elif 'name="file"' in header_str or 'filename=' in header_str:
                    for line in header_str.split('\r\n'):
                        if 'filename=' in line:
                            idx = line.index('filename=')
                            rest = line[idx + len('filename='):]
                            file_name = rest.strip('"').strip("'")
                            if file_name.startswith('"') or file_name.startswith("'"):
                                file_name = file_name[1:-1]
                            break
                    file_data = file_content

            if not file_data or not file_name:
                return {
                    'status': 400,
                    'body': {'success': False, 'message': 'No file provided'},
                    'headers': {'Content-Type': 'application/json'}
                }

            full_dir = self._get_full_path(target_path)
            if not os.path.exists(full_dir):
                os.makedirs(full_dir, exist_ok=True)

            file_path = os.path.join(full_dir, file_name)
            with open(file_path, 'wb') as f:
                f.write(file_data)

            return {
                'status': 200,
                'body': {'success': True, 'message': 'File uploaded', 'path': file_name},
                'headers': {'Content-Type': 'application/json'}
            }
        except Exception as e:
            return {
                'status': 500,
                'body': {'success': False, 'message': str(e)},
                'headers': {'Content-Type': 'application/json'}
            }
