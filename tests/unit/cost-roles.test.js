import assert from 'node:assert/strict'
import { blank, amount } from '../../src/utils/costs.js'
import {
  catalogOptions,
  captureCatalog,
  mergeCatalog,
  rateError
} from '../../src/utils/costCatalog.js'
import { pickCost, releasePick } from '../../src/utils/costPick.js'
import { rankCosts } from '../../src/utils/costSearch.js'

const crew = {
  id: 'a',
  name: '张三',
  kind: '人才',
  alias: '工作室 A',
  title: '摄影师',
  unit: 800,
  category: '摄影服务',
  rates: [
    { title: '摄影师', chargeUnit: '小时', unit: 150 },
    { title: '后期剪辑', chargeUnit: '条', unit: 300, category: '视频制作' }
  ]
}
const second = {
  id: 'b',
  name: '张三',
  kind: '人才',
  alias: '工作室 B',
  title: '主持人',
  unit: 500,
  chargeUnit: '场'
}
const oldWage = (chargeUnit, unit, personId = 'a') => ({
  title: '摄影师',
  category: '摄影服务',
  projectId: 'festival',
  type: '待结算',
  costDetail: { person: '张三', personId, kind: '工资', qty: 1, times: 1, unit, chargeUnit }
})

describe('人才岗位和报价', () => {
  it('uses distinct menu keys for roles but one immutable person identity', () => {
    const people = [crew, second]
    const menus = catalogOptions(people, [], 'festival', '工资')
    assert.equal(menus.identities.length, 2)
    assert.equal(menus.people.length, 4)
    assert.equal(new Set(menus.people.map(option => option.id)).size, 4)
    assert.deepEqual(
      rankCosts(menus.people, '张三').map(o => o.item.id),
      ['a', 'a', 'a', 'b']
    )
    const edit = rankCosts(menus.people, '后剪')
    assert.equal(edit.length, 1)
    assert.match(edit[0].detail, /后期剪辑.*300.00.*条/)
    const slide = blank('工资')
    pickCost(slide, 'person', edit[0], '工资')
    assert.equal(slide.chargeUnit, '条')
    assert.equal(slide.personId, 'a')
    assert.equal(slide.category, '视频制作')
    assert.equal(slide.personLabel, '工作室 A')
    assert.equal(slide.title, '后期剪辑')
    assert.equal(amount({ ...slide, times: 2 }), 60000)
    pickCost(slide, 'person', rankCosts(menus.people, '摄影师 小时')[0], '工资')
    assert.equal(slide.personId, 'a')
    assert.equal(slide.category, '摄影服务')
    assert.equal(slide.title, '摄影师')
    assert.equal(slide.unit, 150)
    assert.equal(slide.chargeUnit, '小时')
    slide.person = ''
    releasePick(slide, 'person')
    assert.deepEqual(slide, blank('工资'))
    assert.equal(crew.unit, 800)
    assert.equal(crew.rates[0].category, undefined)
  })
  it('ranks the previously selected local job and never conflates names or disabled identities', () => {
    const original = oldWage('小时', 180)
    const team = mergeCatalog([crew, second, { ...crew, id: 'c', archived: true }], [original])
    const ranked = rankCosts(catalogOptions(team, [original], 'festival', '测算').people, '张三')
    assert.equal(ranked.length, 4)
    assert.equal(ranked[0].item.id, 'a')
    assert.equal(ranked[0].item.chargeUnit, '小时')
    assert.equal(ranked[0].item.unit, 150)
    assert.equal(original.costDetail.unit, 180)
    assert.equal(rankCosts(ranked, '主持人')[0].item.id, 'b')
    const elsewhere = catalogOptions(team, [original], 'other', '工资')
    assert.match(elsewhere.people[0].detail, /800.00.*天/)
    assert.ok(elsewhere.people.every(opt => !opt.detail.includes('本项目')))
  })
  it('lists a person once in reimbursements and never suggests role prices for claims', () => {
    const list = catalogOptions([crew], [], '', '报销').people
    assert.equal(list.length, 1)
    assert.equal(rankCosts(list, '后期剪辑')[0].item.id, 'a')
    assert.ok(!list[0].detail.includes('¥'))
    const row = blank('报销')
    pickCost(row, 'person', list[0], '报销')
    assert.equal(row.unit, '')
    assert.ok(!row.chargeUnit)
    assert.equal(row.personLabel, '工作室 A')
  })
  it('avoids cross-role, mismatched period, manual and shared rate overrides', () => {
    const options = catalogOptions([crew], [], '', '工资').people
    const hour = rankCosts(options, '小时')[0]
    for (const initial of [
      { title: '现场执行' },
      { chargeUnit: '场' },
      { timesBasis: '项目周期' },
      { unit: 430 }
    ]) {
      const row = { ...blank('工资'), ...initial }
      pickCost(row, 'person', hour, '工资')
      assert.equal(row.unit, initial.unit ?? '')
      assert.equal(row.chargeUnit, initial.chargeUnit ?? blank('工资').chargeUnit)
    }
    const row = blank('工资')
    pickCost(row, 'person', hour, '工资', { unit: 180 })
    assert.equal(row.unit, '')
    assert.equal(row.chargeUnit, blank('工资').chargeUnit)
    pickCost(row, 'person', hour, '工资')
    releasePick(row, 'chargeUnit')
    row.chargeUnit = '场'
    assert.equal(row.unit, '')
    releasePick(row, 'person')
    assert.equal(row.chargeUnit, '场')
  })
  it('keeps old single-rate profiles valid and rejects invalid or duplicate rates', () => {
    assert.equal(rateError(crew), '')
    assert.equal(rateError({ ...crew, unit: null }), '')
    assert.equal(rateError({ name: '张三', kind: '人才' }), '')
    assert.match(rateError({ ...crew, title: '' }), /主岗位/)
    const rate = crew.rates[0]
    const check = options => rateError({ ...crew, rates: [{ ...rate, ...options }] })
    assert.match(check({ title: '摄影 师', chargeUnit: '天' }), /重复/)
    assert.match(check({ title: '超'.repeat(81) }), /80/)
    assert.match(check({ category: '超'.repeat(81) }), /80/)
    assert.match(check({ chargeUnit: '年' }), /计费单位/)
    assert.match(rateError({ ...crew, rates: Array(31).fill(rate) }), /30/)
    for (const unit of [0, -1, '', 300.01 + 0.001]) assert.match(check({ unit }), /单价/)
  })
  it('does not reuse amounts from mixed historical units', () => {
    const old = [oldWage('小时', 150)]
    const stored = captureCatalog([], old)
    const learned = stored.find(i => i.kind === '人才')
    assert.equal(learned.chargeUnit, '小时')
    const merged = mergeCatalog(stored, [...old, oldWage(undefined, 150)])
    assert.equal(merged.find(i => i.kind === '人才').unit, undefined)
    assert.equal(catalogOptions([{ ...learned, archived: true }], old, '', '工资').people.length, 0)
  })
  it('does not promote personal or non-default estimates to generic fee rates', () => {
    const price = line =>
      captureCatalog(
        [],
        [
          {
            type: '测算',
            category: '视频制作',
            title: '后期剪辑',
            costDetail: { kind: '测算', unit: 300, ...line }
          }
        ]
      ).find(item => item.kind === '费用').unit
    assert.equal(price({ person: crew.name, personId: crew.id }), undefined)
    assert.equal(price({ chargeUnit: '条' }), undefined)
    assert.equal(price({ timesBasis: '项目周期' }), undefined)
    assert.equal(price({}), 300)
  })
})
