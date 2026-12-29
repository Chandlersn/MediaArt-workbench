# -*- coding: utf-8 -*-
"""全局搜索的全文索引（FTS5）。

## 为什么要索引

原实现每次搜索都把 `projects/players/organizations/finances` 整表读进内存
（`get_all()`），再逐条做子串匹配。数据量涨了会明显变慢 —— 而且每次搜索都要
反序列化 JSON 字段。改为 FTS5 索引后，搜索走索引，不再全表加载。

## 中文分词方案：按字切分 + phrase 查询

FTS5 自带的分词器对中文都不够用（均已实测）：

- `unicode61`（默认）：不切分中文，整串当一个 token。
- `trigram`：要求查询至少 3 个字符 —— **「张三」「展演」这类 2 字词恒为 0 结果**。

所以这里把文本**按字符切开**再入库（`张三` → `张 三`），
查询时用 phrase 语法（`"张 三"` 表示「张」紧跟「三」）。
这样等价于子串匹配（与原 `_match` 的 `in` 语义一致），
且**任意长度的查询都能走索引**，不需要回退 LIKE。

## 索引新鲜度

业务表的变更在同一事务中标记关联模块，覆盖快照、批量导入和打印留痕。
单行编辑同步更新已就绪的选手和证书索引，其余在模块下次搜索时刷新。用独立 rowid 区间使 FTS5 能直接定位指定模块。
"""

import json
from urllib.parse import quote, urlencode
from typing import Any, Dict, Iterator, List, Optional, Tuple

from server.database import libraries

# 索引覆盖的模块（顺序即前端展示顺序）
MODULE_ORDER = ('projects', 'players', 'organizations', 'certificates',
                'finances', 'knowledge', 'printLogs')

INDEXED_REV_KEY = 'searchIndexedRev'
# 改动索引格式、内容或 MODULE_ORDER 后递增，使旧库按需重建。
INDEX_VERSION = 8
MODULE_SPAN = 1 << 40


def _rows(conn, sql: str, params: Tuple = ()) -> Iterator[Dict[str, Any]]:
    cursor = conn.execute(sql, params)
    cols = [d[0] for d in cursor.description]
    for row in cursor:
        yield dict(zip(cols, row))


def _json(value: Any, fallback: Any) -> Any:
    if not value:
        return fallback
    if isinstance(value, (dict, list)):
        return value
    try:
        parsed = json.loads(value)
        return parsed if isinstance(parsed, type(fallback)) else fallback
    except (ValueError, TypeError):
        return fallback


def split_chars(text: Any) -> str:
    """把文本按字符切开，供 unicode61 做 phrase 查询。

    中文没有词间空格，unicode61 不会切分；这里手工插空格，
    让每个字符成为独立 token，phrase 查询即可实现子串匹配。
    """
    if text is None:
        return ''
    return ' '.join(ch for ch in str(text) if not ch.isspace())


def build_phrase_query(q: str) -> Optional[str]:
    """把用户输入转成 FTS5 phrase 查询。

    `张三` → `"张 三"`，表示「张」紧跟「三」，即子串匹配。
    返回 None 表示查询为空（调用方应直接返回空结果）。
    """
    chars = [ch for ch in str(q or '') if not ch.isspace() and ch != '"']
    if not chars:
        return None
    return '"' + ' '.join(chars) + '"'


def _date_of(item: Dict[str, Any]) -> str:
    for key in ('created_at', 'updated_at', 'start_date', 'date'):
        value = item.get(key)
        if value:
            return str(value)[:10]
    return ''


def _parse_print_refs(raw: Any):
    """旧字符串只有编号，不能推断它来自当前证书批次。"""
    values = _json(raw, [])
    if not isinstance(values, list):
        return
    for value in values:
        number = value.get('certNumber') if isinstance(value, dict) else value
        session = value.get('sessionId') if isinstance(value, dict) else None
        if isinstance(number, (str, int)) and str(number).strip():
            yield str(number), None if session is None else str(session or 'legacy-import')


