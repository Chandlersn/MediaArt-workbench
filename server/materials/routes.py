"""
Materials API routes module（项目 / 机构 / 选手 资料）。

补齐模块化后端缺失的「资料扫描 / 下载 / 删除」接口，前端 ProjectDetailView /
OrganizationDetailView / PlayerDetailView / PlayersView 依赖：

    GET    /api/scan-project-files?name=          项目资料清单
    GET    /api/scan-org-files?name=              机构资料清单
    GET    /api/scan-player-files?name=           选手资料清单
    POST   /api/scan-player-files {names:[...]}   按姓名顺序批量扫描（最多 500 个）
    GET    /api/download-project-material?projectName&fileName&materialType
    GET    /api/download-player-material?playerName&fileName&materialType
    GET    /api/get-org-material?orgName&fileName&materialType
    DELETE /api/delete-project-material  {projectName,fileName}
    DELETE /api/delete-org-material      {orgName,fileName,materialType}
    DELETE /api/delete-player-material   {playerName,fileName}
    POST   /api/import-players           {players:[...]}

目录约定（位于归档目录 MediaArt_Archives/ 下，与归档管理共用同一套分类）：

    项目： 01_项目资料/<项目名>/<序号_类型>/<文件>
    机构： 03_合作机构/<机构名>/<序号_类型>/<文件>
    选手： 02_选手档案/.by-id/<编码标识>/<序号_类型>/<文件>，兼容原姓名目录

分类与目录口径来自 server/archive/taxonomy.py 的单一权威定义。
⚠️ 本模块此前误用 resources/ 根目录（数据实际在归档），导致详情页「资料区」恒为空，
   现已修正为读取归档目录。

下载类接口返回文件，可能带中文文件名，必须用 _content_disposition 构造响应头
（send_header 以 latin-1 发送，中文名会抛 UnicodeEncodeError 并打成 500）。
"""

import os
import json
import uuid
import hashlib
import logging
import mimetypes
from typing import Dict, Any, List, Optional

from server.database.store import data_store
from server.database.db import SnapshotConflictError
from server.database.extra_fields import import_columns, load_defaults
from server.database.player_roster import import_roster
from server.database.stages import import_stage_defaults, valid_stage
from server.resources.file_names import _content_disposition, valid_entity_name
from server.resources.locations import get_archives_dir
from server.archive.taxonomy import strip_seq, MATERIAL_TYPE_TO_SUBDIR
from server.utils.auth_middleware import extract_user_from_request
from server.materials.intake import player_directory
from server.utils.trash import send_to_trash
from server.utils.permissions import has_permission
from server.utils.validators import project_budget

logger = logging.getLogger(__name__)

JSON_HEADERS = {'Content-Type': 'application/json'}

# kind -> 归档一级分类
_SUB = {'project': '01_项目资料', 'org': '03_合作机构', 'player': '02_选手档案'}


def _ok(body: Any, status: int = 200) -> Dict[str, Any]:
    return {'status': status, 'body': body, 'headers': dict(JSON_HEADERS)}


def _import_columns(section, payload):
    """Check the same definitions we will apply, inside the batch write transaction."""
    defaults = load_defaults(data_store.db, section)
    if 'fieldRevision' in payload:
        current = data_store._snapshot_revisions({section: defaults})[section]
        if payload['fieldRevision'] != current:
            raise SnapshotConflictError([section])
    return import_columns(section, defaults)


def _registration_fields(row, project_id, stage):
    """Only the two certificate fields may come from a registration sheet."""
    if not isinstance(project_id, str) or not isinstance(stage, str):
        raise ValueError('项目编号和赛段应为文本')
    custom = row.get('customFields') or {}
    if not isinstance(custom, dict):
        raise ValueError('报名补充资料格式有误')
    fields = {}
    for key, label, alias in (('workName', '作品名称', '作品名'), ('instructor', '指导老师', '指导教师')):
        value = custom.get(key, row.get(key, row.get(label, row.get(alias))))
        if value is None:
            continue
        value = value.strip() if isinstance(value, str) else None
        if value is None or len(value) > 200:
            raise ValueError(f'{label}应为不超过 200 字的文本')
        if value:
            fields[key] = value
    if fields:
        # A player can move to another round later. Keep the original scope server-owned.
        fields['registrationScope'] = {'projectId': project_id, 'stage': stage}
    return fields


