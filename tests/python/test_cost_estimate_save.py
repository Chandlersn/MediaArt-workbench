"""Verify automatic estimate writes through the authenticated snapshot API."""
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP
from importlib import import_module

from test_business_workflow import workflow_api
from test_cost_sources import LIBRARY, PATH, QUERY, supply
from test_costs import cost
from test_project_report import report


SAVE = '/api/data/save'
SHOW = dict(id='show', name='展演', startDate='2027-01-01', endDate='2027-01-03')
OTHER = dict(id='other', name='另一项目')
CERTS = [dict(projectId='show', sessionId='a', certNumber='1'),
         dict(projectId='show', sessionId='b', certNumber='1'),
         dict(projectId='show', sessionId='a', certNumber='2', award='退赛'),
         dict(projectId='other', sessionId='a', certNumber='3')]


def materials(meters):
    # A legacy price must not set the quantity. Combine matching rows only.
    items = ('物料名称,规格型号,单位,数量,单价\n彩带,红色,米,1.25,888\n'
             f'彩带,红色,米,{meters},888\n彩带,蓝色,米,8,888\n彩带,红色,卷,9,888')
    return dict(libraries=[LIBRARY], lib_supply_lists=[supply('list', items=items)])


def staff(start, stop):
    return [cost(f'w{i}', '工资', '待核对', personId=f'person{i}') for i in range(start, stop)]


def setup_project(api):
    wages = staff(0, 20)
    wages.append(cost('second-role', '工资', '待付款', personId='person0'))
    wages.append(dict(cost('foreign', '工资', '待付款', personId='other'), projectId='other'))
    api.save(projects=[SHOW, OTHER], finances=wages, certificates=CERTS, knowledge=materials('2.5'))
    return api.json(PATH, query=QUERY)


def estimate(source, kind, *, initial=None, **values):
    if kind == 'meal':
        info = dict(staffBasis='payroll', staff=20, daysBasis='project', days=3, meals=2)
        info.update(values)
        qty, times, unit = info['staff'], info['days'] * info['meals'], 35
    elif kind == 'certificate':
        info = dict(**source['certificates'], reprints=1)
        info.update(values)
        qty, times, unit = info['active'] + info['reprints'], 1, 2.50
    else:
        info = dict(sourceId='list', sourceTitle='物料list', name='彩带', model='红色', measure='米', quantity=3.75)
        info.update(values)
        qty, times, unit = 1, info['quantity'], 1.02
    value = int((Decimal(str(times)) * qty * Decimal(str(unit)) * 100).quantize(1, rounding=ROUND_HALF_UP))
    detail = dict(kind=kind, sourceVersion=source['sourceVersion'], capturedAt=source['generatedAt'],
                  initialCents=value if initial is None else initial, **info)
    return cost(kind, '测算', '测算', qty=qty, times=times, unit=unit, amount=value / 100,
                person='', estimate=detail)


def proposal(api, source, *changes):
    snapshot = api.snapshot()
    by_id = {r['id']: r for r in snapshot['finances']}
    for row in changes:
        by_id[row['id']] = {**by_id.get(row['id'], {}), **row}
    return {'_snapshot': True, '_revisions': {'finances': snapshot['_revisions']['finances']},
            'finances': list(by_id.values()),
            '_costEstimate': {**QUERY, 'sourceVersion': source['sourceVersion']}}


def plans(api):
    return {row['id']: row for row in api.snapshot()['finances'] if row['type'] == '测算'}


def test_updates_three_sources_once_and_keeps_first_estimate_and_actuals(workflow_api):
    api = workflow_api
    source = setup_project(api)
    api.json(SAVE, 'POST', proposal(api, source, *(estimate(source, k) for k in ('meal', 'certificate', 'supply'))))
    first = plans(api)
    assert {k: r['amount'] for k, r in first.items()} == {'meal': 4200, 'certificate': 7.50, 'supply': 3.83}
    assert report(api)['finance']['count'] == 0
    api.save(finances=api.snapshot()['finances'] + staff(20, 25), knowledge=materials('3.5'),
             certificates=CERTS + [dict(projectId='show', sessionId='a', certNumber='4')])
    fresh = api.json(PATH, query=QUERY)
    update = proposal(api, fresh, estimate(fresh, 'meal', initial=420000, staff=25),
                      estimate(fresh, 'certificate', initial=750),
                      estimate(fresh, 'supply', initial=383, quantity=4.75))
    assert plans(api) == first
    api.json(SAVE, 'POST', update)
    api.json(SAVE, 'POST', update, status=409)
    after = plans(api)
    assert {k: r['amount'] for k, r in after.items()} == {'meal': 5250, 'certificate': 10, 'supply': 4.85}
    assert after['meal']['amount'] - first['meal']['amount'] == 1050
    assert {k: r['costDetail']['estimate']['initialCents'] for k, r in after.items()} == {
        'meal': 420000, 'certificate': 750, 'supply': 383}
    assert report(api)['finance']['count'] == 0


def test_stale_business_source_or_payroll_revision_rejects_the_entire_request(workflow_api):
    api = workflow_api
    source = setup_project(api)
    payload = proposal(api, source, estimate(source, 'meal'), estimate(source, 'supply'))
    api.save(knowledge=materials('7.5'))
    api.json(SAVE, 'POST', payload, status=409)
    fresh = api.json(PATH, query=QUERY)
    payload = proposal(api, fresh, estimate(fresh, 'meal'), estimate(fresh, 'certificate'))
    api.save(finances=api.snapshot()['finances'] + staff(20, 21))
    assert api.json(PATH, query=QUERY)['sourceVersion'] == fresh['sourceVersion']
    api.json(SAVE, 'POST', payload, status=409)
    assert not plans(api)
    assert any(row['id'] == 'w20' for row in api.snapshot()['finances'])


