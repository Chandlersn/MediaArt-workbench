"""Reusable stage choices. Existing names in event results and files are historical data."""
import json
import unicodedata

from server.resources.file_names import valid_entity_name


DEFAULT_STAGES = ['初赛', '复赛', '市赛', '省赛', '国赛', '半决赛', '决赛']
_RESERVED = {'__custom__', '__proto__', 'constructor', 'prototype', '通用资料'}


def stage_key(name):
    return unicodedata.normalize('NFKC', name).strip().lower()


def valid_stage(name):
    return (isinstance(name, str) and len(name) <= 50 and valid_entity_name(name)
            and not any(unicodedata.category(c) == 'Cc' for c in name)
            and stage_key(name) not in _RESERVED)


def validate_stages(names):
    # An empty override means "inherit". Older backups can contain an empty global list.
    if not isinstance(names, list) or len(names) > 50:
        raise ValueError('赛事阶段应为名称列表，最多 50 项')
    if not all(map(valid_stage, names)):
        raise ValueError('阶段名称应为 1 至 50 个字符，并能用于资料归档')
    if len(set(map(stage_key, names))) != len(names):
        raise ValueError('赛事阶段名称不能重复')


def decode_stages(raw):
    if not raw:
        return []
    try:
        value = json.loads(raw)
        validate_stages(value)
        return value
    except (TypeError, ValueError):
        return []


def general_stages(db):
    return decode_stages(db.fetchval("SELECT value FROM settings WHERE key='stages'")) or DEFAULT_STAGES


def first_stage(db, project_id):
    if project_id:
        names = decode_stages(db.fetchval('SELECT stage_names FROM projects WHERE id=?', (project_id,)))
        if names:
            return names[0]
    return general_stages(db)[0]


def import_stage_defaults(db):
    # Resolve once per import, including spreadsheets that contain several projects.
    stages = {row['id']: names[0] for row in db.fetchall(
        'SELECT id, stage_names FROM projects WHERE stage_names IS NOT NULL')
              if (names := decode_stages(row['stage_names']))}
    fallback = general_stages(db)[0]
    return lambda project: stages.get(project, fallback)
