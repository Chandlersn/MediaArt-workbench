"""业务资料库定义。保留 knowledge 的旧分桶、权限键和记录主键。"""

import json
import re
import unicodedata
from datetime import date
from urllib.parse import unquote, urlsplit


LEGACY_TYPES = ('guide', 'troubleshoot', 'case', 'tip', 'reference')
ALIASES = {'solutions': 'guide', 'practices': 'tip', 'training': 'reference'}
LEGACY_BUCKETS = (*LEGACY_TYPES, *ALIASES)
SETTINGS_KEY = 'knowledgeLibraries'
_LIBRARY_KEYS = {'id', 'name', 'group', 'icon', 'color', 'desc', 'position', 'fields'}
_FIELD_KEYS = {'key', 'label', 'kind', 'required'}
_WRITING_KEYS = {'hint', 'outline', 'reviewSource'}
_FIELD_KINDS = ('text', 'number', 'date', 'textarea', 'select', 'url')


def _normalized(value):
    return unicodedata.normalize('NFKC', value).strip().lower()


def _name(value, limit, optional=False):
    if not isinstance(value, str) or len(value) > limit or (not optional and not value.strip()):
        raise ValueError('业务资料库的名称或说明无效')
    return _normalized(value)


def _check_fields(fields):
    if not isinstance(fields, list) or len(fields) > 50:
        raise ValueError('每个业务资料库最多设置 50 个字段')
    keys, labels = set(), set()
    for field in fields:
        if not isinstance(field, dict) or set(field) - {'options'} - _WRITING_KEYS != _FIELD_KEYS:
            raise ValueError('资料库字段定义不完整或包含未知属性')
        key = field['key']
        if not isinstance(key, str) or not re.fullmatch('[a-zA-Z][a-zA-Z0-9_]{0,63}', key):
            raise ValueError('资料库字段标识无效')
        label = _name(field['label'], 40)
        if key.lower() in keys or label in labels:
            raise ValueError('同一资料库内的字段不能重名')
        keys.add(key.lower())
        labels.add(label)
        if field['kind'] not in _FIELD_KINDS or not isinstance(field['required'], bool):
            raise ValueError('资料库字段类型或必填设置无效')
        if _WRITING_KEYS.intersection(field):
            if (field['kind'] != 'textarea' or
                    field.get('reviewSource', 'manual') not in ('manual', 'overview', 'activity', 'outcome')):
                raise ValueError('多行文字的内容来源无效')
            _name(field.get('hint', ''), 240, optional=True)
            _name(field.get('outline', ''), 4000, optional=True)
        options = field.get('options', [])
        if (not isinstance(options, list) or (field['kind'] == 'select' and not options)
                or any(not isinstance(item, str) or not item.strip() for item in options)):
            raise ValueError('资料库字段选项无效')
        if len(set(map(_normalized, options))) != len(options):
            raise ValueError('资料库字段选项不能重复')


def validate(knowledge, validate_records):
    definitions = knowledge.get('libraries', [])
    if not isinstance(definitions, list):
        raise ValueError('业务资料库定义必须是数组')
    library_ids, names = set(), set()
    for library in definitions:
        if not isinstance(library, dict) or set(library) != _LIBRARY_KEYS:
            raise ValueError('业务资料库定义不完整或包含未知属性')
        identity = library['id']
        if not isinstance(identity, str) or not re.fullmatch('lib_[a-z0-9_]{1,60}', identity):
            raise ValueError('业务资料库标识无效')
        name = (_name(library['group'], 32, optional=True), _name(library['name'], 40))
        if identity in library_ids or name in names:
            raise ValueError('业务资料库标识重复或同组重名')
        library_ids.add(identity)
        names.add(name)
        _name(library['desc'], 160, optional=True)
        if not isinstance(library['icon'], str) or not re.fullmatch('[a-zA-Z][a-zA-Z0-9_-]{0,31}', library['icon']):
            raise ValueError('业务资料库图标无效')
        if not isinstance(library['color'], str) or not re.fullmatch('#[a-fA-F0-9]{6}', library['color']):
            raise ValueError('业务资料库颜色无效')
        if type(library['position']) is not int or library['position'] < 0:
            raise ValueError('业务资料库顺序无效')
        _check_fields(library['fields'])

    seen = set()
    for kind, rows in knowledge.items():
        if kind == 'libraries':
            continue
        if kind not in LEGACY_BUCKETS and kind not in library_ids:
            raise ValueError('存在未定义的业务资料库')
        validate_records('knowledge', rows)
        for row in rows:
            identity = str(row['id'])
            if identity in seen:
                raise ValueError('不同资料库的记录 ID 也必须唯一')
            seen.add(identity)
            if kind in library_ids:
                if not isinstance(row.get('title'), str) or not row['title'].strip():
                    raise ValueError('资料标题不能为空')
                # 允许模板调整前的字段和历史值，避免重新保存时丢失信息。
                for key, expected in (('fields', dict), ('links', list), ('tags', list)):
                    if row.get(key) is not None and not isinstance(row[key], expected):
                        raise ValueError('资料字段、关联或标签格式无效')


