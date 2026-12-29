import assert from 'node:assert/strict'
import { pasteOrder, previewCosts } from '../../src/utils/costPaste.js'

describe('成本明细粘贴', () => {
  it('reads wages in reordered columns and checks totals after adding overtime once', () => {
    const { items, header, ignored } = previewCosts(
      '\uFEFF序号\t工作天数\t姓名\t日薪（元）\t加班费\t合计\r\n1\t1.5\t甲\t200\t20\t320\r\n2\t1.5\t乙\t200\t20\t300',
      '工资'
    )
    assert.ok(header)
    assert.deepEqual(ignored, ['序号'])
    assert.equal(items[0].value, 32000)
    assert.equal(items[0].line.person, '甲')
    assert.equal(items[0].line.category, '劳务费')
    assert.equal(items[0].line.planId, '')
    assert.match(items[1].error, /合计不一致/)
  })
  it('maps no-header columns, preserving quoted text and currency formatting', () => {
    assert.deepEqual(pasteOrder('工资').slice(0, 3), ['人员', '单价', '加班费'])
    const { items } = previewCosts(
      '林老师\t交通费\t"回程，站点 ""北站"""\t￥1,234.50\t车站\t2024/2/29\tT4\t"第一行\n第二行"',
      '报销'
    )
    assert.equal(items.length, 1)
    assert.equal(items[0].value, 123450)
    assert.equal(items[0].line.title, '回程，站点 "北站"')
    assert.equal(items[0].line.memo, '第一行\n第二行')
    assert.equal(items[0].line.occurred, '2024-02-29')
  })
  it('distinguishes repeated rows, blank rows, summaries and incomplete draft fields', () => {
    const { items } = previewCosts(
      '姓名\t金额\t加班\n甲\t30\t5\n\n甲\t30.00\t5\n合计\t60\t10',
      '工资'
    )
    assert.equal(items.length, 3)
    assert.equal(items[0].value, 3500)
    assert.equal(items[1].index, 4)
    assert.equal(items[1].duplicate, 2)
    assert.match(items[2].error, /汇总行/)
    const missing = previewCosts('分类\t金额\n餐饮\t20', '报销').items[0]
    assert.ok(missing.incomplete && missing.line)
  })
  it('uses integer quantities, fractional days, and the same cent rounding rule as the editor', () => {
    const { items } = previewCosts(
      '住宿费\t双人房\t89.99\t3\t0.5\n住宿费\t标间\t90\t1.5\t2',
      '测算'
    )
    assert.equal(items[0].value, 13499)
    assert.ok(items[1].error)
    const ambiguous = previewCosts('人员\t金额\t天数\n甲\t500\t5', '工资').items[0]
    assert.match(ambiguous.error, /单价/)
  })
  it('keeps a payroll roster ready for one shared rate without counting blank rates as zero', () => {
    for (const text of ['甲\n乙', '姓名\n甲\n乙']) {
      const { items } = previewCosts(text, '工资')
      assert.deepEqual(
        items.map(i => i.line.person),
        ['甲', '乙']
      )
      assert.ok(items.every(i => i.incomplete && i.line.unit === '' && i.value == null))
    }
    const { items, ignored } = previewCosts(
      '姓名\t天数\t加班费\t阶段\n甲\t0.5\t20\t初赛\n甲\t0.5\t20\t复赛\n乙\t2\t\t',
      '工资'
    )
    assert.deepEqual(ignored, [])
    assert.deepEqual(items[0].missing, ['单价'])
    assert.equal(items[0].line.extra, 20)
    assert.equal(items[0].line.times, 0.5)
    assert.equal(items[1].line.stage, '复赛')
    assert.equal(items[1].duplicate, undefined)
    assert.equal(items[2].line.stage, '')
    assert.ok(previewCosts('姓名\t天数\n甲\t0', '工资').items[0].error)
    assert.ok(previewCosts(`姓名\t阶段\n甲\t${'赛'.repeat(51)}`, '工资').items[0].error)
  })
  it('accepts minimal estimates and reimbursements, listing the specific fields left to fill', () => {
    const plan = previewCosts('事项\t数量\t赛段\n奖牌\t50\t决赛', '测算').items[0]
    assert.deepEqual(plan.missing, ['单价'])
    assert.equal(plan.line.qty, 50)
    assert.equal(plan.line.stage, '决赛')
    const claim = previewCosts('事项\t金额\n接送\t12.34', '报销').items[0]
    assert.deepEqual(claim.missing, ['报销人'])
    assert.equal(claim.value, 1234)
  })
  it('keeps names and roles distinct and never reads a labelled unknown column as the rate', () => {
    const role = previewCosts('姓名\t岗位\t出勤天数\n甲\t现场执行\t1.5', '工资').items[0]
    assert.equal(role.line.person, '甲')
    assert.equal(role.line.title, '现场执行')
    assert.equal(role.line.times, 1.5)
    const { items, ignored } = previewCosts('姓名\t序号\n甲\t12', '工资')
    assert.deepEqual(ignored, ['序号'])
    assert.equal(items[0].line.unit, '')
    assert.equal(items[0].value, null)
  })
  it('recognizes optional charge units without shifting legacy columns or adding them to claims', () => {
    for (const kind of ['测算', '工资']) {
      const text =
        '姓名\t岗位\t计费单位\t次数\t单价\n甲\t摄影\t按小时\t1.5\t120\n甲\t剪辑\t条\t2\t120\n乙\t摄影\t月\t2\t120'
      const { items, ignored } = previewCosts(text, kind)
      assert.deepEqual(ignored, [])
      assert.equal(items[0].line.person, '甲')
      assert.equal(items[0].line.title, '摄影')
      assert.equal(items[0].line.chargeUnit, '小时')
      assert.equal(items[0].value, 18000)
      assert.equal(items[1].line.chargeUnit, '条')
      assert.equal(items[1].value, 24000)
      assert.match(items[2].error, /计费单位/)
      assert.equal(pasteOrder(kind).at(-1), '计费单位')
    }
    const wage = previewCosts('甲\t100\t5\t2\t1\t主持\t劳务费\tA1\t签到\t场', '工资').items[0]
    assert.equal(wage.line.chargeUnit, '场')
    assert.equal(wage.line.memo, '签到')
    assert.equal(wage.value, 20500)
    const claim = previewCosts('姓名\t计费单位\t金额\n甲\t场\t100', '报销')
    assert.deepEqual(claim.ignored, ['计费单位'])
    assert.equal(claim.items[0].line.chargeUnit, undefined)
    assert.equal(claim.items[0].value, 10000)
  })
  it('derives time units from unambiguous headings and flags conflicting prices', () => {
    const hourly = previewCosts('人员\t工时\t时薪（元）\n甲\t2.5\t120', '工资').items[0]
    assert.equal(hourly.line.chargeUnit, '小时')
    assert.equal(hourly.value, 30000)
    const nights = previewCosts('摘要\t晚数\t单价\n酒店\t3\t120', '测算').items[0]
    assert.equal(nights.line.chargeUnit, '晚')
    const mismatch = previewCosts('姓名\t时薪\t计薪单位\n甲\t120\t天', '工资').items[0]
    assert.match(mismatch.error, /不一致/)
    assert.throws(() => previewCosts('姓名\t工时\t日薪\n甲\t8\t120', '工资'), /计费单位不一致/)
    const rows = previewCosts('姓名\t单价\t计价单位\n甲\t80\n甲\t80\t天\n甲\t80\t场', '工资').items
    assert.equal(rows[1].duplicate, 2)
    assert.equal(rows[2].duplicate, undefined)
  })
  it('recovers a rate only from a verifiable total and never adds overtime twice', () => {
    const { items } = previewCosts(
      '姓名\t天数\t合计\t加班费\n甲\t2\t220\t20\n乙\t3\t100\t0\n丙\t1\t5\t6',
      '工资'
    )
    assert.equal(items[0].line.unit, 100)
    assert.equal(items[0].value, 22000)
    assert.match(items[0].note, /反算/)
    assert.match(items[1].error, /反算/)
    assert.match(items[2].error, /加班费/)
    const plan = previewCosts('摘要\t数量\t总金额\n海报\t4\t38.8', '测算').items[0]
    assert.equal(plan.line.unit, 9.7)
    assert.equal(plan.value, 3880)
  })
  it('checks quantities before storing the actual reimbursement amount and preserves the calculation', () => {
    const { items } = previewCosts(
      '事项\t数量\t单价\t合计\t备注\n文具\t4\t5\t20\t餐前\n纸张\t2\t6\t6\n文件袋\t2\t4',
      '报销'
    )
    assert.equal(items[0].line.unit, 20)
    assert.equal(items[0].line.qty, 1)
    assert.equal(items[0].value, 2000)
    assert.match(items[0].line.memo, /餐前.*4 × 1 × 5/)
    assert.match(items[1].error, /不一致/)
    assert.match(items[2].error, /合计/)
    const claim = previewCosts('事项\t单价\t数量\t实报金额\n纸张\t6\t2\t12', '报销').items[0]
    assert.equal(claim.value, 1200)
    assert.match(
      previewCosts('摘要\t数量\t金额\n瓶装水\t2\t4', '报销').items[0].error,
      /单价或合计/
    )
    assert.match(previewCosts('事项\t金额\t加班费\n执行\t300\t30', '测算').items[0].error, /加班费/)
  })
  it('rejects formulas, malformed money, invalid dates and ambiguous input without rounding or truncating', () => {
    for (const value of ['=SUM(A1:B1)', '1.001', '-10', '1,23.00', '1e5', '9%', '3/4', '0']) {
      const item = previewCosts(`甲\t${value}`, '工资').items[0]
      assert.ok(item.error && !item.line, value)
    }
    assert.ok(previewCosts('甲\t餐饮费\t早餐\t20\t商户\t2025/2/29', '报销').items[0].error)
    assert.ok(previewCosts('姓名\t单价\n甲\t20\t10', '工资').items[0].error)
    assert.throws(() => previewCosts('姓名\t单价\t日薪\n甲\t10\t12', '工资'), /同一字段/)
    assert.throws(() => previewCosts('摘要\t数量\t单价\n文具\t4\t5', '报销'), /合计金额/)
    assert.throws(() => previewCosts('甲\t"20', '工资'), /引号/)
    assert.throws(() => previewCosts('甲\t20\n'.repeat(201), '工资'), /200/)
  })
})