def _join_text(*parts: Any) -> str:
    """把若干可搜索字段拼成一段文本（跳过 None 与非字符串容器）。"""
    out: List[str] = []
    for part in parts:
        if part is None:
            continue
        if isinstance(part, (list, tuple, set)):
            out.extend(str(x) for x in part if x is not None)
        elif isinstance(part, dict):
            out.extend(str(v) for v in part.values() if isinstance(v, (str, int, float)))
        else:
            out.append(str(part))
    return ' '.join(x for x in out if x)


# ---------- 索引构建 ----------

def _player_rows(conn, player_id=None):
    # 与业务表的 rowid 对齐，可直接定位单条 FTS 记录，删除造成的空洞也不影响映射。
    sql = """SELECT p.rowid, p.id, p.name, p.category, p.phone, p.note, p.stage,
                    p.created_at, p.updated_at, pr.name project, o.name organization
             FROM players p LEFT JOIN projects pr ON pr.id = p.project_id
             LEFT JOIN organizations o ON o.id = p.org_id"""
    if player_id is not None:
        sql += ' WHERE p.id = ?'
    start, end = _bounds('players')
    for p in _rows(conn, sql, (player_id,) if player_id is not None else ()):
        rowid = start + p['rowid']
        if not start <= rowid <= end:
            raise ValueError('选手行号超出搜索索引区间')
        category = p['category'] or ''
        body = _join_text(p['name'], category, p['phone'], p['note'], p['stage'])
        yield (rowid, str(p['id']), 'players', p['name'] or '(未命名)', category, category,
               _join_text(p['project'], p['organization']), _date_of(p),
               f"/players/{p['id']}", split_chars(body))


def _certificate_rows(conn, key=None):
    sql = 'SELECT rowid, * FROM certificates'
    if key is not None:
        sql += ' WHERE cert_number=? AND session_id=?'
    start, end = _bounds('certificates')
    for c in _rows(conn, sql, key or ()):
        rowid = start + c['rowid']
        if not start <= rowid <= end:
            raise ValueError('证书行号超出搜索索引区间')
        title = c.get('player_name') or '(未命名)'
        sub = ' '.join(x for x in (c.get('award'), c.get('cert_round')) if x)
        number = c['cert_number']
        session = c.get('session_id') or 'legacy-import'
        identity = json.dumps([number, session], ensure_ascii=False, separators=(',', ':'))
        route = '/certificates?' + urlencode({'sessionId': session, 'certNumber': number})
        yield (rowid, identity, 'certificates', title, sub,
            c.get('award') or '', c.get('org_name') or '',
            _date_of(c), route,
            split_chars(_join_text(c.get('player_name'), c.get('award'), c.get('work_name'),
                       c.get('cert_number'), c.get('cert_round'), c.get('group_name'),
                       c.get('category'), c.get('level'), c.get('project_name'),
                       c.get('instructor'), c.get('org_name'), c.get('receiving_org'),
                       c.get('language'), c.get('promotion'))))


def _build_docs(conn, module: str) -> Iterator[Tuple]:
    if module == 'players':
        yield from _player_rows(conn)
    elif module == 'certificates':
        yield from _certificate_rows(conn)
    else:
        for i, doc in enumerate(_module_docs(conn, module), _bounds(module)[0]):
            yield (i, *doc)


