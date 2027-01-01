"""Read-only list projection and optimistic deletes for the registration list."""
import base64
import hashlib
import json
import unicodedata

from server.database.db import SnapshotConflictError
from server.database.extra_fields import load_defaults
from server.database.stages import decode_stages, general_stages


def _row_version(row):
    # Both sides use SELECT * in schema order, including non-displayed fields.
    digest = hashlib.sha256(repr(tuple(row)).encode('utf-8')).digest()
    return base64.urlsafe_b64encode(digest).decode('ascii')


def _fallback_types(row):
    """Scans can fail. Keep only historical material types for this owner and stage."""
    raw = row['stage_history']
    if not raw or raw == '[]':
        return []
    try:
        entries = json.loads(raw)
    except (ValueError, TypeError):
        return []
    if not isinstance(entries, list):
        return []
    for entry in entries:
        if not isinstance(entry, dict) or entry.get('stage') != row['stage']:
            continue
        materials = entry.get('materials')
        if not isinstance(materials, list):
            return []
        return [{'type': item.get('type') or item.get('materialType')} for item in materials
                if isinstance(item, dict) and (not item.get('stage') or item['stage'] == row['stage'])
                and (not item.get('playerId') or str(item['playerId']) == row['id'])
                and isinstance(item.get('type') or item.get('materialType'), str)]
    return []


def _players(conn, can_delete, requirements):
    for row in conn.execute('SELECT * FROM players ORDER BY created_at DESC'):
        player = {'id': row['id'], 'name': row['name'], 'stage': row['stage']}
        for key, field in (('gender', 'gender'), ('category', 'category'), ('level', 'level'),
                           ('org_id', 'orgId'), ('project_id', 'projectId')):
            if row[key]:
                player[field] = row[key]
        if can_delete:
            player['rowVersion'] = _row_version(row)
        if requirements.get(row['stage']) and (fallback := _fallback_types(row)):
            player['materials'] = fallback
        yield player


def _art_categories(conn):
    """Read only the category index, including categories from CSV and past projects."""
    names = {}
    for (raw,) in conn.execute('SELECT DISTINCT category FROM players WHERE category IS NOT NULL'):
        if not isinstance(raw, str):
            continue
        label = ' '.join(raw.split())
        if label:
            key = unicodedata.normalize('NFKC', label).lower()
            names[key] = min(names.get(key, label), label)
    return sorted(names.values())


def _project_choice(row):
    item = {'id': row['id'], 'name': row['name']}
    if names := decode_stages(row['stage_names']):
        item['stageNames'] = names
    return item


def import_roster(store, visible=None):
    """Return a read-only preview. Without visible sections, only recompute its version."""
    with store.db.transaction() as conn:
        stages = general_stages(store.db)
        digest = hashlib.sha256(repr(stages).encode('utf-8'))
        data = {'players': [], 'projects': [], 'organizations': [], 'commonStages': stages}
        # The same snapshot covers name resolution, first stages and duplicate detection.
        # Avoid expanding JSON histories and sending contact details or personal notes.
        for table, query in (
            ('projects', 'SELECT id,name,stage_names FROM projects ORDER BY created_at DESC,id'),
            ('organizations', 'SELECT id,name FROM organizations ORDER BY created_at DESC,id'),
            ('players', 'SELECT * FROM players ORDER BY id'),
        ):
            digest.update(table.encode('ascii'))
            for row in conn.execute(query):
                digest.update(_row_version(row).encode('ascii'))
                if visible is None or (table != 'players' and table not in visible):
                    continue
                if table == 'players':
                    item = {'name': row['name'], 'projectId': row['project_id'], 'orgId': row['org_id'],
                            'stage': row['stage']}
                    if row['id_card']:
                        item['idCard'] = row['id_card']
                else:
                    item = _project_choice(row) if table == 'projects' else dict(row)
                data[table].append(item)
        revision = 'import:' + digest.hexdigest()
        if visible is None:
            return revision
        section = 'playerFieldDefaults'
        defaults = load_defaults(store.db, section)
        return {**data, 'rosterRevision': revision, 'fields': defaults['fields'],
                'revision': store._snapshot_revisions({section: defaults})[section]}


def player_view(store, visible, choices_only, can_delete, player_id=None):
    with store.db.transaction() as conn:
        data = {table: [] for table in ('projects', 'organizations')}
        if choices_only:
            if player_id is not None:
                data['player'] = store.players.get_by_id(player_id)
                if data['player'] is None:
                    return None
                if {'projects', 'organizations'} <= visible:
                    slots = conn.execute("""SELECT e.id, e.position, r.project_id AS projectId,
                            r.project_name AS projectName, r.stage, e.name, e.category, e.level,
                            e.org_id AS orgId
                        FROM event_entries e JOIN event_runs r ON r.id=e.run_id
                        JOIN projects j ON j.id=r.project_id
                        WHERE e.player_id=? AND e.advanced_to='' ORDER BY r.starts_at DESC""", (player_id,))
                    if linked := [dict(slot) for slot in slots]:
                        data['scheduledEntries'] = linked
            if categories := _art_categories(conn):
                data['artCategories'] = categories
        for table in data:
            if table in visible:
                if choices_only and table == 'projects':
                    for row in conn.execute('SELECT id,name,stage_names FROM projects ORDER BY created_at DESC'):
                        data[table].append(_project_choice(row))
                else:
                    data[table] = [dict(row) for row in conn.execute(
                        f'SELECT id, name FROM {table} ORDER BY created_at DESC')]
        if not choices_only:
            rules = store._load_config().get('stageMaterials')
            data['stageMaterials'] = rules if isinstance(rules, dict) else {}
            data['materialTypes'] = [
                {'name': item['name'], 'orgId': item.get('orgId') or item.get('org_id')}
                for item in store.material_types.get_all()]
            data['players'] = list(_players(conn, can_delete, data['stageMaterials']))
        return data


def delete_players(store, selection):
    """Recheck every selected row under the write lock. No partial deletion."""
    if not isinstance(selection, list) or not 1 <= len(selection) <= 10000:
        raise ValueError('每次请选中 1 至 10000 名选手')
    expected = {}
    for item in selection:
        if not isinstance(item, dict) or set(item) != {'id', 'rowVersion'}:
            raise ValueError('请提供选手编号和原始行版本')
        key, version = item['id'], item['rowVersion']
        if (not isinstance(key, str) or not key or key in expected or
                not isinstance(version, str) or len(version) != 44):
            raise ValueError('选手编号重复或版本无效，请刷新后重试')
        expected[key] = version

    with store.db.transaction(immediate=True) as conn:
        ids = list(expected)
        for offset in range(0, len(ids), 500):
            chunk = ids[offset:offset + 500]
            params = ','.join('?' for _ in chunk)
            cursor = conn.execute(f'SELECT * FROM players WHERE id IN ({params})', chunk)
            matched = sum(_row_version(row) == expected[row['id']] for row in cursor)
            if matched != len(chunk):
                raise SnapshotConflictError(['players'])
        conn.executemany('DELETE FROM players WHERE id=?', ((key,) for key in ids))
        store._update_version(store.get_version(), conn)
    store._daily_backup()
    return ids
