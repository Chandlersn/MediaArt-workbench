"""Per-record form fields and reusable blank definitions, isolated by module."""
from datetime import date
import json
import re
import unicodedata


DEFAULT_SECTIONS = {
    'projectFieldDefaults': 'projects',
    'organizationFieldDefaults': 'organizations',
    'playerFieldDefaults': 'players',
}
BUILTINS = {
    'projects': '项目名称 项目类型 项目状态 合作机构 项目负责人 开始日期 结束日期 预算 项目描述',
    'organizations': '机构名称 机构类型 合作等级 联系人 联系电话 机构地址 备注 备注信息',
    'players': '姓名 性别 艺术类别 专业等级 所属项目 所属机构 联系电话 身份证 身份证号 当前阶段 备注 备注信息 作品名 作品名称 指导老师',
}
TYPES = frozenset(('text', 'longText', 'number', 'date', 'select', 'boolean'))


def ensure_columns(db):
    # A single JSON column per table. User labels are never SQL identifiers.
    columns = {
        'projects': {'extra_fields': 'TEXT', 'budget': 'REAL'},
        'organizations': {'extra_fields': 'TEXT'},
        'players': {'extra_fields': 'TEXT'},
    }
    with db.transaction(immediate=True) as conn:
        for table, additions in columns.items():
            seen = {row[1] for row in conn.execute(f'PRAGMA table_info({table})')}
            for key, sql_type in additions.items():
                if key not in seen:
                    conn.execute(f'ALTER TABLE {table} ADD COLUMN {key} {sql_type}')


def _label_key(label, limit=60):
    if (not isinstance(label, str) or not label.strip() or label.strip() != label
            or len(label) > limit or re.search(r'[\x00-\x1f\x7f]', label)):
        raise ValueError(f'字段名或选项应为 1 至 {limit} 个字符的单行文本')
    return unicodedata.normalize('NFKC', label).strip().lower()


def validate_fields(module, fields, *, definitions=False):
    if not isinstance(fields, list) or len(fields) > 100:
        raise ValueError('自定义字段应为数组，最多 100 个')
    seen = set(BUILTINS[module].split())
    for item in fields:
        if not isinstance(item, dict) or not isinstance(item.get('type'), str) or item['type'] not in TYPES:
            raise ValueError('自定义字段类型无效')
        key = _label_key(item.get('name'))
        if key in seen:
            raise ValueError('自定义字段名称重复或与固定字段重名')
        seen.add(key)
        kind = item['type']
        keys = {'name', 'type'}
        if not definitions:
            keys.add('value')
        if kind == 'select':
            keys.add('options')
            options = item.get('options')
            if not isinstance(options, list) or not 1 <= len(options) <= 100:
                raise ValueError('下拉选项需要 1 至 100 项')
            if len({_label_key(opt, 80) for opt in options}) != len(options):
                raise ValueError('下拉选项不能重复')
        if set(item) != keys:
            raise ValueError('自定义字段格式无效，常用字段只保存定义')
        if definitions:
            continue
        value = item['value']
        limit = 4000 if kind == 'longText' else 500
        if not isinstance(value, str) or len(value) > limit or '\0' in value:
            raise ValueError(f'字段内容应为不超过 {limit} 字的文本')
        if not value:
            continue
        if kind == 'number' and not re.fullmatch(r'[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)', value):
            raise ValueError('请输入有效数字')
        if kind == 'date':
            try:
                if date.fromisoformat(value).isoformat() != value:
                    raise ValueError
            except ValueError:
                raise ValueError('请输入有效日期') from None
        if (kind == 'boolean' and value not in ('是', '否')) or (kind == 'select' and value not in options):
            raise ValueError('请从可用选项中选择')
        if kind == 'text' and ('\r' in value or '\n' in value):
            raise ValueError('多行内容请使用多行文本')


def validate_defaults(section, data):
    if not isinstance(data, dict) or set(data) != {'fields'}:
        raise ValueError('常用字段配置无效')
    validate_fields(DEFAULT_SECTIONS[section], data['fields'], definitions=True)


def load_defaults(db, section):
    raw = db.fetchval('SELECT value FROM settings WHERE key=?', (section,))
    return {'fields': []} if raw is None else json.loads(raw)


def save_defaults(conn, section, data):
    validate_defaults(section, data)
    conn.execute('INSERT OR REPLACE INTO settings (key,value,updated_at) VALUES (?,?,CURRENT_TIMESTAMP)',
                 (section, json.dumps(data, ensure_ascii=False)))


def import_columns(db, section):
    """Only explicitly prefixed columns are additional fields. Resolve types once per file."""
    definitions = {_label_key(f['name']): f for f in load_defaults(db, section)['fields']}
    prefix = '自定义·'

    def read(row, record):
        fields = []
        for column, value in row.items():
            if not column.startswith(prefix) or value in ('', None):
                continue
            name = column[len(prefix):].strip()
            definition = definitions.get(_label_key(name))
            if definition is None:
                multiline = isinstance(value, str) and ('\n' in value or '\r' in value or len(value) > 500)
                definition = {'name': name, 'type': 'longText' if multiline else 'text'}
            fields.append({**definition, 'value': value})
        if fields:
            validate_fields(DEFAULT_SECTIONS[section], fields)
            record['extraFields'] = fields

    return read
