import assert from 'node:assert/strict'
import { mealDraft, resolveMeal } from '../../src/utils/mealEstimates.js'
import { amount } from '../../src/utils/costs.js'

const project = { id: 'p', startDate: '2027-01-01', endDate: '2027-01-03' }
const wage = (personId, patch) => ({
  projectId: 'p',
  costDetail: { kind: '工资', status: '待核对', person: '同名', personId, qty: 1, ...patch }
})
const quote = () => ({ ...mealDraft(), unit: 35 })
const total = ({ staff, days, meals, unit }) =>
  amount({ qty: staff, times: days * meals, unit, extra: 0 })

describe('工作餐自动测算', () => {
  it('以本项目工资为准，同人多岗只算一次，同名不同编号分开', () => {
    const rows = [
      wage('a'),
      wage('a', { status: '已付款', chargeUnit: '条', times: 7 }),
      wage('b', { status: '待付款' }),
      wage('c', { status: '已付款' }),
      wage('d', { kind: '测算', status: '测算' }),
      wage('e', { kind: '报销' }),
      { ...wage('f'), projectId: 'other' }
    ]
    const result = resolveMeal(quote(), rows, project)
    assert.equal(result.error, '')
    assert.equal(result.staff, 3)
    assert.equal(result.days, 3)
    assert.match(result.hint, /4 笔/)
    assert.equal(total(result), 63000)
  })

  it('拒绝忽略无编号或异常工资，缺数据时交给工作人员确认', () => {
    const wages = [wage('a'), wage(''), wage('  '), wage('b', { qty: 3 })]
    const result = resolveMeal(quote(), wages, project)
    assert.equal(result.staff, '')
    assert.match(result.error, /2 笔工资缺少人员编号/)
    assert.match(result.error, /1 笔工资数量/)
    assert.match(resolveMeal(quote(), [], project).error, /暂无工资/)
    assert.match(resolveMeal(quote(), [wage('a')], { id: 'p' }).error, /起止日期/)
    const manual = { ...quote(), staffBasis: 'manual', staff: 7, daysBasis: 'manual', days: 2 }
    const approved = resolveMeal(manual, wages, { id: 'p' })
    assert.equal(approved.error, '')
    assert.equal(total(approved), 98000)
  })

  it('按实时工资重算 20 人增至 25 人的差额，不改写旧值或回退到过期数据', () => {
    const rows = Array.from({ length: 25 }, (_, i) => wage('w' + i))
    const estimate = Object.freeze({
      kind: 'meal',
      staffBasis: 'payroll',
      staff: 20,
      daysBasis: 'project',
      days: 3,
      meals: 2
    })
    const previous = { costDetail: { estimate, unit: 35 } }
    const draft = mealDraft(previous)
    const before = total(resolveMeal(draft, rows.slice(0, 20), project))
    const after = total(resolveMeal(draft, rows, project))
    assert.equal(before, 420000)
    assert.equal(after, 525000)
    assert.equal(after - before, 105000)
    assert.equal(resolveMeal(draft, [], project).staff, '')
    assert.equal(resolveMeal(draft, rows, { id: 'p' }).days, '')
    assert.equal(resolveMeal(draft, rows, { ...project, endDate: '2027-01-04' }).days, 4)
  })

  it('人工核定的人数和天数保持固定，拒绝非整数、超限和不合法单价', () => {
    const settings = { staffBasis: 'manual', staff: 20, daysBasis: 'manual', days: 1, meals: 3 }
    const draft = mealDraft({
      costDetail: { unit: 19.99, estimate: { kind: 'meal', ...settings } }
    })
    assert.deepEqual(draft, { ...settings, unit: 19.99 })
    assert.equal(total(resolveMeal(draft, [wage('u')], project)), 119940)
    for (const invalid of [
      { staffBasis: 'registered' },
      { daysBasis: '' },
      { staff: 0 },
      { staff: 100001 },
      { staff: 2.5 },
      { days: 0 },
      { days: 0.5 },
      { days: 50001 },
      { meals: 0 },
      { meals: 1.2 },
      { unit: '' },
      { unit: 0 },
      { unit: 1.005 },
      { unit: 9999999999 }
    ]) {
      assert.ok(resolveMeal({ ...draft, ...invalid }, [], project).error)
    }
  })
})
