"""Project estimate snapshots, validated independently from the current live quantities."""
import csv
from datetime import date, datetime
from decimal import Decimal
from io import StringIO
import re
import unicodedata

from server.database.costs import cents, MAX_AMOUNT


def _require(condition):
    if not condition:
        raise ValueError('项目测算来源、数量或关联不符')


def _integer(value, low=1, high=100000):
    return type(value) is int and low <= value <= high


def _detail(row):
    return row.get('costDetail', row.get('cost_detail')) or {}


def _project(row):
    value = row.get('projectId', row.get('project_id'))
    return '' if value is None else str(value)


def _key(row):
    source = _detail(row).get('estimate')
    if not source:
        return None
    key = (_project(row), source['kind'])
    if source['kind'] == 'supply':
        key += tuple(source[k] for k in ('sourceId', 'name', 'model', 'measure'))
    return key


def validate_estimate(row, seen):
    detail = _detail(row)
    if 'estimate' not in detail:
        return
    e = detail['estimate']
    _require(isinstance(e, dict) and detail['kind'] == '测算' and _project(row).strip())
    base = {'kind', 'initialCents', 'capturedAt', 'sourceVersion'}
    _require(_integer(e.get('initialCents'), 1, MAX_AMOUNT * 100))
    _require(isinstance(e.get('sourceVersion'), str) and re.fullmatch('[0-9a-f]{64}', e['sourceVersion']))
    _require(isinstance(e.get('capturedAt'), str) and len(e['capturedAt']) <= 40)
    datetime.fromisoformat(e['capturedAt'])
    if e.get('kind') == 'meal':
        _require(e.keys() == base | {'staffBasis', 'staff', 'daysBasis', 'days', 'meals'})
        _require(e['staffBasis'] in ('payroll', 'manual') and e['daysBasis'] in ('project', 'manual'))
        _require(all(_integer(e[k]) for k in ('staff', 'days', 'meals')))
        _require(detail['qty'] == e['staff'] and detail['times'] == e['days'] * e['meals'])
    elif e.get('kind') == 'certificate':
        _require(e.keys() == base | {'active', 'withdrawn', 'reprints'})
        _require(all(_integer(e[k], 0, 10**9) for k in ('active', 'withdrawn', 'reprints')))
        _require(detail['qty'] == e['active'] + e['reprints'] and detail['times'] == 1)
    else:
        _require(e.get('kind') == 'supply' and
                 e.keys() == base | {'sourceId', 'sourceTitle', 'name', 'model', 'measure', 'quantity'})
        for key, limit in [('sourceId', 500), ('sourceTitle', 500), ('name', 200), ('model', 200), ('measure', 24)]:
            _require(isinstance(e[key], str) and len(e[key]) <= limit)
        _require(e['sourceId'].strip() and e['name'].strip())
        _require(detail['qty'] == 1 and type(e['quantity']) in (int, float) and detail['times'] == e['quantity'])
    key = _key(row)
    _require(key not in seen)
    seen.add(key)


def _quantities(text):
    # Canonical and legacy CSV headers accepted by supplySheet.js. Prices and notes are never used.
    aliases = {'name': ('物料名称', '物品名称', '物资名称', '设备名称', '材料名称', '名称', '物料', '品名'),
               'model': ('规格型号', '型号规格', '规格', '型号'), 'measure': ('单位', '计量单位'),
               'qty': ('数量', '需求数量', '采购数量', '用量')}
    rows = csv.reader(StringIO(text.lstrip('\ufeff'), newline=''), skipinitialspace=True)
    header = next((r for r in rows if any(c.strip() for c in r)), [])
    labels = [re.sub(r'\s+|\(元\)|/元', '', unicodedata.normalize('NFKC', s)) for s in header]
    indexes = {key: next((i for i, s in enumerate(labels) if s in names), None) for key, names in aliases.items()}
    _require(indexes['name'] is not None)
    result = {}
    for row in rows:
        fields = {k: row[i].strip() if i is not None and i < len(row) else '' for k, i in indexes.items()}
        key = (fields['name'], fields['model'], fields['measure'])
        if not fields['name'] or (not fields['model'] and fields['name'] in ('合计', '已报价合计', '总计', '小计')):
            continue
        qty = fields['qty'] if indexes['qty'] is not None and indexes['qty'] < len(row) else '1'
        _require(re.fullmatch(r'[0-9]{1,10}(?:\.[0-9]{1,2})?', qty) and 0 < Decimal(qty) <= 1000000)
        result[key] = result.get(key, 0) + Decimal(qty)
    return result


def _check_source(e, sources, original, lists, quantities):
    project = sources['projectId']
    _require(e['sourceVersion'] == sources['sourceVersion'])
    if e['kind'] == 'meal':
        if e['daysBasis'] == 'project':
            start, end = (date.fromisoformat(sources[k]) for k in ('startDate', 'endDate'))
            _require((end - start).days + 1 == e['days'])
        if e['staffBasis'] == 'payroll':
            staff = set()
            for row in original:
                d = _detail(row)
                if _project(row) == project and d.get('kind') == '工资':
                    _require(d.get('personId', '').strip() and d['qty'] == 1)
                    staff.add(d['personId'])
            _require(len(staff) == e['staff'])
    elif e['kind'] == 'certificate':
        _require(all(e[k] == sources['certificates'][k] for k in ('active', 'withdrawn')))
    else:
        sid = e['sourceId']
        _require(sid in lists and lists[sid]['title'] == e['sourceTitle'])
        if sid not in quantities:
            quantities[sid] = _quantities(lists[sid]['fields']['items'])
        key = (e['name'], e['model'], e['measure'])
        _require(quantities[sid].get(key) == Decimal(str(e['quantity'])))


def check_estimate_changes(original, candidate, sources):
    """Ordinary finance saves can convert or delete plans, but cannot rewrite automatic inputs."""
    before = {str(r['id']): r for r in original}
    converted = {_detail(r).get('planId') for r in original}
    lists = {r['id']: r for r in (sources.get('supplies') or [])} if sources else {}
    quantities = {}
    count = 0
    for row in candidate:
        rid = str(row['id'])
        old = before.pop(rid, None)
        key = _key(row)
        previous = _key(old) if old else None
        if not sources and not (key or previous):
            continue
        # New client-side rows omit these nullable columns until their first reload.
        if old == row or (old and old == {'orgId': None, 'note': None, **row}):
            continue
        _require(sources and key and key[0] == sources['projectId'] and rid not in converted)
        _require(not old or previous == key)
        e = _detail(row)['estimate']
        initial = _detail(old)['estimate']['initialCents'] if old else cents(row['amount'])
        _require(e['initialCents'] == initial)
        _check_source(e, sources, original, lists, quantities)
        count += 1
    if sources:
        _require(not before and 0 < count <= 1000)
