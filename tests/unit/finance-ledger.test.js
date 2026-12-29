import assert from 'node:assert/strict'
import { read, write, utils } from 'xlsx'
import { ledgerRows, ledgerSummary } from '../../src/services/financeLedger.js'
import { ledgerWorkbook } from '../../src/services/financeExport.js'

describe('收支流水', () => {
  const items = [
    { id: '1', projectId: 'p', orgId: 'o', type: 'income', category: '活动', date: '2026-09-03', amount: 1.005 },
    { id: '2', type: '支出', category: '活动', date: '2026-09-11', amount: '0.3',
      costDetail: { status: '已付款', person: '个人姓名', receipt: '凭证编号' }, title: '=1+2', note: '自填,备注\n"复核"' },
    { id: '3', type: '测算', amount: 99, costDetail: { status: '测算' } },
    { id: '4', type: '待结算', amount: 100, costDetail: { status: '待付款' } },
    { id: '5', type: 'expense', date: '2026-10-01', category: '__proto__', amount: 0.1 }
  ]
  it('兼容旧流水，逐笔舍入，同名分类按收支分开，未付款不记账', () => {
    const ledger = ledgerRows(items)
    assert.deepEqual(ledger.map(r => r.type), ['收入', '支出', '支出'])
    assert.equal(items[0].type, 'income')
    const stats = ledgerSummary(ledger, '2026-09')
    assert.equal(stats.balance, 61)
    assert.equal(stats.monthBalance, 71)
    assert.deepEqual(stats.trend, { labels: ['2026-09', '2026-10'], income: [1.01, 0], expense: [0.3, 0.1] })
    assert.equal(stats.byType.expense.get('__proto__'), 10)
    assert.equal(stats.byType.income.get('活动'), 101)
    assert.equal(stats.byType.expense.get('活动'), 30)
    assert.equal(ledgerSummary(ledger.slice(1), '2026-09').income, 0)
    assert.equal(ledgerSummary([{type:'待定', amount: 500}], '2026-09').invalid, 1)
  })
  it('Excel 保留筛选范围、金额和多行文本，排除结算原始明细', () => {
    const selected = ledgerRows(items).slice(0, 2)
    const book = ledgerWorkbook(selected, new Map([['p','夏季,演出']]), new Map([['o','机构']]))
    const bytes = write(book, { type:'array', bookType:'xlsx' })
    const sheet = read(bytes, { type:'array' }).Sheets['收支流水']
    const rows = utils.sheet_to_json(sheet, { header: 1 })
    assert.equal(rows.length,3)
    assert.deepEqual(rows[1], ['2026-09-03','收入','活动',1.01,'','机构','夏季,演出',''])
    assert.equal(sheet.E3.f, undefined)
    assert.equal(sheet.E3.v, '=1+2')
    assert.equal(sheet.H3.v, items[1].note)
    assert.doesNotMatch(JSON.stringify(sheet), /个人姓名|凭证编号|__proto__/)
  })
})