def _module_docs(conn, module: str) -> Iterator[Tuple]:
    """流式构建单个模块的文档，保留同编号不同批次的证书。"""
    def doc(doc_id, title, sub, category, entity_names, doc_date, route, searchable):
        return (str(doc_id or ''), module, title or '', sub or '', category or '',
                entity_names or '', doc_date or '', route or '', split_chars(searchable))

    if module == 'projects':
        for p in _rows(conn, 'SELECT * FROM projects'):
            yield doc(p.get('id'), p.get('name') or '(未命名)',
                p.get('type') or '', p.get('type') or '', p.get('name') or '',
                _date_of(p), f"/projects/{p.get('id')}",
                _join_text(p.get('name'), p.get('type'), p.get('manager'), p.get('description')))

    if module == 'organizations':
        for o in _rows(conn, 'SELECT * FROM organizations'):
            yield doc(o.get('id'), o.get('name') or '(未命名)',
                o.get('type') or '', o.get('type') or '', o.get('name') or '',
                _date_of(o), f"/organizations/{o.get('id')}",
                _join_text(o.get('name'), o.get('type'), o.get('contact'),
                           o.get('phone'), o.get('note')))

    if module == 'finances':
        for f in _rows(conn, 'SELECT * FROM finances'):
            yield doc(f.get('id'), f.get('title') or '(无摘要)',
                f"{f.get('type') or ''} {f.get('category') or ''}".strip(),
                f.get('type') or f.get('category') or '', '',
                _date_of(f), '/finance',
                _join_text(f.get('title'), f.get('category'), f.get('note'), f.get('type')))

    if module == 'knowledge':
        definitions = {lib['id']: lib for lib in libraries.definitions(conn) or []}
        for k in _rows(conn, 'SELECT * FROM knowledge'):
            library = definitions.get(k.get('type'), {})
            category = library.get('name', '历史资料')
            linked = _join_text([item.get('name') for item in _json(k.get('links'), [])
                                 if isinstance(item, dict)])
            route = '/libraries/records/' + quote(str(k['id']), safe='')
            yield doc(k.get('id'), k.get('title') or '(未命名)',
                category, category, linked, _date_of(k), route,
                _join_text(category, library.get('group'), k.get('title'), k.get('description'), k.get('author'), linked,
                           _json(k.get('tags'), []), _json(k.get('fields'), {})))

    if module == 'printLogs':
        if not conn.execute('SELECT 1 FROM print_logs LIMIT 1').fetchone():
            return
        cert_names = {}
        for number, session, player in conn.execute('SELECT cert_number, session_id, player_name FROM certificates'):
            cert_names.setdefault(number, {})[session or 'legacy-import'] = player
        for log in _rows(conn, 'SELECT id, title, item_count, printed_at, doc_type, ref_ids FROM print_logs'):
            refs, names = [], []
            ambiguous = False
            for number, session in _parse_print_refs(log.get('ref_ids')):
                refs.append(number)
                if log['doc_type'] != 'certificate':
                    continue
                matches = cert_names.get(number, {})
                if session is None and len(matches) > 1:
                    ambiguous = True
                    continue
                name = matches.get(session) if session is not None else next(iter(matches.values()), None)
                if name:
                    names.append(name)
            printed_at = str(log.get('printed_at') or '')
            yield doc(log.get('id'), log.get('title') or '(打印批次)',
                f"{log.get('item_count') or 0} 份 · {printed_at[:16]}" + (' · 同号证书批次不明' if ambiguous else ''),
                log.get('doc_type') or '', ' '.join(names),
                printed_at[:10], '/archive',
                _join_text(log.get('title'), names, refs, printed_at))


def install_triggers(conn):
    """只用固定表名和模块名。触发器与表一起持久化，批量写入只留一个标记。"""
    related = {'projects': 'players', 'organizations': 'players', 'certificates': 'printLogs'}
    for module in MODULE_ORDER:
        table = 'print_logs' if module == 'printLogs' else module
        targets = [module]
        if module in related:
            targets.append(related[module])
        values = ', '.join(f"('{target}')" for target in targets)
        for action in ('INSERT', 'UPDATE', 'DELETE'):
            conn.execute(f"""
                CREATE TRIGGER IF NOT EXISTS search_{table}_{action}
                AFTER {action} ON {table}
                BEGIN
                    INSERT OR IGNORE INTO search_dirty (module) VALUES {values};
                END
            """)


def _bounds(module):
    start = (MODULE_ORDER.index(module) + 1) * MODULE_SPAN
    return start, start + MODULE_SPAN - 1


def _version_ok(conn):
    row = conn.execute('SELECT value FROM settings WHERE key = ?', (INDEXED_REV_KEY,)).fetchone()
    return row and row[0] == str(INDEX_VERSION)