def test_hidden_materials_cannot_be_replayed_but_other_estimates_remain_available(workflow_api, monkeypatch):
    api = workflow_api
    original = setup_project(api)
    pending = proposal(api, original, estimate(original, 'supply'))
    module = import_module('server.resources.cost_sources')
    monkeypatch.setattr(module, 'has_permission', lambda role, name, action: name != 'knowledge')
    api.json(SAVE, 'POST', pending, status=409)
    current = api.json(PATH, query=QUERY)
    assert current['supplies'] is None
    api.json(SAVE, 'POST', proposal(api, current, estimate(current, 'supply')), status=400)
    api.json(SAVE, 'POST', proposal(api, current, estimate(current, 'meal')))
    assert set(plans(api)) == {'meal'}


def test_invalid_quantities_and_mixed_commands_do_not_write_even_valid_lines(workflow_api):
    api = workflow_api
    source = setup_project(api)
    before = api.snapshot()['finances']
    meal = estimate(source, 'meal')
    for invalid in (
        estimate(source, 'meal', staff=21),  # two roles held by one person
        estimate(source, 'meal', days=2), estimate(source, 'meal', initial=1),
        estimate(source, 'certificate', active=3), estimate(source, 'certificate', withdrawn=0),
        estimate(source, 'certificate', reprints=-1),
        estimate(source, 'supply', quantity=1.25), estimate(source, 'supply', measure='卷'),
        estimate(source, 'supply', sourceId='missing'), dict(meal, projectId='other'),
        cost('extra', '报销', '已付款'),
    ):
        other = 'supply' if invalid['id'] == 'meal' else 'meal'
        api.json(SAVE, 'POST', proposal(api, source, invalid, estimate(source, other)), status=400)
    duplicate = proposal(api, source, meal, dict(meal, id='again'))
    api.json(SAVE, 'POST', duplicate, status=400)
    deleted = proposal(api, source, meal)
    deleted['finances'] = [r for r in deleted['finances'] if r['id'] != 'foreign']
    api.json(SAVE, 'POST', deleted, status=400)
    valid = proposal(api, source, meal)
    for patch in ({'_costEstimate': {}}, {'_costEstimate': None}, {'costCatalog': []}, {'knowledge': {}}):
        api.json(SAVE, 'POST', {**valid, **patch}, status=400)
    del valid['_costEstimate']
    api.json(SAVE, 'POST', valid, status=400)
    assert api.snapshot()['finances'] == before


def test_locked_estimate_cannot_be_rewritten_and_history_survives_source_changes(workflow_api):
    api = workflow_api
    source = setup_project(api)
    api.json(SAVE, 'POST', proposal(api, source, estimate(source, 'meal')))
    history = plans(api)['meal']
    changed = estimate(source, 'meal', meals=1, initial=420000)
    bypass = proposal(api, source, changed)
    del bypass['_costEstimate']
    api.json(SAVE, 'POST', bypass, status=400)
    removed = deepcopy(bypass)
    for row in removed['finances']:
        if row['id'] == 'meal':
            del row['costDetail']['estimate']
    api.json(SAVE, 'POST', removed, status=400)
    api.json(SAVE, 'POST', proposal(api, source, estimate(source, 'meal', meals=1)), status=400)
    claim = cost('claim', '报销', '已付款', planId='meal')
    api.save(finances=api.snapshot()['finances'] + [claim])
    api.json(SAVE, 'POST', proposal(api, source, changed), status=400)
    assert plans(api)['meal'] == history
    assert report(api)['finance']['expense'] == 1010
    backup = api.json('/api/data/export')['data']['finances']
    api.save(projects=[dict(SHOW, endDate='2027-01-10'), OTHER], finances=[])
    api.json('/api/data/import', 'POST', {'data': {'finances': backup}})
    assert plans(api)['meal']['costDetail'] == history['costDetail']
    assert report(api)['finance']['expense'] == 1010


def test_missing_or_ambiguous_payroll_requires_explicit_manual_basis(workflow_api):
    api = workflow_api
    api.save(projects=[dict(SHOW, startDate='')], finances=[cost('w', '工资', '待付款')])
    source = api.json(PATH, query=QUERY)
    api.json(SAVE, 'POST', proposal(api, source, estimate(source, 'meal', daysBasis='manual')), status=400)
    api.json(SAVE, 'POST', proposal(api, source, estimate(source, 'meal', staffBasis='manual')), status=400)
    manual = estimate(source, 'meal', staffBasis='manual', daysBasis='manual')
    api.json(SAVE, 'POST', proposal(api, source, manual))
    assert plans(api)['meal']['amount'] == 4200


def test_legacy_supply_header_and_missing_trailing_quantity_match_the_sheet(workflow_api):
    api = workflow_api
    items = '\ufeff"物料名称", "规格", "单位", "用量"\n彩带, 红色, 米\n彩带, 红色, 米, 2.75'
    data = dict(libraries=[LIBRARY], lib_supply_lists=[supply('list', items=items)])
    api.save(projects=[SHOW], knowledge=data)
    source = api.json(PATH, query=QUERY)
    api.json(SAVE, 'POST', proposal(api, source, estimate(source, 'supply')))
    assert plans(api)['supply']['amount'] == 3.83
    data['lib_supply_lists'][0]['fields']['items'] = items.replace('米\n', '米,\n')
    api.save(knowledge=data)
    fresh = api.json(PATH, query=QUERY)
    api.json(SAVE, 'POST', proposal(api, fresh, estimate(fresh, 'supply')), status=400)
