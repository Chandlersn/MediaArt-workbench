"""Validate cost lines and their reusable catalog on save and backup restore."""
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
import unicodedata


CATALOG_TEXT = {
    'id': 100, 'name': 80, 'alias': 120, 'category': 80, 'title': 300,
    'vendor': 120, 'note': 300,
}
CATALOG_FIELDS = {*CATALOG_TEXT, 'kind', 'unit', 'archived', 'learned'}
TALENT_FIELDS = CATALOG_FIELDS | {'chargeUnit', 'rates'}
CHARGE_UNITS = ('天', '场', '小时', '次', '件', '条', '晚', '项')
RATE_FIELDS = {'title', 'category', 'unit', 'chargeUnit'}
BUNDLE_FIELDS = {'id', 'name', 'kind', 'target', 'lines', 'archived'}
FIELDS_BY_KIND = {'人才': TALENT_FIELDS, '费用': CATALOG_FIELDS, '商户': CATALOG_FIELDS, '组合': BUNDLE_FIELDS}
LINE_TEXT = {'title': 300, 'category': 80, 'person': 80, 'personId': 100, 'personLabel': 120}
LINE_FIELDS = {*LINE_TEXT, 'qty', 'times', 'unit', 'chargeUnit', 'qtyBasis', 'timesBasis'}
MAX_AMOUNT = 9999999999


def cents(value):
    if type(value) not in (int, float) or not 0 <= value <= MAX_AMOUNT:
        raise ValueError('金额超出范围')
    amount = Decimal(str(value)) * 100
    if amount != int(amount):
        raise ValueError('金额最多保留两位小数')
    return int(amount)


def _validate_text(row, limits):
    for key, maximum in limits.items():
        value = row.get(key, '')
        if not isinstance(value, str) or len(value) > maximum:
            raise ValueError('成本资料文字无效或过长')


def _role_key(row):
    title = ''.join(unicodedata.normalize('NFKC', row.get('title', '')).split()).lower()
    return title, row.get('chargeUnit', '天')


def _validate_rates(row):
    if row.get('chargeUnit', '天') not in CHARGE_UNITS:
        raise ValueError('计费单位无效')
    rates = row.get('rates', [])
    if not isinstance(rates, list) or len(rates) > 30:
        raise ValueError('附加岗位报价最多 30 条')
    if rates and not row.get('title', '').strip():
        raise ValueError('请先填写主岗位')
    seen = {_role_key(row)}
    for rate in rates:
        if not isinstance(rate, dict) or rate.keys() - RATE_FIELDS:
            raise ValueError('岗位报价格式无效')
        _validate_text(rate, {'title': 80, 'category': 80})
        if not rate.get('title', '').strip() or rate.get('chargeUnit') not in CHARGE_UNITS:
            raise ValueError('请填写岗位名称和计费单位')
        if not cents(rate.get('unit')):
            raise ValueError('岗位单价须大于零')
        key = _role_key(rate)
        if key in seen:
            raise ValueError('同一岗位和计费单位只能设置一个报价')
        seen.add(key)


def _base_cents(detail, kind):
    if 'chargeUnit' in detail and (kind == '报销' or detail['chargeUnit'] not in CHARGE_UNITS):
        raise ValueError('计费单位无效')
    qty, times = detail.get('qty'), detail.get('times')
    if type(qty) is not int or not 1 <= qty <= 100000:
        raise ValueError('数量须为 1 至 100000 的整数')
    # Saved quantities are snapshots. Never reprice posted lines from a live roster.
    if 'qtyBasis' in detail and (kind != '测算' or detail['qtyBasis'] not in ('报名人数', '到场人次', '全项目有效证书')):
        raise ValueError('数量来源无效')
    if type(times) not in (int, float) or not 0.01 <= times <= 100000:
        raise ValueError('次数须在 0.01 至 100000 之间')
    times = Decimal(str(times))
    if 'timesBasis' in detail and (kind == '报销' or detail['timesBasis'] != '项目周期'
                                   or detail.get('chargeUnit', '天') != '天' or times != int(times)):
        raise ValueError('天数来源无效')
    if times != times.quantize(Decimal('0.01')):
        raise ValueError('次数最多保留两位小数')
    # Round once per line to whole cents, before adding any overtime.
    return (cents(detail.get('unit')) * qty * times).to_integral_value(rounding=ROUND_HALF_UP)


