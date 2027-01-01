"""Section read model, optimistic snapshot saves and negotiated row commands."""
import sqlite3
from typing import Any, Dict

from server.database.db import SnapshotConflictError
from server.database.extra_fields import DEFAULT_SECTIONS
from server.database.libraries import LEGACY_BUCKETS
from server.database.player_roster import player_view, delete_players, import_roster
from server.database.row_commands import create_player, edit_certificate, edit_player
from server.resources.http import _json_body, _ok, _qp


# 普通业务保存只允许对应权限域的数据。账户及服务端日志走独立接口。
SECTION_MODULES = {
    **DEFAULT_SECTIONS,
    'projects': 'projects', 'organizations': 'organizations', 'players': 'players',
    'finances': 'finances', 'costCatalog': 'finances', 'knowledge': 'knowledge',
    'certificates': 'projects', 'certSettings': 'projects',
    'projectChecklists': 'projects', 'checklistState': 'projects',
    'config': 'settings', 'materialTypes': 'settings', 'checklists': 'settings',
    'printTemplates': 'settings', 'templates': 'resources',
    'archiveConfig': 'resources', 'archiveMappings': 'resources',
}

# 配置的写入仍受 settings:edit 控制；业务页面可读取其自身所需的字典。
SHARED_CONFIG_FIELDS = {
    'projects': {'stages', 'projectTypes', 'statusList', 'stageMaterials'},
    'players': {'stages', 'stageMaterials'},
    'organizations': {'orgTypes'},
    'finances': {'financeTypes', 'incomeCategories', 'expenseCategories'},
    'resources': {'resourceCategories'},
}
SHARED_READ_MODULES = {
    'materialTypes': ('projects', 'players', 'organizations'),
    'printTemplates': ('projects',),
    'checklists': ('projects',),
}


def _record_ids(key, value):
    if key == 'costCatalog':
        if not isinstance(value, dict) or not isinstance(value.get('items'), list):
            return set()
        return {item['id'] for item in value['items']
                if isinstance(item, dict) and isinstance(item.get('id'), str)}
    if key == 'knowledge':
        if not isinstance(value, dict):
            return set()
        return {str(item['id']) for kind, rows in value.items() if kind != 'libraries' and isinstance(rows, list)
                for item in rows if isinstance(item, dict) and 'id' in item}
    if isinstance(value, dict) and key == 'templates':
        return {item.get('id') for rows in value.values() if isinstance(rows, list)
                for item in rows if isinstance(item, dict) and item.get('id')}
    if not isinstance(value, list):
        return set()
    if key == 'libraries':
        return {r['id'] for r in value if isinstance(r, dict) and isinstance(r.get('id'), str)}
    if key == 'certificates':
        return {(r.get('certNumber'), r.get('sessionId', ''))
                for r in value if isinstance(r, dict)}
    return {r['id'] for r in value if isinstance(r, dict) and 'id' in r}


def _removes_items(key, current, proposed):
    if key == 'knowledge' and isinstance(proposed, dict):
        # 删除空库也需删除权限。库和记录的 ID 分开比较，跨库移动记录仍是编辑。
        if 'libraries' in proposed:
            if _record_ids('libraries', current.get('libraries')) - _record_ids('libraries', proposed['libraries']):
                return True
        else:
            # 旧快照不涉及动态库，存储层也仅替换历史桶。
            current = {kind: rows for kind, rows in current.items() if kind in LEGACY_BUCKETS}
    return bool(_record_ids(key, current) - _record_ids(key, proposed))


ROW_COMMANDS = {
    '_playerEdit': ('players', 'player', edit_player),
    '_playerDelete': ('players', 'deleted', delete_players),
    '_playerCreate': ('players', 'player', create_player),
    '_certificateEdit': ('certificates', 'certificate', edit_certificate),
}


