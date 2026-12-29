import assert from 'node:assert/strict'
import { ref } from 'vue'
import { amount, blank, byPerson } from '../../src/utils/costs.js'
import { catalogOptions, captureCatalog, mergeCatalog } from '../../src/utils/costCatalog.js'
import { pickCost, releasePick, pickSharedPerson } from '../../src/utils/costPick.js'
import { rankCosts } from '../../src/utils/costSearch.js'
import { resolveCost } from '../../src/utils/costInputs.js'
import { useCostQueue } from '../../src/composables/useCostQueue.js'
import { draftRecords, copyLine } from '../../src/utils/costDraft.js'

const wage = (person, unit, projectId = 'P') => ({
  projectId,
  id: projectId + person,
  type: '待结算',
  amount: unit + 10,
  category: '执行费',
  title: '舞台执行',
  costDetail: {
    kind: '工资',
    status: '待核对',
    person,
    unit,
    qty: 1,
    times: 1,
    extra: 10,
    receipt: '凭证',
    memo: '当日备注'
  }
})
const person = {
  id: 'host',
  kind: '人才',
  name: '林悦',
  title: '主持',
  alias: 'A组',
  category: '主持费',
  unit: 500,
  note: '内部说明'
}
const fee = {
  id: 'lights',
  kind: '费用',
  name: '灯光',
  category: '设备费',
  title: '灯光租用',
  alias: '舞美',
  vendor: '演示商户',
  unit: 800
}
const options = catalogOptions([person, fee], [], 'P', '工资')