def _qp(request_context: Dict[str, Any], key: str, default: str = '') -> str:
    qp = request_context.get('query_params', {}) or {}
    val = qp.get(key, default)
    if isinstance(val, list):
        return val[0] if val else default
    return val if val is not None else default


def _safe_component(value: str) -> str:
    """清洗单层路径名，杜绝穿越。"""
    value = (value or '').replace('\\', '/').strip().strip('/')
    value = value.split('/')[-1]
    return value.replace('..', '').strip()


def _safe_under(base: str, *parts: str) -> Optional[str]:
    base = os.path.abspath(base)
    comps = [_safe_component(p) for p in parts]
    target = os.path.abspath(os.path.join(base, *comps))
    if target != base and not target.startswith(base + os.sep):
        return None
    return target


def _iso(ts: float) -> str:
    from datetime import datetime
    return datetime.fromtimestamp(ts).isoformat()


def _entries(directory):
    with os.scandir(directory) as entries:
        return sorted(entries, key=lambda entry: entry.name)


def _scan_root(cache):
    # 批量扫描和项目核对都共用请求内的 cache。仅首个实体读取配置，不修改共享路由对象。
    if 'archive_root' not in cache:
        cache['archive_root'] = get_archives_dir()
    return cache['archive_root']


class MaterialsRouter:
    """Router for material scan/download/delete and player import endpoints."""

    @staticmethod
    def _entity_dir(root: str, kind: str, name: str) -> Optional[str]:
        """解析 <归档分类>/<实体名> 目录，越界或非法返回 None。"""
        if not valid_entity_name(name):
            return None
        return _safe_under(root, _SUB[kind], name)

    def _auth(self, request_context: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        user = extract_user_from_request(request_context)
        if not user:
            return _ok({'success': False, 'message': '认证失败，Token 无效或缺失',
                        'error': 'UNAUTHORIZED'}, 401)
        request_context['user'] = user
        return None

    # ---------- 分发 ----------
    def handle_request(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        path = request_context.get('path', '')
        method = request_context.get('method', 'GET')
        norm = path.split('?')[0]

        try:
            # 扫描（需登录）
            if norm == '/api/scan-project-files' and method == 'GET':
                if (a := self._auth(request_context)):
                    return a
                return self.scan('project', request_context)
            if norm == '/api/scan-org-files' and method == 'GET':
                if (a := self._auth(request_context)):
                    return a
                return self.scan('org', request_context)
            if norm == '/api/scan-player-files' and method in ('GET', 'POST'):
                if (a := self._auth(request_context)):
                    return a
                if not has_permission(request_context['user'].get('role', 'viewer'), 'players', 'view'):
                    return _ok({'success': False, 'message': '无权查看选手资料'}, 403)
                if method == 'POST':
                    return self.scan_players(request_context)
                return self.scan('player', request_context)

            # 下载 / 预览（需登录；前端统一用 getBlob 带 Authorization 头请求）
            if norm == '/api/download-project-material' and method == 'GET':
                if (a := self._auth(request_context)):
                    return a
                return self.download('project', request_context)
            if norm == '/api/download-player-material' and method == 'GET':
                if (a := self._auth(request_context)):
                    return a
                if not has_permission(request_context['user'].get('role', 'viewer'), 'players', 'view'):
                    return _ok({'success': False, 'message': '无权查看选手资料'}, 403)
                return self.download('player', request_context)
            if norm == '/api/get-org-material' and method == 'GET':
                if (a := self._auth(request_context)):
                    return a
                return self.download('org', request_context)

            # 删除（需登录）
            if norm == '/api/delete-project-material' and method == 'DELETE':
                if (a := self._auth(request_context)):
                    return a
                return self.delete('project', request_context)
            if norm == '/api/delete-org-material' and method == 'DELETE':
                if (a := self._auth(request_context)):
                    return a
                return self.delete('org', request_context)
            if norm == '/api/delete-player-material' and method == 'DELETE':
                if (a := self._auth(request_context)):
                    return a
                role = request_context['user'].get('role', 'viewer')
                if not has_permission(role, 'players', 'edit') or not has_permission(role, 'resources', 'delete'):
                    return _ok({'success': False, 'message': '无权删除选手资料'}, 403)
                return self.delete('player', request_context)

            # 每批一次提交。Model.create 的嵌套事务保留逐行回滚和错误报告。
            imports = {
                '/api/import-players': self.import_players,
                '/api/import-organizations': self.import_organizations,
                '/api/import-projects': self.import_projects,
            }
            if norm in imports and method == 'POST':
                if (a := self._auth(request_context)):
                    return a
                module = norm.split('import-', 1)[1]
                if not has_permission(request_context['user'].get('role', 'viewer'), module, 'edit'):
                    return _ok({'success': False, 'message': '无权导入该模块'}, 403)
                try:
                    return self._run_import(request_context, imports[norm])
                except SnapshotConflictError:
                    return _ok({'success': False, 'code': 'field_revision_conflict',
                                'message': '常用字段已更新，请重新预览并核对后再导入'}, 409)

            return _ok({'success': False, 'error': 'Method Not Allowed'}, 405)
        except Exception as e:
            logger.error(f"处理资料请求失败: {e}", exc_info=True)
            return _ok({'success': False, 'error': 'Internal Server Error', 'message': str(e)}, 500)

    # ---------- 扫描 ----------
    def scan(self, kind: str, request_context: Dict[str, Any]) -> Dict[str, Any]:
        name = _qp(request_context, 'name', '')
        cache = {}
        result = self._scan_entity(kind, name, cache)
        pid = _qp(request_context, 'playerId')
        if kind == 'player' and pid:
            result = self._with_owned(result, name, [pid], cache)
        return _ok(result)

    def scan_players(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """单次请求共享一份元数据，保留重名项及各自的成功/失败状态。"""
        try:
            payload = json.loads(request_context.get('body') or b'{}')
        except (ValueError, TypeError):
            payload = None
        names = payload.get('names') if isinstance(payload, dict) else None
        if not isinstance(names, list) or not 1 <= len(names) <= 500:
            return _ok({'success': False, 'message': '请提供 1 至 500 个选手姓名'}, 400)
        owners = payload.get('owners', [[] for _ in names])
        if (not isinstance(owners, list) or len(owners) != len(names)
                or any(not isinstance(group, list) for group in owners)
                or sum(map(len, owners)) > 10000):
            return _ok({'success': False, 'message': '选手索引无效'}, 400)
        cache, by_name, results = {}, {}, []
        for name, group in zip(names, owners):
            if not isinstance(name, str):
                results.append({'success': False, 'message': '无效的选手姓名'})
                continue
            try:
                if name not in by_name:
                    by_name[name] = self._scan_entity('player', name, cache)
                results.append(self._with_owned(by_name[name], name, group, cache))
            except (OSError, ValueError):
                logger.warning('读取选手资料失败', exc_info=True)
                results.append({'success': False, 'message': '无法读取选手资料'})
        return _ok({'success': True, 'results': results})

    def _scan_entity(self, kind, name, cache):
        return self._scan_directory(kind, name, cache, self._entity_dir(_scan_root(cache), kind, name))

    def _with_owned(self, result, name, owners, cache):
        if not owners or not result.get('success'):
            return result
        files = list(result['materials'])
        root = _scan_root(cache)
        for pid in owners:
            owned = self._scan_directory('player', name, cache, player_directory(root, pid))
            if not owned.get('success'):
                return owned
            files.extend({**item, 'playerId': pid} for item in owned['materials'])
        return {'success': True, 'materials': files}

    def _scan_directory(self, kind, name, cache, base):
        from server.materials.metadata import load_metadata, get_metadata
        if not base:
            return {'success': False, 'message': '无效的资料目录名'}
        try:
            folders = _entries(base)
        except (FileNotFoundError, NotADirectoryError):
            return {'success': True, 'materials': []}
        # 仅在发现资料目录时读取，不跨请求缓存，外部替换的文件下次扫描立即可见。
        if 'metadata' not in cache:
            cache['metadata'] = load_metadata()
        materials = []
        for folder in folders:
            if not folder.is_dir():
                continue
            mtype = strip_seq(folder.name)
            for entry in _entries(folder.path):
                if not entry.is_file():
                    continue
                try:
                    stat = entry.stat()
                except FileNotFoundError:
                    continue
                exact = get_metadata(entry.path, cache['metadata'], file_stat=stat,
                                     archive_root=cache['archive_root']) or {}
                # 历史文件的赛段仅存在于 {主体}_{赛段}__{标题}_{日期}.ext 中。
                stage = ''
                if kind == 'player' and '__' in entry.name:
                    head = entry.name.rsplit('.', 1)[0].split('__', 1)[0]
                    if head.startswith(name + '_'):
                        stage = head[len(name) + 1:]
                materials.append({
                    'type': exact.get('type') or mtype,
                    'file_name': entry.name, 'name': entry.name,
                    'upload_date': _iso(stat.st_mtime),
                    'stage': exact.get('stage', stage),
                })
        return {'success': True, 'materials': materials}

    # ---------- 定位文件 ----------
    def locate(self, kind: str, entity_name: str, file_name: str,
               material_type: str = '', player_id: str = '') -> Optional[str]:
        """在归档中定位某实体的资料文件。

        供下载/删除与 system 路由的文本预览共用，避免各自实现一套定位逻辑
        （此前文本预览用硬编码的 resources/ 目录找，永远找不到归档文件）。
        """
        archive_root = get_archives_dir()
        root = (player_directory(archive_root, player_id) if kind == 'player' and player_id
                else self._entity_dir(archive_root, kind, entity_name))
        # HTTP 层已解码查询参数。资料原名中的 %xx 也是文件名的一部分。
        fn = _safe_component(file_name)
        mt = (material_type or '').strip()
        if not root or not os.path.isdir(root) or not fn:
            return None
        # 精确类型优先；无元信息的旧文件才用目录名称/别名匹配。
        # 传了类型却只找到其他类型时不能回退，否则会下载/删除同名的另一份资料。
        subs = [d for d in sorted(os.listdir(root)) if os.path.isdir(os.path.join(root, d))]
        candidates = [(sub, os.path.join(root, sub, fn)) for sub in subs]
        candidates.append(('', os.path.join(root, fn)))
        candidates = [(sub, path) for sub, path in candidates if os.path.isfile(path)]
        if not mt:
            return candidates[0][1] if candidates else None
        from server.materials.metadata import load_metadata, get_metadata
        metadata = load_metadata()
        exact_matches, legacy_matches = [], []
        alias_dir = MATERIAL_TYPE_TO_SUBDIR.get(_SUB[kind], {}).get(mt)
        for sub, path in candidates:
            exact = get_metadata(path, metadata, archive_root=archive_root)
            if exact and exact.get('type'):
                if exact['type'] == mt:
                    exact_matches.append(path)
            elif sub == mt or strip_seq(sub) == mt or (alias_dir and sub == alias_dir):
                legacy_matches.append(path)
        matches = exact_matches or legacy_matches
        return matches[0] if len(matches) == 1 else None

    def _locate(self, kind: str, request_context: Dict[str, Any]) -> Optional[str]:
        if kind == 'project':
            name = _qp(request_context, 'projectName', '')
        elif kind == 'org':
            name = _qp(request_context, 'orgName', '')
        else:
            name = _qp(request_context, 'playerName', '')
        return self.locate(kind, name,
                           _qp(request_context, 'fileName', ''),
                           _qp(request_context, 'materialType', ''), _qp(request_context, 'playerId'))

    def download(self, kind: str, request_context: Dict[str, Any]) -> Dict[str, Any]:
        target = self._locate(kind, request_context)
        if not target:
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        try:
            with open(target, 'rb') as f:
                data = f.read()
            ctype = mimetypes.guess_type(target)[0] or 'application/octet-stream'
            disp = 'inline' if _qp(request_context, 'preview', '') == 'true' else 'attachment'
            return {
                'status': 200,
                'body': data,
                'headers': {
                    'Content-Type': ctype,
                    'Content-Disposition': _content_disposition(disp, os.path.basename(target)),
                }
            }
        except Exception as e:
            return _ok({'success': False, 'message': str(e)}, 500)

    def delete(self, kind: str, request_context: Dict[str, Any]) -> Dict[str, Any]:
        body = request_context.get('body', b'')
        data = json.loads(body) if body else {}
        merged = dict(request_context)
        qp = dict(request_context.get('query_params', {}) or {})
        if kind == 'project':
            qp['projectName'] = [data.get('projectName', '')]
        elif kind == 'org':
            qp['orgName'] = [data.get('orgName', '')]
        else:
            qp['playerName'] = [data.get('playerName', '')]
            qp['playerId'] = [data.get('playerId', '')]
        qp['fileName'] = [data.get('fileName', '')]
        if data.get('materialType'):
            qp['materialType'] = [data.get('materialType')]
        merged['query_params'] = qp
        target = self._locate(kind, merged)
        if not target:
            return _ok({'success': False, 'message': '文件不存在'}, 404)
        try:
            rid = send_to_trash(target)
            if not rid:
                return _ok({'success': False, 'message': '删除失败，原文件已保留'}, 500)
            return _ok({'success': True, 'message': '已移入回收站'})
        except Exception as e:
            return _ok({'success': False, 'message': str(e)}, 500)

    def _run_import(self, context, handler):
        headers = {k.lower(): v for k, v in context.get('headers', {}).items()}
        request_id = headers.get('x-import-id')
        with data_store.db.transaction(immediate=True) as conn:
            if not request_id:
                return handler(context)
            if len(request_id) > 128:
                return _ok({'success': False, 'message': '导入编号过长'}, 400)
            user = context['user']
            actor = user.get('user_id') or user.get('id') or user['username']
            digest = hashlib.sha256(context['path'].encode() + b'\n' + context['body']).hexdigest()
            conn.execute("DELETE FROM import_receipts WHERE created_at < datetime('now', '-1 day')")
            prior = conn.execute('SELECT digest, result FROM import_receipts WHERE actor=? AND request_id=?',
                                 (actor, request_id)).fetchone()
            if prior:
                if prior[0] != digest:
                    return _ok({'success': False, 'message': '导入内容已变化，请重新预览'}, 409)
                return _ok(json.loads(prior[1]))
            result = handler(context)
            if result['status'] == 200:
                conn.execute('INSERT INTO import_receipts(actor, request_id, digest, result) VALUES (?,?,?,?)',
                             (actor, request_id, digest, json.dumps(result['body'], ensure_ascii=False)))
            return result

    # ---------- 选手导入 ----------
    def import_players(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        from server.utils.validators import validate_person_fields
        body = request_context.get('body', b'')
        payload = json.loads(body) if body else {}
        extra = _import_columns('playerFieldDefaults', payload)
        if 'rosterRevision' in payload:
            revision = payload['rosterRevision']
            current = (import_roster(data_store) if isinstance(revision, str) and revision.startswith('import:')
                       else data_store.load_all_data({'players'})['_revisions']['players'])
            if revision != current:
                return _ok({'success': False, 'code': 'roster_revision_conflict',
                            'message': '名单、项目、机构或赛段已变化，请重新预览'}, 409)
        rows = payload.get('players') or []
        default_stage = import_stage_defaults(data_store.db)
        imported = 0
        failed = 0
        scopes = {}
        errors: List[str] = []
        for i, row in enumerate(rows):
            if not isinstance(row, dict):
                failed += 1
                continue
            name = (row.get('name') or row.get('姓名') or '').strip()
            if not name:
                failed += 1
                errors.append(f"第 {i + 1} 行缺少姓名")
                continue
            phone_val = (row.get('phone') or row.get('联系电话') or row.get('电话') or '').strip()
            idcard_val = (row.get('idCard') or row.get('身份证') or row.get('身份证号') or '').strip()
            err = validate_person_fields({'phone': phone_val, 'idCard': idcard_val})
            if err:
                failed += 1
                errors.append(f"{name}: {err}")
                continue
            record = {
                'id': str(uuid.uuid4()),
                'name': name,
                'gender': row.get('gender') or row.get('性别') or '',
                'category': ' '.join(str(row.get('category') or row.get('艺术类别') or row.get('类别') or '').split()),
                'level': row.get('level') or row.get('专业等级') or row.get('级别') or '',
                'phone': phone_val,
                'note': row.get('note') or row.get('备注') or '',
            }
            if idcard_val:
                record['idCard'] = idcard_val
            # org_id / project_id 有外键约束：留空会触发 FOREIGN KEY 失败，故仅在非空时写入
            if row.get('org_id'):
                record['org_id'] = row['org_id']
            project_id = row.get('project_id') or row.get('projectId') or ''
            if project_id:
                record['project_id'] = project_id
            try:
                stage = row.get('stage') or row.get('赛段') or row.get('阶段') or row.get('当前阶段') or ''
                if not isinstance(stage, str) or not isinstance(project_id, str):
                    raise ValueError('项目或阶段格式无效')
                record['stage'] = stage.strip() or default_stage(project_id)
                if not valid_stage(record['stage']):
                    raise ValueError('阶段名称无效，请核对长度和归档字符')
                fields = _registration_fields(row, project_id, record['stage'])
                if fields:
                    record['customFields'] = fields
                extra(row, record)
                data_store.players.create(record)
                imported += 1
                key = (project_id, record['stage'])
                scopes[key] = scopes.get(key, 0) + 1
            except Exception as e:
                failed += 1
                errors.append(f"{name}: {e}")
        return _ok({'success': True, 'imported': imported, 'failed': failed, 'errors': errors,
                    'importedScopes': [{'projectId': project, 'stage': stage, 'count': count}
                                       for (project, stage), count in scopes.items()]})

    def import_organizations(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """批量导入机构。

        与 import_players 同构：逐行独立处理，单行失败不影响其余行，
        最后统一返回 imported / failed / errors，让用户看到「哪几行没进来」。
        ⚠️ 名称重复时跳过并计入 failed —— 机构名是人工识别的唯一依据，
        静默产生两个同名机构会让后续关联选错对象。
        """
        body = request_context.get('body', b'')
        payload = json.loads(body) if body else {}
        rows = payload.get('organizations') or []
        extra = _import_columns('organizationFieldDefaults', payload)

        existing_names = {(o.get('name') or '').strip() for o in data_store.db.fetchall('SELECT name FROM organizations')}

        imported = 0
        failed = 0
        errors: List[str] = []
        for i, row in enumerate(rows):
            if not isinstance(row, dict):
                failed += 1
                continue
            name = (row.get('name') or row.get('机构名称') or row.get('名称') or '').strip()
            if not name:
                failed += 1
                errors.append(f"第 {i + 1} 行缺少机构名称")
                continue
            if name in existing_names:
                failed += 1
                errors.append(f"{name}: 机构已存在，已跳过")
                continue

            record = {
                'id': str(uuid.uuid4()),
                'name': name,
                'type': (row.get('type') or row.get('机构类型') or row.get('类型') or '').strip(),
                'level': (row.get('level') or row.get('合作级别') or row.get('级别') or '普通合作').strip(),
                'contact': (row.get('contact') or row.get('联系人') or '').strip(),
                'phone': (row.get('phone') or row.get('联系电话') or row.get('电话') or '').strip(),
                'address': (row.get('address') or row.get('地址') or '').strip(),
                'note': (row.get('note') or row.get('备注') or '').strip(),
            }
            try:
                extra(row, record)
                data_store.organizations.create(record)
                existing_names.add(name)
                imported += 1
            except Exception as e:
                failed += 1
                errors.append(f"{name}: {e}")
        return _ok({'success': True, 'imported': imported, 'failed': failed, 'errors': errors})

    def import_projects(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """批量导入项目。

        机构关联（org_ids）在导入时不解析名称 —— 名称可能打错或有别名，
        静默匹配失败会写入错误的关联。用户导入后到详情页手动挂机构更可靠。
        """
        body = request_context.get('body', b'')
        payload = json.loads(body) if body else {}
        rows = payload.get('projects') or []
        extra = _import_columns('projectFieldDefaults', payload)

        existing_names = {(p.get('name') or '').strip() for p in data_store.db.fetchall('SELECT name FROM projects')}

        imported = 0
        failed = 0
        errors: List[str] = []
        for i, row in enumerate(rows):
            if not isinstance(row, dict):
                failed += 1
                continue
            name = (row.get('name') or row.get('项目名称') or row.get('名称') or '').strip()
            if not name:
                failed += 1
                errors.append(f"第 {i + 1} 行缺少项目名称")
                continue
            if name in existing_names:
                failed += 1
                errors.append(f"{name}: 项目已存在，已跳过")
                continue

            record = {
                'id': str(uuid.uuid4()),
                'name': name,
                'type': (row.get('type') or row.get('项目类型') or row.get('类型') or '').strip(),
                'status': (row.get('status') or row.get('状态') or '筹备中').strip(),
                'start_date': (row.get('start_date') or row.get('开始日期') or row.get('起始日期') or '').strip(),
                'end_date': (row.get('end_date') or row.get('结束日期') or row.get('截止日期') or '').strip(),
                'manager': (row.get('manager') or row.get('负责人') or '').strip(),
                'description': (row.get('description') or row.get('项目描述') or row.get('描述') or '').strip(),
                'org_ids': [],
            }
            try:
                record['budget'] = project_budget(row.get('budget', row.get('预算')))
                extra(row, record)
                data_store.projects.create(record)
                existing_names.add(name)
                imported += 1
            except Exception as e:
                failed += 1
                errors.append(f"{name}: {e}")
        return _ok({'success': True, 'imported': imported, 'failed': failed, 'errors': errors})
