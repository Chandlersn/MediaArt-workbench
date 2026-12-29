"""Small authenticated writes: domain validation and optimistic concurrency within one transaction."""
from datetime import datetime, timezone
import json

from server.database.db import SnapshotConflictError
from server.database.certificate_fields import DIMENSIONS, project_ledger, validate_dimensions
from server.database.extra_fields import load_defaults, save_defaults, validate_fields
from server.database.stages import first_stage, valid_stage
from server.search import index
from server.utils.validators import validate_person_fields


def _player_changes(changes):
    allowed = {'name', 'gender', 'category', 'level', 'orgId', 'projectId', 'phone',
               'note', 'stage', 'stageHistory', 'idCard', 'customFields', 'extraFields'}
    if not isinstance(changes, dict) or not changes or changes.keys() - allowed:
        raise ValueError('选手修改字段无效')
    changes = dict(changes)
    json.dumps(changes, allow_nan=False)
    for key, value in changes.items():
        expected = {'stageHistory': list, 'customFields': dict, 'extraFields': list}.get(key, str)
        if value is not None and not isinstance(value, expected):
            raise ValueError(f'选手字段类型不正确：{key}')
        if key == 'stageHistory' and any(not isinstance(r, dict) for r in (value or [])):
            raise ValueError('晋级记录格式不正确')
        if key == 'extraFields' and value is not None:
            validate_fields('players', value)
        if key in ('projectId', 'orgId') and value == '':
            changes[key] = None
    if 'name' in changes and not (changes['name'] or '').strip():
        raise ValueError('姓名不能为空')
    if message := validate_person_fields(changes):
        raise ValueError(message)
    return changes


def _save_player_defaults(store, conn, defaults):
    # Keep the fast row command atomic with an optional change to the blank form.
    if defaults is None:
        return
    key = 'playerFieldDefaults'
    if not isinstance(defaults, dict) or set(defaults) != {'revision', 'value'}:
        raise ValueError('选手常用字段配置无效')
    current = store._snapshot_revisions({key: load_defaults(store.db, key)})
    if defaults['revision'] != current[key]:
        raise SnapshotConflictError([key])
    save_defaults(conn, key, defaults['value'])


def create_player(store, fields, *, defaults=None):
    fields = _player_changes(fields)
    if 'name' not in fields:
        raise ValueError('姓名不能为空')
    with store.db.transaction(immediate=True) as conn:
        if 'stage' not in fields:
            fields['stage'] = first_stage(store.db, fields.get('projectId'))
        if fields['stage'] and not valid_stage(fields['stage']):
            raise ValueError('阶段名称无效，请核对长度和归档字符')
        _save_player_defaults(store, conn, defaults)
        incremental = index.player_index_ready(conn)
        player_id = store.players.create(fields)
        if incremental:
            index.refresh_player(conn, player_id, inserting=True)
        store._update_version(store.get_version(), conn)
        saved = store.players.get_by_id(player_id)
    store._daily_backup()
    return saved


def edit_player(store, before, changes, *, defaults=None):
    if not isinstance(before, dict) or not isinstance(before.get('id'), str) or not before['id']:
        raise ValueError('缺少原始选手记录')
    changes = _player_changes(changes)
    player_id = before['id']
    with store.db.transaction(immediate=True) as conn:
        current = store.players.get_by_id(player_id)
        if not current or current != before:
            raise SnapshotConflictError(['players'])
        if changes.get('stage') and changes['stage'] != current.get('stage') and not valid_stage(changes['stage']):
            raise ValueError('阶段名称无效，请核对长度和归档字符')
        _save_player_defaults(store, conn, defaults)
        incremental = index.player_index_ready(conn)
        store.players.update(player_id, changes)
        if incremental:
            index.refresh_player(conn, player_id)
        store._update_version(store.get_version(), conn)
        saved = store.players.get_by_id(player_id)
    store._daily_backup()
    return saved


_CERT_TEXT = frozenset({
    'playerName', *DIMENSIONS, 'award', 'certRound', 'workName', 'instructor',
    'language', 'promotion', 'packed', 'orgName', 'receivingOrg',
})
_FLAGS = {'workName': 'missingWorkName', 'award': 'isWithdrawn'}


def _certificate_changes(fields):
    if not isinstance(fields, dict) or not fields or fields.keys() - _CERT_TEXT:
        raise ValueError('证书修改字段无效')
    validate_dimensions(fields)
    changes = dict(fields)
    for key, value in fields.items():
        if value is not None and not isinstance(value, str):
            raise ValueError(f'证书字段类型不正确：{key}')
        if key in _FLAGS:
            text = (value or '').strip()
            changes[_FLAGS[key]] = int(not text if key == 'workName' else '退赛' in text)
    return changes


def edit_certificate(store, before, fields):
    """Resolve both parts of the certificate key. A legacy alias must match exactly one row."""
    if not isinstance(before, dict):
        raise ValueError('缺少原始证书记录')
    number, session = before.get('certNumber'), before.get('sessionId')
    if not isinstance(number, str) or not number.strip() or not isinstance(session, str):
        raise ValueError('请核对证书编号和批次')
    changes = _certificate_changes(fields)
    model = store.certificates
    with store.db.transaction(immediate=True) as conn:
        sessions = ('', 'legacy-import') if session in ('', 'legacy-import') else (session, session)
        rows = model.find(where='cert_number=? AND session_id IN (?,?)', params=(number, *sessions), limit=2)
        legacy = project_ledger(conn, rows, number=number)
        if len(rows) != 1 or {**rows[0], 'sessionId': session} != before:
            raise SnapshotConflictError(['certificates'])
        if legacy and changes.keys() & DIMENSIONS.keys():
            # Confirm all four independent values together when editing an old projection.
            changes = {**{name: rows[0][name] for name in DIMENSIONS}, **changes}
        key = (number, rows[0]['sessionId'])
        values = model._convert_to_db(changes)
        values['updated_at'] = datetime.now(timezone.utc).isoformat(timespec='microseconds')
        assignments = ', '.join(field + '=?' for field in values)
        incremental = index.certificate_index_ready(conn)
        conn.execute(f'UPDATE certificates SET {assignments} WHERE cert_number=? AND session_id=?',
                     (*values.values(), *key))
        if incremental:
            index.refresh_certificate(conn, *key)
        store._update_version(store.get_version(), conn)
        saved = model.find_one('cert_number=? AND session_id=?', key)
        project_ledger(conn, [saved], number=number)
    store._daily_backup()
    return saved