class BusinessData:
    """A single request uses the same store and permission policy for both write protocols."""

    def __init__(self, store, allowed, deny):
        self.store = store
        self.allowed = allowed
        self.deny = deny

    def _save_row(self, ctx, command, args):
        section, field, write = ROW_COMMANDS[command]
        actions = ('view', 'edit', 'delete') if command == '_playerDelete' else ('view', 'edit')
        for action in actions:
            if denied := self.deny(ctx, SECTION_MODULES[section], action):
                return denied
        try:
            kwargs = {}
            if command in ('_playerCreate', '_playerEdit') and isinstance(args, dict) and '_fieldDefaults' in args:
                args = dict(args)
                kwargs['defaults'] = args.pop('_fieldDefaults')
            if command in ('_playerCreate', '_playerDelete'):
                saved = write(self.store, args, **kwargs)
            else:
                if not isinstance(args, dict) or set(args) != {'before', 'changes'}:
                    return _ok({'success': False, 'message': '请提供原始行和修改字段'}, 400)
                saved = write(self.store, args['before'], args['changes'], **kwargs)
            return _ok({'success': True, field: saved}, headers={'Cache-Control': 'no-store'})
        except SnapshotConflictError:
            return _ok({'success': False, 'message': '记录已变化、被删除或存在重号，请刷新并核对后再保存'}, 409)
        except ValueError as exc:
            return _ok({'success': False, 'message': str(exc)}, 400)
        except sqlite3.IntegrityError:
            return _ok({'success': False, 'message': '关联数据无效或编号重复，未保存修改'}, 400)

    def dashboard_data(self, request_context) -> Dict[str, Any]:
        """一次读事务内完成首页统计，不加载业务快照、个人资料或保存版本。"""
        role = request_context['user'].get('role', 'viewer')
        data = {}
        with self.store.db.transaction():
            if self.allowed(role, SECTION_MODULES['projects'], 'view'):
                data['projectCount'] = self.store.projects.count()
                data['preparingCount'] = self.store.projects.count('status = ?', ('筹备中',))
                # 兼容本地时间和前端带时区的 ISO 时间，时间相同沿用原列表创建时间顺序。
                data['recentProjects'] = self.store.db.fetchall("""
                    SELECT id, name, type, status FROM projects
                    ORDER BY julianday(coalesce(nullif(updated_at, ''), created_at), 'utc') DESC,
                             created_at DESC, rowid
                    LIMIT 5
                """)
            if self.allowed(role, SECTION_MODULES['organizations'], 'view'):
                data['organizationCount'] = self.store.organizations.count()
            if self.allowed(role, SECTION_MODULES['players'], 'view'):
                data['playerCount'] = self.store.players.count()
            if self.allowed(role, SECTION_MODULES['knowledge'], 'view'):
                data['knowledgeCount'] = self.store.knowledge.count()
        return _ok({'success': True, 'data': data})

    def load_data(self, request_context) -> Dict[str, Any]:
        """返回可见业务数据；登录凭据不进入浏览器的普通数据快照。"""
        # 日志和通知使用各自接口；普通页面不随业务数据加载完整历史记录。
        modules = {**SECTION_MODULES, 'users': 'users'}
        requested = _qp(request_context, 'sections')
        sections = set(requested.split(',')) if requested else set(modules)
        if sections - modules.keys():
            return _ok({'success': False, 'message': '未知的数据段'}, 400)
        role = request_context.get('user', {}).get('role', 'viewer')
        view = _qp(request_context, 'view')
        if view == 'sheetProjects':
            if sections != {'projects'}:
                return _ok({'success': False, 'message': '请选择项目数据'}, 400)
            if denied := self.deny(request_context, 'projects', 'view'):
                return denied
            rows = self.store.db.fetchall(
                "SELECT id,name,status,start_date AS startDate FROM projects ORDER BY start_date DESC,created_at DESC,id")
            return _ok({'success': True, 'view': view, 'data': {'projects': [dict(row) for row in rows]}},
                       headers={'Cache-Control': 'no-store'})
        if view:
            if view not in ('roster', 'playerChoices', 'playerImport'):
                return _ok({'success': False, 'message': '未知的选手视图'}, 400)
            if denied := self.deny(request_context, 'players', 'view'):
                return denied
            choices = view == 'playerChoices'
            expected = {'projects', 'organizations'}
            if view == 'playerImport':
                expected |= {'players', 'config', 'playerFieldDefaults'}
            elif not choices:
                expected |= {'players', 'config', 'materialTypes'}
            if sections != expected:
                return _ok({'success': False, 'message': '选手视图与数据段不匹配'}, 400)
            visible = {key for key in ('projects', 'organizations') if self.allowed(role, key, 'view')}
            edit = self.allowed(role, 'players', 'edit')
            can_delete = not choices and edit and self.allowed(role, 'players', 'delete')
            player_id = _qp(request_context, 'playerId', None)
            if player_id is not None:
                if not choices or not isinstance(player_id, str) or not player_id.strip():
                    return _ok({'success': False, 'message': '选手编号或视图无效'}, 400)
                if denied := self.deny(request_context, 'players', 'edit'):
                    return denied
            if view == 'playerImport':
                if denied := self.deny(request_context, 'players', 'edit'):
                    return denied
                return _ok({'success': True, 'view': view, 'data': import_roster(self.store, visible)},
                           headers={'Cache-Control': 'no-store'})
            data = player_view(self.store, visible, choices, can_delete, player_id)
            if data is None:
                return _ok({'success': False, 'message': '选手不存在，请返回列表'}, 404)
            return _ok({'success': True, 'view': view, 'data': data, 'playerCreate': edit,
                        'playerEdit': player_id is not None and edit,
                        'playerDelete': can_delete}, headers={'Cache-Control': 'no-store'})
        visible = {key for key in sections if self.allowed(role, modules[key], 'view')}
        shared = {key for key in sections - visible
                  if key == 'config' or any(self.allowed(role, business, 'view')
                                            for business in SHARED_READ_MODULES.get(key, ()))}
        data = self.store.load_all_data(sections=visible | shared, ledger=True)
        for user in data.get('users', []):
            user.pop('password', None)
        for key in shared:
            data['_revisions'].pop(key, None)
        if 'config' in shared:
            allowed = set().union(*(fields for business, fields in SHARED_CONFIG_FIELDS.items()
                                    if self.allowed(role, business, 'view')))
            data['config'] = {k: v for k, v in data.get('config', {}).items() if k in allowed}
        response = {'success': True, 'data': data, 'exists': True}
        if 'players' in visible:
            response['playerEdit'] = True
            response['playerCreate'] = True
        if 'certificates' in visible:
            response['certificateEdit'] = True
        return _ok(response)

    def save_data(self, request_context: Dict[str, Any]) -> Dict[str, Any]:
        """校验写入范围、权限和加载版本，再原子保存。"""
        payload = _json_body(request_context)
        if not isinstance(payload, dict):
            return _ok({'success': False, 'message': '请求体必须是 JSON 对象'}, 400)
        commands = ROW_COMMANDS.keys() & payload.keys()
        if commands:
            if len(payload) != 1:
                return _ok({'success': False, 'message': '单条写入不能混用其他保存参数'}, 400)
            command, = commands
            return self._save_row(request_context, command, payload[command])
        keys = set(payload) - {'_snapshot', '_revisions', '_version', '_costEstimate'}
        estimate_sources = None
        if '_costEstimate' in payload:
            guard = payload.pop('_costEstimate')
            if (keys != {'finances'} or '_version' in payload or not isinstance(guard, dict)
                    or set(guard) != {'projectId', 'sourceVersion'}
                    or not all(isinstance(v, str) and v.strip() for v in guard.values())):
                return _ok({'success': False, 'message': '自动测算必须单独保存并提供项目及来源版本'}, 400)
            for module in ('finances', 'projects'):
                if (denied := self.deny(request_context, module, 'view')):
                    return denied

            def estimate_sources(conn):
                from server.resources.cost_sources import fetch_sources
                source = fetch_sources(conn, guard['projectId'], request_context['user'].get('role', 'viewer'))
                if not source or source['sourceVersion'] != guard['sourceVersion']:
                    raise SnapshotConflictError(['costSources'])
                return source
        if not keys:
            return _ok({'success': False, 'message': '没有要保存的数据'}, 400)
        if keys - SECTION_MODULES.keys():
            return _ok({'success': False, 'message': '该数据只能通过专用管理接口修改'}, 403)
        revisions = payload.get('_revisions')
        if not isinstance(revisions, dict) or any(not isinstance(revisions.get(k), str) for k in keys):
            return _ok({'success': False, 'message': '缺少数据版本，请刷新页面后重试'}, 409)
        needs_delete_check = set()
        for key in keys:
            module = SECTION_MODULES[key]
            if key in ('costCatalog', 'knowledge') and (denied := self.deny(request_context, module, 'view')):
                return denied
            if (denied := self.deny(request_context, module, 'edit')):
                return denied
            if not self.allowed(request_context['user'].get('role', 'viewer'), module, 'delete'):
                needs_delete_check.add(key)
        # 已有删除权限时无需为差集判断再读一遍全表，事务内的版本校验始终执行。
        current = self.store.load_all_data(sections=needs_delete_check) if needs_delete_check else {}
        for key in needs_delete_check:
            module = SECTION_MODULES[key]
            if _removes_items(key, current.get(key), payload[key]):
                if (denied := self.deny(request_context, module, 'delete')):
                    return denied
        saved_revisions = {}
        try:
            if self.store.save_all_data(payload, revision_result=saved_revisions, ledger=True,
                                        estimate_sources=estimate_sources):
                return _ok({'success': True, 'message': '数据保存成功', '_revisions': saved_revisions})
        except SnapshotConflictError as exc:
            if 'costSources' in exc.sections:
                return _ok({'success': False, 'message': '测算来源已变化，请重新取数并核对差额，本次未保存'}, 409)
            return _ok({'success': False, 'message': '数据已被其他操作修改，请刷新页面后重试；本次未保存'}, 409)
        return _ok({'success': False, 'message': '字段或关联数据校验失败，本次修改已全部撤销'}, 400)