describe('人才与费用库', () => {
  it('captures only reusable fields, keeps source rates independent of extras and ignores income', () => {
    const rows = [wage('甲', 240), wage('甲', 240, 'Q'), { type: '收入', category: '门票' }]
    const stored = captureCatalog([], rows)
    assert.equal(stored.length, 2)
    const entry = stored.find(i => i.kind === '人才')
    assert.deepEqual(entry, {
      id: entry.id,
      kind: '人才',
      name: '甲',
      category: '执行费',
      title: '舞台执行',
      unit: 240,
      learned: true
    })
    assert.equal(captureCatalog(stored, rows), stored)
    const mixed = mergeCatalog(stored, [...rows, wage('甲', 300, 'R')])
    assert.equal(mixed.find(i => i.kind === '人才').unit, undefined)
    assert.equal(mergeCatalog(stored, []).find(i => i.kind === '人才').unit, 240)
  })
  it('ranks local matches first at equal relevance and supports partial role keywords', () => {
    const rows = [wage('林甲', 100, 'elsewhere'), wage('林乙', 110)]
    const { people } = catalogOptions(mergeCatalog([], rows), rows, 'P', '工资')
    assert.equal(rankCosts(people, '林')[0].label, '林乙')
    assert.equal(rankCosts(people, '舞执')[0].label, '林乙')
    assert.equal(rankCosts(people, '林甲')[0].label, '林甲')
  })
  it('drops supplied fields when switching people but retains overrides and does not leak draft links', () => {
    const line = blank('工资')
    pickCost(line, 'person', options.people[0], '工资')
    assert.equal(line.unit, 500)
    assert.equal(line.category, '主持费')
    assert.equal(line.personLabel, 'A组')
    const [row] = draftRecords([line], {
      kind: '工资',
      project: 'P',
      stage: null,
      date: '2026-01-01'
    })
    assert.equal(row.costDetail.personId, 'host')
    assert.ok(!row.costDetail.supplied && !row.costDetail.note)
    assert.equal(copyLine(row, '工资').personId, 'host')
    releasePick(line, 'unit')
    line.unit = 610
    releasePick(line, 'person')
    assert.equal(line.unit, 610)
    assert.equal(line.title, '工资')
    assert.equal(line.category, '劳务费')
    assert.equal(line.personId, undefined)
  })
  it('allows estimates to use a reference rate but never fills paid amounts, receipts or an existing category', () => {
    const estimate = blank('测算')
    const option = options.fees[0]
    pickCost(estimate, 'category', option, '测算')
    assert.equal(estimate.unit, 800)
    const claim = { ...blank('报销'), category: '物料费' }
    pickCost(claim, 'title', option, '报销')
    assert.equal(claim.unit, '')
    assert.equal(claim.receipt, '')
    assert.equal(claim.category, '物料费')
    assert.equal(claim.vendor, fee.vendor)
    const manual = { ...blank('工资'), unit: 350, title: '会务' }
    pickCost(manual, 'person', options.people[0], '工资')
    assert.equal(manual.unit, 350)
    assert.equal(manual.title, '会务')
  })
  it('replaces a suggested estimate price across category and title picks in either direction', () => {
    const meal = { id: 'meal', kind: '费用', name: '工作餐', category: '餐饮费', unit: 35 }
    const water = { ...meal, id: 'water', name: '饮用水', unit: 2 }
    const { fees, titles } = catalogOptions([meal, water, fee], [], 'P', '测算')
    const line = { ...blank('测算'), qty: 20 }
    pickCost(line, 'category', fees[0], '测算')
    assert.equal(amount(line), 70000)
    line.title = '饮用'
    releasePick(line, 'title')
    assert.equal(line.unit, '')
    pickCost(line, 'title', titles[1], '测算')
    assert.equal(line.title, '饮用水')
    assert.equal(amount(line), 4000)
    pickCost(line, 'category', fees[2], '测算')
    assert.equal(line.title, fee.title)
    assert.equal(line.category, fee.category)
    assert.equal(line.unit, fee.unit)
    pickCost(line, 'title', titles[0], '测算')
    assert.equal(line.category, meal.category)
    assert.equal(amount(line), 70000)
    pickCost(line, 'category', { label: '无报价' }, '测算')
    assert.equal(line.unit, '')
  })
  it('retains hand-entered labels and prices, even when a typed price matches the old quote', () => {
    const line = { ...blank('测算'), category: '自填分类' }
    pickCost(line, 'title', options.titles[0], '测算')
    assert.equal(line.category, '自填分类')
    assert.equal(line.unit, 800)
    releasePick(line, 'unit')
    const other = { ...fee, id: 'sound', title: '音响', unit: 250 }
    const { fees, titles } = catalogOptions([other], [], 'P', '测算')
    pickCost(line, 'category', fees[0], '测算')
    assert.equal(line.title, '音响')
    assert.equal(line.unit, 800)
    line.unit = 300
    pickCost(line, 'title', titles[0], '测算')
    assert.equal(line.unit, 300)
    assert.ok(!line.supplied?.unit)
  })
  it('uses the selected shared identity only for empty rows and distinguishes identical names', async () => {
    const shared = {}
    pickSharedPerson(shared, options.people[0])
    const first = resolveCost(blank('报销'), shared)
    const second = resolveCost(
      { ...blank('报销'), person: '林悦', personId: 'second', personLabel: 'B组' },
      shared
    )
    assert.equal(first.personId, 'host')
    assert.equal(second.personId, 'second')
    const rows = [first, second].map((line, i) => ({
      id: String(i),
      date: '2026-01-01',
      projectId: 'P',
      amount: 40,
      costDetail: { ...line, status: '待核对', kind: '报销' }
    }))
    const groups = byPerson(rows)
    assert.equal(groups.length, 2)
    const q = useCostQueue(ref(rows), ref(''))
    await q.focusGroup(
      { person: groups[1].person, identity: groups[1].identity, kind: '报销' },
      '待核对'
    )
    assert.deepEqual(
      q.selected.value.map(r => r.id),
      ['1']
    )
    assert.deepEqual(q.defaults.value, { person: '林悦', personId: 'second', personLabel: 'B组' })
  })
  it('keeps archived records out of history suggestions and avoids recreating a managed expense', () => {
    const rows = [{ type: '支出', title: fee.title, category: fee.category }, wage('林悦', 250)]
    const disabled = [
      { ...fee, archived: true },
      { ...person, archived: true }
    ]
    const library = mergeCatalog(disabled, rows)
    const { people, titles } = catalogOptions(library, rows, 'P', '报销')
    assert.equal(people.length, 0)
    assert.equal(rankCosts(titles, '灯光').length, 0)
    assert.equal(captureCatalog([fee], [rows[0]]).length, 1)
    assert.equal(mergeCatalog([fee], [rows[0]]).length, 1)
  })
})
