import assert from 'node:assert/strict'
import { effectScope, ref, nextTick } from 'vue'
import { amount, blank } from '../../src/utils/costs.js'
import { costHistory, projectCounts, projectDays, resolveCost } from '../../src/utils/costInputs.js'
import { conversionTotals, copyLine, draftRecords } from '../../src/utils/costDraft.js'
import { useCostInputs } from '../../src/composables/useCostInputs.js'

const report = {
  participation: {
    registered: 15,
    present: 25,
    stages: [{ name: '复赛', registered: 8, present: 10 }]
  },
  certificates: { active: 7 }
}
const wage = (person, unit, projectId = 'p', category = '劳务费') => ({
  title: '执行',
  category,
  projectId,
  costDetail: { kind: '工资', qty: 1, unit, person }
})
describe('成本草稿的数据传递', () => {
  it('scopes participation by stage, excludes zero and unavailable counts, and never treats project certificates as a stage count', () => {
    assert.deepEqual(projectCounts(report), { 报名人数: 15, 到场人次: 25, 全项目有效证书: 7 })
    assert.deepEqual(projectCounts(report, '复赛'), {
      报名人数: 8,
      到场人次: 10,
      全项目有效证书: 7
    })
    assert.deepEqual(projectCounts(report, '未知'), { 全项目有效证书: 7 })
    assert.deepEqual(projectCounts({ certificates: { active: 0 } }), {})
    assert.deepEqual(projectCounts({ participation: { registered: 100001 } }), {})
    assert.deepEqual(projectCounts(null), {})
  })
  it('counts both end dates without timezone or leap day drift', () => {
    const days = (startDate, endDate) => projectDays({ startDate, endDate })
    assert.equal(days('2024-02-28', '2024-03-01'), 3)
    assert.equal(days('2026-12-29', '2026-12-29'), 1)
    assert.equal(days('2025-02-29', '2025-03-01'), null)
    assert.equal(days('2026-01-02', '2026-01-01'), null)
    assert.equal(projectDays(), null)
  })
  it('keeps an edited snapshot fixed and leaves unavailable live quantities unpriced', () => {
    const draft = {
      ...blank('测算'),
      category: '物料',
      qtyBasis: '报名人数',
      timesBasis: '项目周期',
      qty: '',
      times: '',
      unit: 10
    }
    const snapshot = resolveCost(draft, { report, stage: '复赛', days: 2 })
    assert.equal(amount(snapshot), 16000)
    assert.equal(snapshot.title, '物料')
    assert.deepEqual(resolveCost(snapshot, { days: 5 }), snapshot)
    assert.ok(Number.isNaN(amount(resolveCost(draft, { report, stage: '未知', days: 3 }))))
    assert.equal(draft.qty, '')
  })
  it('applies batch defaults only to empty values and never serializes UI markers', () => {
    const context = { kind: '工资', stage: 'A', person: '甲', unit: 300, category: '执行费' }
    const row = resolveCost(
      {
        ...blank('工资'),
        category: '',
        stage: 'B',
        person: '乙',
        unit: 0,
        extra: 15,
        key: 2,
        fromFilter: ['person'],
        rateSource: { project: 'p', person: '乙' }
      },
      context
    )
    assert.equal(row.category, '执行费')
    assert.equal(row.person, '乙')
    assert.equal(row.stage, 'B')
    assert.equal(amount(row), 1500)
    const [saved] = draftRecords([row], {
      kind: '工资',
      project: 'p',
      date: '2026-01-01',
      stage: null
    })
    for (const key of ['key', 'rateSource', 'fromFilter']) assert.ok(!(key in saved.costDetail))
    assert.equal(amount(resolveCost(blank('工资'), context)), 30000)
  })
  it('keeps ambiguous rates and categories out of suggestions', () => {
    const records = [
      wage('甲', 80),
      wage('甲', 90),
      wage('甲', 90),
      wage('乙', 100, 'p', '主持费'),
      wage('乙', 120, 'b')
    ]
    const h = costHistory(records, 'p')
    assert.equal(h.rates.get('甲'), null)
    assert.equal(h.rates.get('乙'), 100)
    assert.equal(h.categories.get('执行'), null)
    assert.equal(costHistory(records, '').rates.size, 0)
    assert.equal(resolveCost({ ...blank('报销'), title: '执行' }, h).category, '其他')
  })
  it('never suggests the same price across different identities, roles or units', () => {
    const first = wage('甲', 120)
    first.costDetail.personId = 'a'
    const item = { kind: '人才', id: 'a', name: '甲', title: '执行', unit: 120 }
    const different = fields => ({ ...first, costDetail: { ...first.costDetail, ...fields } })
    for (const another of [
      { ...first, title: '摄影' },
      different({ personId: 'b' }),
      different({ chargeUnit: '场' })
    ]) {
      assert.equal(costHistory([first, another], 'p').rates.get('甲'), null)
    }
    const line = { ...blank('工资'), person: '甲' }
    for (const catalog of [
      [item, { ...item, id: 'b' }],
      [{ ...item, archived: true }],
      [{ ...item, name: '改名', archived: true }],
      [{ ...item, rates: [{ title: '主持', chargeUnit: '场', unit: 120 }] }],
      [{ ...item, title: '摄影' }],
      [{ ...item, unit: 130 }]
    ]) {
      assert.equal(costHistory([first], 'p', catalog).rateFor(line), undefined)
    }
    const history = costHistory([first], 'p', [item])
    assert.equal(history.rateFor({ ...line, personId: 'a', title: '执行' }), 120)
    for (const change of [{ personId: 'b' }, { title: '主持' }, { chargeUnit: '场' }])
      assert.equal(history.rateFor({ ...line, ...change }), undefined)
  })
  it('invalidates accepted historical prices on basis changes, keeping manual replacements', async () => {
    const scope = effectScope()
    const old = wage('甲', 90)
    old.costDetail.chargeUnit = '小时'
    old.costDetail.personId = 'a'
    const lines = ref([{ ...blank('工资'), person: '甲', personId: 'a', title: '执行' }])
    const line = lines.value[0]
    const catalog = ref([{ id: 'a', kind: '人才', name: '甲', chargeUnit: '小时' }])
    const view = scope.run(() =>
      useCostInputs(
        '工资',
        ref('p'),
        [],
        () => [old],
        lines,
        ref(''),
        () => catalog.value
      )
    )
    assert.equal(view.suggestedRates.value.length, 0)
    line.chargeUnit = '小时'
    for (const [key, value] of [
      ['personId', 'b'],
      ['chargeUnit', '场'],
      ['title', '摄影']
    ]) {
      const before = line[key]
      view.applyRates()
      assert.equal(line.unit, 90)
      line[key] = value
      await nextTick()
      assert.equal(line.unit, '')
      assert.ok(!line.rateSource)
      line[key] = before
    }
    view.applyRates()
    catalog.value[0].archived = true
    await nextTick()
    assert.equal(line.unit, '')
    assert.equal(view.suggestedRates.value.length, 0)
    catalog.value[0].archived = false
    view.applyRates()
    line.unit = 85
    line.title = '主持'
    await nextTick()
    assert.equal(line.unit, 85)
    assert.ok(!line.rateSource)
    scope.stop()
  })
  it('suspends a shared rate only when unpriced rows have incompatible units', () => {
    const scope = effectScope()
    for (const kind of ['工资', '测算', '报销']) {
      const lines = ref([blank(kind), { ...blank(kind), chargeUnit: '小时' }])
      const view = scope.run(() => useCostInputs(kind, ref(''), [], () => [], lines, ref('')))
      view.shared.value.unit = 120
      assert.equal(view.sharedUnitConflict.value, kind !== '报销')
      if (kind === '报销') continue
      assert.ok(view.resolved.value.every(row => row.unit === ''))
      assert.equal(view.shared.value.unit, 120)
      lines.value[1].unit = 0
      assert.ok(!view.sharedUnitConflict.value)
      assert.deepEqual(
        view.resolved.value.map(row => row.unit),
        [120, 0]
      )
      lines.value.push({ ...blank(kind), timesBasis: '项目周期' })
      assert.equal(view.sharedUnitConflict.value, kind === '测算')
    }
    scope.stop()
  })
  it('invalidates an accepted rate after changing the person or project', async () => {
    const scope = effectScope()
    const project = ref('p'),
      lines = ref([{ ...blank('工资'), person: '甲' }])
    const view = scope.run(() =>
      useCostInputs('工资', project, [], () => [wage('甲', 120), wage('乙', 200)], lines, ref(''))
    )
    view.applyRates()
    assert.equal(lines.value[0].unit, 120)
    lines.value[0].person = '乙'
    await nextTick()
    assert.equal(lines.value[0].unit, '')
    view.applyRates()
    assert.equal(lines.value[0].unit, 200)
    project.value = 'b'
    await nextTick()
    assert.equal(lines.value[0].unit, '')
    scope.stop()
  })
  it('checks budget overruns per source and excludes removed rows', () => {
    const sources = new Map(['a', 'b', 'c'].map(id => [id, { id, amount: 100 }]))
    const allocated = new Map([['a', { sum: 1000 }]])
    const converted = (planId, unit) => ({ ...blank('报销'), planId, unit })
    const result = conversionTotals(
      [converted('a', 50), converted('a', 45), converted('b', 70)],
      sources,
      allocated
    )
    assert.equal(result.planned, 20000)
    assert.equal(result.previously, 1000)
    assert.equal(result.overruns, 1)
    assert.equal(result.balances.get('a'), -500)
  })
  it('keeps unit snapshots when copying or converting work and drops them for lump sums', () => {
    const source = {
      ...wage('甲', 150),
      id: 'plan',
      amount: 600,
      costDetail: { ...blank('测算'), kind: '测算', chargeUnit: '小时', times: 4, unit: 150 }
    }
    assert.equal(copyLine(source, '测算').chargeUnit, '小时')
    assert.equal(copyLine(source, '工资', true).chargeUnit, '小时')
    const partial = copyLine(source, '工资', true, { sum: 22500 })
    assert.equal(partial.times, 2.5)
    assert.equal(partial.unit, 150)
    assert.equal(partial.chargeUnit, '小时')
    assert.equal(amount(partial), 37500)
    assert.equal(partial.planId, source.id)
    const balance = copyLine(source, '工资', true, { sum: 22501 })
    assert.equal(balance.chargeUnit, undefined)
    assert.equal(amount(balance), 37499)
    const claim = copyLine(source, '报销', true, { sum: 22500 })
    assert.equal(amount(claim), 37500)
    assert.equal(claim.chargeUnit, undefined)
    const [saved] = draftRecords([{ ...claim, chargeUnit: '小时' }], {
      kind: '报销',
      allocated: new Map(),
      project: 'p',
      date: '2026-02-22'
    })
    assert.equal(saved.costDetail.chargeUnit, undefined)
    const daily = { ...source, costDetail: { ...source.costDetail, timesBasis: '项目周期' } }
    delete daily.costDetail.chargeUnit
    assert.equal(copyLine(daily, '测算').chargeUnit, '天')
    assert.equal(copyLine(daily, '测算').timesBasis, undefined)
    assert.equal(source.costDetail.chargeUnit, '小时')
  })
})
