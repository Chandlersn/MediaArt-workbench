import assert from 'node:assert/strict'
import { amount, blank } from '../../src/utils/costs.js'
import { resolveCost } from '../../src/utils/costInputs.js'
import { findKit, makeKit, previewKit } from '../../src/utils/costKits.js'

const wage = {
  ...blank('工资'),
  title: '摄影',
  person: '陈安',
  personId: 'one',
  personLabel: '甲组',
  unit: 120,
  chargeUnit: '场',
  times: 3
}
const person = {
  id: 'one',
  kind: '人才',
  name: '陈安',
  alias: '甲组',
  title: '主持',
  unit: 500,
  chargeUnit: '天',
  rates: [{ title: '摄影', unit: 120, chargeUnit: '场' }]
}
const meal = {
  ...blank('测算'),
  title: '工作餐',
  category: '餐饮费',
  unit: 18.5,
  qty: 30,
  times: 3,
  qtyBasis: '报名人数',
  timesBasis: '项目周期'
}
describe('常用组合', () => {
  it('stores only reusable fields and keeps wages separate from overtime and payment records', () => {
    const draft = {
      ...wage,
      extra: 50,
      id: 'sensitive',
      stage: '复赛',
      personId: 'one',
      receipt: 'receipt',
      memo: 'memo',
      available: 'test',
      submitted: '2026-12-27',
      projectId: 'project',
      status: '已付款',
      part: 2,
      planId: 'source',
      vendor: 'store'
    }
    const kit = makeKit('工资', '  演出人员  ', [draft])
    assert.equal(kit.name, '演出人员')
    assert.deepEqual(kit.lines, [
      {
        title: '摄影',
        category: '劳务费',
        person: '陈安',
        personId: 'one',
        personLabel: '甲组',
        unit: 120,
        qty: 1,
        times: 3,
        chargeUnit: '场'
      }
    ])
    const [{ row, warning }] = previewKit(kit, '工资', [person], [])
    assert.equal(warning, '')
    assert.equal(row.receipt, '')
    assert.equal(row.extra, 0)
    assert.equal(amount(row), 36000)
    row.unit = 1
    assert.equal(kit.lines[0].unit, 120)
    assert.equal(draft.extra, 50)
  })
  it('accepts an unnamed position and transfers wages to estimates without copying a project', () => {
    const team = makeKit('工资', '执行团队', [wage, { ...wage, person: '' }])
    const [member, vacancy] = previewKit(team, '测算', [person], [])
    assert.equal(member.row.personId, 'one')
    assert.equal(vacancy.row.person, '')
    assert.ok(!vacancy.row.personId && !vacancy.row.personLabel)
    assert.deepEqual(previewKit(team, '报销', [], []), [])
    assert.deepEqual(previewKit({ ...team, archived: true }, '测算', [], []), [])
    assert.deepEqual(previewKit(makeKit('测算', '物料', [meal]), '工资', [], []), [])
  })
  it('refreshes project counts and days on reuse, retaining only manual quantities', () => {
    const kit = makeKit('测算', '物料', [
      meal,
      { ...blank('测算'), title: '水', category: '餐饮费', unit: 2, qty: 8, times: 1 }
    ])
    const [first, second] = previewKit(kit, '测算', [], [])
    assert.equal(first.row.qty, '')
    assert.equal(first.row.times, '')
    assert.ok(!amount(resolveCost(first.row, {})))
    const report = { participation: { registered: 18, stages: [{ name: '汇演', registered: 4 }] } }
    const resolved = resolveCost(first.row, { stage: '汇演', days: 2, report })
    assert.equal(amount(resolved), 14800)
    assert.equal(amount(resolveCost(second.row, { days: 2, report })), 1600)
    assert.equal(kit.lines[0].qty, 30)
    assert.equal(kit.lines[0].times, 3)
    assert.ok(previewKit(kit, '测算', [], [resolved])[0].duplicate)
  })
  it('keeps a default day rate when a team is added to a per-use estimate', () => {
    const line = { ...wage, chargeUnit: '', title: '主持', unit: 500 }
    const team = makeKit('工资', '主持团队', [line])
    const [item] = previewKit(team, '测算', [person], [line])
    assert.equal(item.row.chargeUnit, '天')
    assert.equal(item.warning, '')
    assert.equal(item.duplicate, false)
    assert.equal(previewKit(team, '测算', [person], [item.row])[0].duplicate, true)
  })
  it('clears retired, renamed or ambiguous payees without falling back to someone with the same name', () => {
    const team = makeKit('工资', '团队', [wage])
    const other = { ...person, id: 'two', alias: '乙组' }
    for (const catalog of [
      [{ ...person, archived: true }, other],
      [other],
      [{ ...person, name: '更名' }],
      [{ ...person, alias: '调组' }]
    ]) {
      const [{ row, warning }] = previewKit(team, '工资', catalog, [])
      assert.equal(row.person, '')
      assert.ok(!row.personId && !row.personLabel)
      assert.match(warning, /重新选人/)
    }
    const manual = makeKit('工资', '无编号', [{ ...wage, personId: '', personLabel: '' }])
    assert.equal(previewKit(manual, '工资', [person, other], [])[0].row.person, '')
    assert.equal(previewKit(team, '工资', [person, other], [])[0].row.personId, 'one')
  })
  it('warns on changed prices and preserves historical rates for each role and charge unit', () => {
    const team = makeKit('工资', '团队', [wage])
    const changed = { ...person, rates: [{ title: '摄影', chargeUnit: '场', unit: 160 }] }
    const [{ row, warning }] = previewKit(team, '工资', [changed], [])
    assert.equal(row.unit, wage.unit)
    assert.match(warning, /报价已变/)
    assert.match(previewKit(team, '工资', [{ ...person, rates: [] }], [])[0].warning, /岗位或单位/)
    const fee = { kind: '费用', name: '工作餐', category: '餐饮费', unit: 25 }
    const cost = makeKit('测算', '餐', [meal])
    const [item] = previewKit(cost, '测算', [fee], [])
    assert.equal(item.row.unit, 18.5)
    assert.match(item.warning, /报价已变/)
  })
  it('flags retired costs separately from duplicates without changing saved prices or unassigned jobs', () => {
    const retired = { kind: '费用', name: '工作餐', category: '餐饮费', archived: true }
    const current = { ...retired, archived: false, unit: 25 }
    const kit = makeKit('测算', '餐', [meal, { ...meal, title: '饮用水' }])
    const [food, drink] = previewKit(kit, '测算', [retired], [])
    assert.equal(food.archivedFee, true)
    assert.equal(food.duplicate, false)
    assert.match(food.warning, /费用已停用/)
    assert.equal(food.row.unit, meal.unit)
    assert.equal(drink.warning, '')
    const [ambiguous] = previewKit(kit, '测算', [retired, current], [meal])
    assert.equal(ambiguous.archivedFee, true)
    assert.equal(ambiguous.duplicate, true)
    assert.match(ambiguous.warning, /同名已停用/)
    const [restored] = previewKit(kit, '测算', [current], [])
    assert.ok(!restored.archivedFee)
    assert.match(restored.warning, /报价已变/)
    const job = makeKit('工资', '人员', [
      { ...wage, person: '', title: '工作餐', category: '餐饮费' }
    ])
    assert.equal(previewKit(job, '测算', [retired], [])[0].warning, '')
  })
  it('compares names only within a kind and uses the same ID for an explicit update', () => {
    const team = makeKit('工资', 'A 组', [wage])
    const plan = makeKit('测算', 'Ａ组', [meal])
    assert.equal(findKit([team, plan], '工资', 'a组'), team)
    assert.equal(findKit([team, plan], '测算', 'a组'), plan)
    const revised = makeKit('工资', 'Ａ组', [{ ...wage, unit: 150 }], team)
    assert.equal(team.id, revised.id)
    assert.equal(team.lines[0].unit, 120)
    assert.equal(revised.lines[0].unit, 150)
    assert.throws(() => makeKit('工资', 'A组', [wage], plan))
    assert.throws(() => makeKit('工资', 'A组', [wage], { ...team, archived: true }))
  })
  it('flags duplicates across and within kits and keeps different jobs and people distinct', () => {
    const team = makeKit('工资', '现场', [
      wage,
      wage,
      { ...wage, personId: 'two', personLabel: '乙组' },
      { ...wage, title: '主持' }
    ])
    const catalog = [person, { ...person, id: 'two', alias: '乙组' }]
    assert.equal(previewKit(team, '工资', [person], [{ ...wage, personId: '' }])[0].duplicate, true)
    assert.deepEqual(
      previewKit(team, '工资', catalog, []).map(i => i.duplicate),
      [false, true, false, false]
    )
    assert.deepEqual(
      previewKit(team, '工资', catalog, [wage]).map(i => i.duplicate),
      [true, true, false, false]
    )
  })
  it('rejects invalid names, unsupported targets, invalid pricing and incomplete source data', () => {
    for (const name of ['  ', 'a'.repeat(81)]) assert.throws(() => makeKit('工资', name, [wage]))
    assert.throws(() => makeKit('报销', '报名', [wage]))
    assert.throws(() => makeKit('测算', '预算', []))
    assert.equal(makeKit('工资', '团队', Array(200).fill(wage)).lines.length, 200)
    assert.throws(() => makeKit('工资', '团队', Array(201).fill(wage)))
    for (const field of [
      { unit: 0, extra: 150 },
      { unit: 1.005 },
      { qty: 0 },
      { times: 0.051 },
      { qtyBasis: '报名人数' },
      { chargeUnit: '未知' },
      { title: '' },
      { timesBasis: '项目周期' },
      { person: '甲'.repeat(81) }
    ])
      assert.throws(() => makeKit('工资', '团队', [wage, { ...wage, ...field }]), /第 2 项/)
    assert.throws(() => makeKit('测算', '餐', [{ ...meal, qty: '' }]))
  })
})
