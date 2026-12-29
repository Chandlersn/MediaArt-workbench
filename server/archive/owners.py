"""在可见范围内批量解析按选手编号存放的归档，文件路径始终保留原值。"""
import re

from server.archive.taxonomy import PLAYER_INDEX
from server.utils.permissions import has_permission


def can_view_players(ctx):
    return has_permission(ctx['user']['role'], 'players', 'view')


def _player_id(path):
    if not path.startswith(PLAYER_INDEX + '/'):
        return None
    key = path[len(PLAYER_INDEX) + 1:].partition('/')[0]
    if not re.fullmatch(r'id-(?:[0-9a-f]{2}){1,100}', key):
        return None
    try:
        return bytes.fromhex(key[3:]).decode()
    except UnicodeDecodeError:
        return None


def matching_names(query):
    """Only invoked if the search reaches the player index and the role may see names."""
    from server.database.store import data_store
    return {'id-' + row['id'].encode().hex()
            for row in data_store.db.fetchall('SELECT id FROM players WHERE instr(lower(name), lower(?)) > 0',
                                              (query,))}


def label_owners(ctx, items, *, folder='', summary=None):
    if not can_view_players(ctx):
        return
    grouped = {}
    for item in items:
        if pid := _player_id(item['path']):
            grouped.setdefault(pid, []).append(item)
    if summary is not None and (pid := _player_id(folder)):
        grouped.setdefault(pid, []).append(summary)
    if not grouped:
        return

    from server.database.store import data_store
    ids = list(grouped)
    for start in range(0, len(ids), 500):
        batch = tuple(ids[start:start + 500])
        sql = 'SELECT id, name FROM players WHERE id IN (' + ','.join('?' for _ in batch) + ')'
        for row in data_store.db.fetchall(sql, batch):
            for item in grouped[row['id']]:
                item.update(playerName=row['name'], playerId=row['id'])