def definitions(conn):
    row = conn.execute('SELECT value FROM settings WHERE key = ?', (SETTINGS_KEY,)).fetchone()
    return json.loads(row[0]) if row else None


def _http_url(value):
    if not re.match('https?://', value, re.IGNORECASE):
        return False
    try:
        parsed = urlsplit(value)
        host = unquote(parsed.hostname or '')
        _ = parsed.port  # 非整数或越界端口会触发 ValueError。
        return bool(host) and not re.search(r'[\s\x00-\x1f\x7f#%/<>?@\[\\\]\^|]', host)
    except ValueError:
        return False


def _validate_value(field, value):
    if not isinstance(value, str):
        raise ValueError('资料字段内容必须是文本')
    if not value.strip():
        if field['required']:
            raise ValueError('请填写必填资料字段')
        return
    kind = field['kind']
    if kind == 'select' and value not in field['options']:
        raise ValueError('请从可用选项中选择')
    if kind == 'number' and not re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)', value):
        raise ValueError('请填写有效数字')
    if kind == 'date' and date.fromisoformat(value).isoformat() != value:
        raise ValueError('请填写有效日期')
    if kind == 'url' and not _http_url(value):
        raise ValueError('请填写完整的 HTTP 或 HTTPS 网址')


def validate_changes(knowledge, previous, *, importing=False):
    """同一写事务下校验新增及改动的值，保留旧选项、已删字段和迁移前的原值。"""
    existing = {str(row['id']): (kind, row.get('fields')) for kind, rows in previous.items()
                if kind != 'libraries' for row in rows}
    for library in knowledge['libraries']:
        kind = library['id']
        for row in knowledge.get(kind, []):
            old_kind, old_values = existing.get(str(row['id']), (None, None))
            same = old_kind == kind or (kind == 'lib_history' and old_kind in LEGACY_BUCKETS)
            before = old_values if isinstance(old_values, dict) else {}
            values = row.get('fields') or {}
            for field in library['fields']:
                key = field['key']
                # 历史导入可能早于新增必填字段，不把缺失的键当成用户清空了内容。
                if importing and key not in values and key not in before:
                    continue
                value = values.get(key, '')
                original = before.get(key, '')
                if same and value == original and type(value) is type(original):
                    continue
                _validate_value(field, value)


def replace(knowledge, conn):
    """旧客户端只认识历史桶，即使提交最新版本号也不能覆盖自定义库。"""
    if 'libraries' not in knowledge:
        params = ','.join('?' for _ in LEGACY_BUCKETS)
        conn.execute(f'DELETE FROM knowledge WHERE type IN ({params})', LEGACY_BUCKETS)
    else:
        ordered = sorted(knowledge['libraries'], key=lambda lib: (lib['position'], lib['id']))
        conn.execute('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
                     (SETTINGS_KEY, json.dumps(ordered, ensure_ascii=False)))
        conn.execute('DELETE FROM knowledge')
    return (dict(row, type=kind) for kind, rows in knowledge.items() if kind != 'libraries' for row in rows)
