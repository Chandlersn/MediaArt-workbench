"""Small authenticated writes: domain validation and optimistic concurrency within one transaction."""
from datetime import datetime, timezone
import json

from server.database.db import SnapshotConflictError
from server.search import index
from server.utils.validators import validate_person_fields


def _player_changes(changes):
    allowed = {'name', 'gender', 'category', 'level', 'orgId', 'projectId', 'phone',
               'note', 'stage', 'stageHistory', 'idCard', 'customFields'}
    if not isinstance(changes, dict) or not changes or changes.keys() - allowed:
        raise ValueError('选手修改字段无效')
    changes = dict(changes)
    json.dumps(changes, allow_nan=False)
    for key, value in changes.items():
        expected = {'stageHistory': list, 'customFields': dict}.get(key, str)
        if value is not None and not isinstance(value, expected):
            raise ValueError(f'选手字段类型不正确：{key}')
        if key == 'stageHistory' and any(not isinstance(r, dict) for r in (value or [])):
            raise ValueError('晋级记录格式不正确')
        if key in ('projectId', 'orgId') and value == '':
            changes[key] = None
    if 'name' in changes and not (changes['name'] or '').strip():
        raise ValueError('姓名不能为空')
    if message := validate_person_fields(changes):
        raise ValueError(message)
    return changes


def create_player(store, fields):
    fields = _player_changes(fields)
    if 'name' not in fields:
        raise ValueError('姓名不能为空')
    with store.db.transaction(immediate=True) as conn:
        incremental = index.player_index_ready(conn)
        player_id = store.players.create(fields)
        if incremental:
            index.refresh_player(conn, player_id, inserting=True)
        store._update_version(store.get_version(), conn)
        saved = store.players.get_by_id(player_id)
    store._daily_backup()
    return saved


def edit_player(store, before, changes):
    if not isinstance(before, dict) or not isinstance(before.get('id'), str) or not before['id']:
        raise ValueError('缺少原始选手记录')
    changes = _player_changes(changes)
    player_id = before['id']
    with store.db.transaction(immediate=True) as conn:
        current = store.players.get_by_id(player_id)
        if not current or current != before:
            raise SnapshotConflictError(['players'])
        incremental = index.player_index_ready(conn)
        store.players.update(player_id, changes)
        if incremental:
            index.refresh_player(conn, player_id)
        store._update_version(store.get_version(), conn)
        saved = store.players.get_by_id(player_id)
    store._daily_backup()
    return saved


_CERT_TEXT = frozenset({
    'playerName', 'groupName', 'award', 'certRound', 'workName', 'instructor',
    'language', 'promotion', 'packed', 'orgName', 'receivingOrg',
})
_FLAGS = {'workName': 'missingWorkName', 'award': 'isWithdrawn'}


def _certificate_changes(fields):
    if not isinstance(fields, dict) or not fields or fields.keys() - _CERT_TEXT:
        raise ValueError('证书修改字段无效')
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
        if len(rows) != 1 or {**rows[0], 'sessionId': session} != before:
            raise SnapshotConflictError(['certificates'])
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
    store._daily_backup()
    return saved