def _dirty(conn, targets):
    return set(targets).intersection(row[0] for row in conn.execute('SELECT module FROM search_dirty'))


_INSERT_DOC = ('INSERT INTO search_index (rowid, doc_id, module, display_title, display_sub, '
               'category, entity_names, doc_date, route, body) VALUES (?,?,?,?,?,?,?,?,?,?)')


def player_index_ready(conn):
    """在同一写事务的 UPDATE 之前调用，保护项目改名等未消费的重建标记。"""
    return _version_ok(conn) and not _dirty(conn, ('players',))


def certificate_index_ready(conn):
    return _version_ok(conn) and not _dirty(conn, ('certificates',))


def _refresh_row(conn, module, row, inserting=False):
    """Only clear the trigger marker if this was the only pending change and its row matches."""
    if row is None:
        return
    existing = conn.execute('SELECT doc_id FROM search_index WHERE rowid = ?', (row[0],)).fetchone()
    if inserting:
        if existing:
            return
    else:
        if not existing or existing[0] != row[1]:
            return
        conn.execute('DELETE FROM search_index WHERE rowid = ?', (row[0],))
    conn.execute(_INSERT_DOC, row)
    conn.execute('DELETE FROM search_dirty WHERE module = ?', (module,))


def refresh_player(conn, player_id, inserting=False):
    _refresh_row(conn, 'players', next(_player_rows(conn, player_id), None), inserting)


def refresh_certificate(conn, number, session):
    # The independent printLogs marker is intentionally preserved.
    _refresh_row(conn, 'certificates', next(_certificate_rows(conn, (number, session)), None))


def ensure_fresh(conn, targets=MODULE_ORDER):
    """在调用方写事务内重查标记，更新失败时必须由调用方整批回滚。"""
    if not _version_ok(conn):
        conn.execute('DELETE FROM search_index')
        conn.executemany('INSERT OR IGNORE INTO search_dirty (module) VALUES (?)',
                         [(module,) for module in MODULE_ORDER])
        conn.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
                     (INDEXED_REV_KEY, str(INDEX_VERSION)))
    dirty = _dirty(conn, targets)
    for module in dirty:
        start, end = _bounds(module)
        conn.execute('DELETE FROM search_index WHERE rowid BETWEEN ? AND ?', (start, end))
        conn.executemany(_INSERT_DOC, _build_docs(conn, module))
        conn.execute('DELETE FROM search_dirty WHERE module = ?', (module,))
    return bool(dirty)


def search(db, targets, q, type_filter='', entity='', date_from='', date_to='', limit=50):
    """先在各模块内筛选再限量。热查询只读，版本检查与结果处于同一快照。"""
    if not targets:
        return []
    conditions = ['rowid BETWEEN ? AND ?']
    params = []
    if q:
        phrase = build_phrase_query(q)
        if not phrase:
            return []
        conditions.append('search_index MATCH ?')
        params.append(phrase)
    if type_filter:
        conditions.append('unicode_lower(category) = ?')
        params.append(type_filter)
    if entity:
        conditions.append('instr(unicode_lower(entity_names), ?) > 0')
        params.append(entity)
    # 日期未知的历史数据仍展示。
    if date_from:
        conditions.append("(doc_date = '' OR doc_date >= ?)")
        params.append(date_from)
    if date_to:
        conditions.append("(doc_date = '' OR doc_date <= ?)")
        params.append(date_to)
    sql = ('SELECT doc_id, module, display_title, display_sub, category, route '
           'FROM search_index WHERE ' + ' AND '.join(conditions) + ' ORDER BY rowid LIMIT ?')

    def query(conn):
        if type_filter or entity:
            conn.create_function('unicode_lower', 1, str.lower)
        return [row for module in MODULE_ORDER if module in targets
                for row in _rows(conn, sql, (*_bounds(module), *params, limit))]

    with db.transaction() as conn:
        if _version_ok(conn) and not _dirty(conn, targets):
            return query(conn)
    with db.transaction(immediate=True) as conn:
        ensure_fresh(conn, targets)
        return query(conn)