def _validate_bundle(row):
    target, lines = row.get('target'), row.get('lines')
    if target not in ('工资', '测算') or not isinstance(lines, list) or not 1 <= len(lines) <= 200:
        raise ValueError('工资或测算组合须包含 1 至 200 条明细')
    for line in lines:
        # Only accept reusable fields. Receipts, payment state and source IDs are project-specific.
        if not isinstance(line, dict) or line.keys() - LINE_FIELDS:
            raise ValueError('组合明细格式无效')
        _validate_text(line, LINE_TEXT)
        if not line.get('title', '').strip() or not line.get('category', '').strip():
            raise ValueError('请填写组合明细的摘要和分类')
        if not 0 < _base_cents(line, target) <= MAX_AMOUNT * 100:
            raise ValueError('组合明细金额须大于零且不超过金额上限')


def validate_catalog(data):
    if not isinstance(data, dict) or set(data) != {'items'} or not isinstance(data['items'], list):
        raise ValueError('成本资料库格式无效')
    identities = set()
    for row in data['items']:
        kind = row.get('kind') if isinstance(row, dict) else None
        if not isinstance(kind, str) or kind not in FIELDS_BY_KIND or row.keys() - FIELDS_BY_KIND[kind]:
            raise ValueError('成本资料类型或字段无效')
        _validate_text(row, CATALOG_TEXT)
        if not row.get('name', '').strip() or not row.get('id', '').strip():
            raise ValueError('成本资料缺少名称或编号')
        if row['id'] in identities:
            raise ValueError('成本资料编号重复')
        identities.add(row['id'])
        if row.get('unit') is not None and not cents(row['unit']):
            raise ValueError('参考单价须大于零')
        if any(key in row and not isinstance(row[key], bool) for key in ('archived', 'learned')):
            raise ValueError('成本资料标记无效')
        if kind == '人才':
            _validate_rates(row)
        elif kind == '组合':
            _validate_bundle(row)


def validate_cost(row, plans, conversions):
    if not isinstance(row, dict):
        raise ValueError('财务记录格式无效')
    if 'costDetail' in row and 'cost_detail' in row:
        raise ValueError('成本明细重复提交')
    detail = row.get('costDetail', row.get('cost_detail'))
    if detail is None:
        if row.get('type') in ('测算', '待结算'):
            raise ValueError('缺少成本明细')
        return
    if not isinstance(detail, dict):
        raise ValueError('成本明细格式无效')
    kind, status = detail.get('kind'), detail.get('status')
    if kind not in ('测算', '报销', '工资') or status not in ('测算', '待核对', '待付款', '已付款'):
        raise ValueError('单据类型或状态无效')
    expected = '测算' if kind == '测算' else '支出' if status == '已付款' else '待结算'
    row_type = '支出' if row.get('type') == 'expense' else row.get('type')
    if row_type != expected or (kind == '测算') != (status == '测算'):
        raise ValueError('付款状态与收支类型不符')
    for key in ('title', 'category', 'date'):
        if not isinstance(row.get(key), str) or not row[key].strip():
            raise ValueError('请填写摘要、分类及日期')
    if date.fromisoformat(row['date']).isoformat() != row['date']:
        raise ValueError('日期无效')
    for key in ('person', 'vendor', 'receipt', 'planId', 'stage', 'submitted', 'occurred', 'memo'):
        if not isinstance(detail.get(key, ''), str) or len(detail.get(key, '')) > 500:
            raise ValueError('明细文字无效或过长')
    # Keep the original label even if the person is later renamed or archived.
    for key, maximum in (('personId', 100), ('personLabel', 120)):
        if not isinstance(detail.get(key, ''), str) or len(detail.get(key, '')) > maximum:
            raise ValueError('人员编号或标识无效')
    for key in ('submitted', 'occurred'):
        if detail.get(key) and date.fromisoformat(detail[key]).isoformat() != detail[key]:
            raise ValueError('明细日期无效')
    if kind != '测算' and not detail.get('person', '').strip():
        raise ValueError('请填写报销人或工资领取人')
    base = _base_cents(detail, kind)
    extra = cents(detail.get('extra'))
    amount = cents(row.get('amount'))
    if (not amount or base + extra != amount
            or (kind != '工资' and extra) or (kind == '报销' and (detail['qty'] != 1 or detail['times'] != 1))):
        raise ValueError('金额与核算明细不符')
    if 'projectId' in row and 'project_id' in row:
        raise ValueError('关联项目重复提交')
    project = row.get('projectId', row.get('project_id'))
    if project is not None and type(project) not in (str, int, float):
        raise ValueError('关联项目格式无效')
    project = str(project) if project is not None else ''
    part = detail.get('part', 1)
    if type(part) is not int or part < 1:
        raise ValueError('分摊序号须为正整数')
    if kind == '测算':
        plans.add((project, str(row.get('id'))))
    if detail.get('planId'):
        key = (project, detail['planId'], part)
        if kind == '测算' or key in conversions:
            raise ValueError('测算不能转为测算或重复使用分摊序号')
        conversions.add(key)
