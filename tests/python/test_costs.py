from test_business_workflow import workflow_api
from test_project_report import report


def cost(identity, kind, status, *, amount=10.1, **changes):
    detail = dict(kind=kind, status=status, qty=1, times=1, unit=10.1, extra=0, person='测试甲')
    detail.update(changes)
    return dict(id=identity, projectId='show', title='活动费用', category='劳务费', date='2026-01-10',
                amount=amount, costDetail=detail,
                type='测算' if kind == '测算' else '支出' if status == '已付款' else '待结算')


def test_costs_cash_basis_restore_and_reversal(workflow_api):
    api = workflow_api
    plan = cost('p', '测算', '测算')
    pending = cost('a', '工资', '待付款', planId='p', unit=5, times=2, extra=0.1)
    paid = cost('a', '工资', '已付款', planId='p', unit=5, times=2, extra=0.1)
    legacy = dict(id='direct', type='支出', amount=2.33, projectId='show')
    api.save(projects=[{'id':'show','name':'模拟项目'}], finances=[plan,pending,legacy])
    assert report(api)['finance']['expense'] == 233
    assert report(api)['finance']['invalid'] == 0
    saved = api.json('/api/data/export')['data']
    api.save(finances=[plan,paid,legacy])
    assert report(api)['finance']['expense'] == 1243
    api.json('/api/data/import','POST',{'data': saved})
    assert report(api)['finance']['expense'] == 233
    assert next(f for f in api.snapshot()['finances'] if f['id']=='a')['costDetail'] == pending['costDetail']


def test_costs_reject_duplicate_conversions_invalid_lines_and_stale_updates(workflow_api):
    api = workflow_api
    plan = cost('p', '测算', '测算')
    claim = cost('c', '报销', '待核对', planId='p')
    api.save(projects=[{'id':'show','name':'模拟项目'}], finances=[plan])
    version = api.snapshot()['_revisions']
    def save(rows,status):
        api.json('/api/data/save','POST',{'finances': rows, '_snapshot': True, '_revisions': version},status=status)
    for rows in ([claim], [plan,claim,{**claim,'id':'b'}], [plan,{**claim,'amount':22}],
                 [plan,{**claim,'type':'支出'}], [cost('x','工资','待核对',times=-1)],
                 [cost('x','工资','待核对',unit=10.101)], [cost('x','工资','待核对',person='')]):
        save(rows,400)
        assert api.snapshot()['_revisions']['finances'] == version['finances']
    api.save(finances=[plan,claim])
    save([plan],409)
    assert len(api.snapshot()['finances']) == 2


def test_project_basis_is_a_snapshot_and_never_replaces_amount_validation(workflow_api):
    api = workflow_api
    estimate = cost('p', '测算', '测算', qtyBasis='报名人数', qty=12, timesBasis='项目周期',
                    times=2, unit=0.25, amount=6, stage='复赛')
    api.save(projects=[{'id': 'show', 'name': '演出'}], finances=[estimate])
    snapshot = api.snapshot()
    assert snapshot['finances'][0]['costDetail'] == estimate['costDetail']
    for invalid in (cost('i','报销','待核对',qtyBasis='到场人次'),
                    cost('i','测算','测算',qtyBasis='未知'),
                    cost('i','测算','测算',timesBasis='项目周期', times=0.5, amount=5.05),
                    {**estimate, 'amount': 6.01}):
        api.json('/api/data/save', 'POST', {'_snapshot': True, '_revisions': snapshot['_revisions'],
                                           'finances': [invalid]}, status=400)
    assert api.snapshot()['finances'] == snapshot['finances']


def test_split_plan_and_fractional_wages_round_once_and_restore(workflow_api):
    api = workflow_api
    plan = cost('p', '测算', '测算')
    # Existing conversions have no part field and keep the first slot.
    claim = cost('a', '报销', '待付款', planId='p')
    # 3 people x half a day x 1 cent = 1.5 cents, plus 1 cent overtime.
    wage = cost('b', '工资', '已付款', planId='p', part=2, qty=3, times=0.5,
                unit=0.01, extra=0.01, amount=0.03, memo='记' * 500)
    day = cost('d', '工资', '待核对', planId='p', part=3, qty=2, times=0.01, unit=1, amount=0.02)
    # An overrun is advisory. The source row can follow the conversions in a backup.
    api.save(projects=[{'id': 'show', 'name': '模拟项目'}], finances=[claim, wage, day, plan])
    saved = api.json('/api/data/export')['data']
    api.save(finances=[])
    api.json('/api/data/import', 'POST', {'data': saved})
    rows = {r['id']: r for r in api.snapshot()['finances']}
    assert rows['b']['costDetail'] == wage['costDetail']
    assert rows['d']['costDetail'] == day['costDetail']
    assert 'part' not in rows['a']['costDetail']
    assert report(api)['finance']['expense'] == 3


def test_bad_split_or_fractional_inputs_do_not_change_existing_rows(workflow_api):
    api = workflow_api
    plan = cost('p', '测算', '测算')
    claim = cost('a', '报销', '待付款', planId='p')
    part = cost('b', '工资', '待核对', planId='p', part=2)
    api.save(projects=[{'id': 'show', 'name': '模拟项目'}, {'id': 'other', 'name': '另一项目'}],
             finances=[plan, claim, part])
    saved = api.snapshot()
    for row in [
        cost('c', '工资', '待核对', planId='p', part=1),
        cost('c', '报销', '待付款', planId='p', part=2),
        cost('c', '测算', '测算', planId='p', part=3),
        {**cost('c', '工资', '待核对', planId='p', part=3), 'projectId': 'other'},
        cost('c', '报销', '待核对', qty=2, times=0.5),
        cost('c', '工资', '待付款', qty=3, unit=0.01, times=0.5, amount=0.01),
        cost('c', '工资', '待付款', qty=3, unit=0.01, times=0.5, amount=0.03),
        cost('c', '测算', '测算', qty=0.5, times=2),
        cost('c', '测算', '测算', qty=100001, unit=1, amount=100001),
        cost('c', '测算', '测算', times=0.001, unit=100, amount=0.1),
        cost('c', '测算', '测算', times=1.001, unit=100, amount=100.1),
        cost('c', '测算', '测算', times=100001, unit=1, amount=100001),
        cost('c', '测算', '测算', times=True),
        cost('c', '工资', '待核对', memo='字' * 501),
        cost('c', '工资', '待核对', memo=[]),
        {'id': 'c', 'type': '支出', 'costDetail': []},
        None,
        *(cost('c', '工资', '待核对', planId='p', part=value)
          for value in (False, 0, -1, 1.5, '3', None)),
    ]:
        api.json('/api/data/save', 'POST', {
            '_snapshot': True, '_revisions': saved['_revisions'], 'finances': [plan, claim, part, row]
        }, status=400)
    assert api.snapshot()['finances'] == saved['finances']


def test_legacy_cash_aliases_and_paid_costs_share_report_totals(workflow_api):
    api = workflow_api
    paid = cost('w', '工资', '已付款')
    api.save(projects=[{'id': 'show', 'name': '模拟项目'}], finances=[
        {'id': 'a', 'projectId': 'show', 'type': 'income', 'amount': 20.21},
        {'id': 'b', 'projectId': 'show', 'type': 'expense', 'amount': 1.005, 'costDetail': None},
        {**paid, 'type': 'expense'},
    ])
    result = report(api)['finance']
    assert result['income'] == 2021 and result['expense'] == 1111
    assert result['count'] == 3 and result['invalid'] == 0
