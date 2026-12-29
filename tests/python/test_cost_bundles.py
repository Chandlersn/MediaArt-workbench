"""Save, restore and reject invalid reusable rates and cost bundles through the API."""
from test_business_workflow import workflow_api
from test_costs import cost


RATE = dict(title='摄影', category='劳务费', unit=120.05, chargeUnit='小时')
PERSON = dict(id='p', kind='人才', name='示例甲', title='摄影', unit=800,
              rates=[RATE, dict(title='剪辑', unit=300, chargeUnit='条')])
LINE = dict(title='摄影', category='劳务费', qty=1, times=1.5, unit=120.05, chargeUnit='小时')
TEAM = dict(id='team', name='制作组', kind='组合', target='工资', lines=[
    dict(LINE, person='示例甲', personId='p', personLabel='甲组'),
    dict(title='现场执行', category='劳务费', qty=2, times=3, unit=200, timesBasis='项目周期'),
])
SUPPLIES = dict(id='materials', name='物料', kind='组合', target='测算', archived=False, lines=[
    dict(title='手册', category='宣传费', qty=10, times=1, unit=12, chargeUnit='件', qtyBasis='报名人数'),
    dict(title='餐饮', category='餐饮费', qty=10, times=3, unit=18, chargeUnit='天',
         qtyBasis='到场人次', timesBasis='项目周期'),
])


def test_roles_and_bundles_restore_without_repricing_old_or_new_transactions(workflow_api):
    api = workflow_api
    legacy = dict(id='old', name='示例乙', kind='人才', unit=100)
    old_wage = cost('old', '工资', '待核对')
    wage = cost('w', '工资', '已付款', personId='p', person='示例甲', chargeUnit='小时',
                times=1.5, unit=120.05, extra=1, amount=181.08)
    estimate = cost('e', '测算', '测算', chargeUnit='项')
    lines = [old_wage, wage, estimate]
    catalog = {'items': [legacy, PERSON, TEAM, SUPPLIES]}
    api.save(projects=[{'id': 'show', 'name': '模拟项目'}], costCatalog=catalog, finances=lines)
    original = api.snapshot()
    assert original['costCatalog'] == catalog
    assert {row['id']: row['costDetail'] for row in original['finances']} == {
        row['id']: row['costDetail'] for row in lines}
    backup = api.json('/api/data/backup', 'POST', {})['backup_name']
    api.save(costCatalog={'items': [legacy, dict(PERSON, rates=[]), dict(TEAM, archived=True)]})
    assert api.snapshot()['finances'] == original['finances']
    api.json('/api/data/restore', 'POST', {'backup_name': backup})
    restored = api.snapshot()
    assert restored['costCatalog'] == catalog
    # The ledger order is not part of the backup format.
    def ledger(snapshot):
        return {r['id']: (r['projectId'], r['date'], r['amount'], r['type'], r['costDetail'])
                for r in snapshot['finances']}
    assert ledger(restored) == ledger(original)


def test_role_keys_and_rate_limits_are_checked_before_saving(workflow_api):
    api = workflow_api
    units = ('天', '场', '小时', '次', '件', '条', '晚', '项')
    rates = [dict(RATE, title='岗位' + str(n), chargeUnit=units[n % len(units)]) for n in range(30)]
    # A primary role can lack a fixed rate. Older entries use the per-day default.
    api.save(costCatalog={'items': [dict(PERSON, unit=None, rates=rates)]})
    before = api.snapshot()
    bad = [
        dict(PERSON, title='  '), dict(PERSON, rates=None), dict(PERSON, rates={}),
        dict(PERSON, chargeUnit='年'), dict(PERSON, rates=rates + [RATE]),
        dict(PERSON, rates=[dict(RATE, chargeUnit='天')]),
        dict(PERSON, rates=[RATE, dict(RATE, title=' 摄 影 ')]),
        dict(PERSON, title='ＶＪ', rates=[dict(RATE, title='vj', chargeUnit='天')]),
        dict(PERSON, kind='费用'), dict(PERSON, kind='商户', rates=[]),
        dict(PERSON, rates=[None]), dict(PERSON, rates=[{'title':'主持', 'unit':50}]),
    ]
    for changes in (dict(title=''), dict(title='甲'*81), dict(category='甲'*81), dict(category=1),
                    dict(chargeUnit=[]), dict(chargeUnit=''), dict(unit=0), dict(unit=0.001),
                    dict(unit=True), dict(unit=10**10), dict(unit=None), dict(receipt='X')):
        bad.append(dict(PERSON, rates=[{**RATE, **changes}]))
    for row in bad:
        api.json('/api/data/save', 'POST', {
            '_snapshot': True, '_revisions': before['_revisions'], 'costCatalog': {'items': [row]},
            'finances': [{'id': 'new', 'type': '支出', 'amount': 5}],
        }, status=400)
    assert api.snapshot()['_revisions'] == before['_revisions']


def test_bundle_bounds_and_strict_field_list_apply_to_import(workflow_api):
    api = workflow_api
    api.save(costCatalog={'items': [dict(TEAM, lines=[LINE] * 200)]})
    before = api.snapshot()
    bad = [dict(TEAM, lines=[]), dict(TEAM, lines=[LINE] * 201), dict(TEAM, lines=None),
           dict(TEAM, lines=[None]), dict(TEAM, target='报销'), dict(TEAM, alias='不允许'),
           dict(TEAM, archived=1), dict(TEAM, learned=True), dict(TEAM, unit=10)]
    changes = [
        dict(title=' '), dict(category=''), dict(title='甲'*301), dict(category='甲'*81),
        dict(person='甲'*81), dict(personId='甲'*101), dict(personLabel='甲'*121),
        dict(chargeUnit='月'), dict(chargeUnit=None), dict(qty=True), dict(qty=1.5),
        dict(qty=100001), dict(qtyBasis='报名人数'), dict(times=100001), dict(times=1.001),
        dict(times=0), dict(times=1, timesBasis='项目周期'), dict(timesBasis='项目周期', chargeUnit='天'),
        dict(unit=0), dict(unit=0.001), dict(unit=0.01, times=0.01), dict(unit=9999999999, qty=2),
    ]
    changes.extend({key: '原项目'} for key in (
        'receipt', 'status', 'projectId', 'planId', 'part', 'extra', 'vendor', 'memo', 'stage', 'date', 'amount'))
    bad.extend(dict(TEAM, lines=[{**LINE, **change}]) for change in changes)
    for row in bad:
        api.json('/api/data/import', 'POST', {'data': {'costCatalog': {'items': [row]}}}, status=400)
    assert api.snapshot()['_revisions'] == before['_revisions']


def test_invalid_charge_units_do_not_modify_the_ledger(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '模拟项目'}], finances=[cost('w', '工资', '待核对')])
    before = api.snapshot()
    for row in (cost('i', '报销', '待核对', chargeUnit='天'),
                cost('i', '工资', '待核对', chargeUnit=[]),
                cost('i', '测算', '测算', chargeUnit='年'),
                cost('i', '测算', '测算', chargeUnit='次', timesBasis='项目周期')):
        api.json('/api/data/save', 'POST', {
            '_snapshot': True, '_revisions': before['_revisions'], 'finances': [row]
        }, status=400)
    assert api.snapshot()['finances'] == before['finances']
