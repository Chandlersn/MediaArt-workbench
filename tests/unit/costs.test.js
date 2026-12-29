import assert from 'node:assert/strict'
import { ref, nextTick } from 'vue'
import { allocations, copyLine, draftRecords, splitLine } from '../../src/utils/costDraft.js'
import { useCostQueue } from '../../src/composables/useCostQueue.js'
import { amount, blank, byPerson, cash, settle, summarize, toRecord } from '../../src/utils/costs.js'

const make = (kind, p = 'a') =>
  toRecord({ ...blank(kind), title: '演示', category: '劳务费', person: '甲', unit: 0.1 }, kind, p, '2025-01-01')

describe('项目成本与结算', () => {
  it('uses cents and adds overtime once for the whole line', () => {
    const line = { ...blank('工资'), qty: 3, times: 2, unit: 109.99, extra: 0.13 }
    assert.equal(amount(line), 66007)
    assert.equal(amount({ ...line, qty: 1, times: 0.5 }), 5513)
    for (const bad of [{ qty: 0 }, { times: 1.501 }, { unit: 1.001 }, { extra: -1 }, { unit: '' }]) {
      assert.ok(Number.isNaN(amount({ ...line, ...bad })))
    }
  })
  it('prevents double payment and restores the registration date on reversal', () => {
    const claim = make('报销')
    assert.throws(() => settle(claim, '已付款', '2025-02-01'))
    const verified = settle(claim, '待付款')
    const paid = settle(verified, '已付款', '2025-02-01')
    assert.throws(() => settle(paid, '已付款', '2025-02-01'))
    assert.ok(cash(paid))
    const reversed = settle(paid, '待付款')
    assert.ok(!cash(reversed))
    assert.equal(reversed.date, claim.date)
    const back = settle(reversed, '待核对')
    const adjusted = toRecord(
      { ...back.costDetail, title: '修正', category: '交通费' },
      '报销',
      'a',
      '2025-01-08',
      back
    )
    assert.equal(settle(adjusted, '待付款').date, '2025-01-08')
    assert.deepEqual(
      summarize([make('测算'), paid, claim, { type: '支出', amount: 2.33 }, { type: '收入', amount: 6 }]).total,
      { name: '合计', plan: 10, paid: 243, due: 10, income: 600 }
    )
  })
  it('allocates every cent and keeps each source and allocation stable through edits', () => {
    const source = { ...make('测算'), id: 'plan1', amount: 10 }
    const first = copyLine(source, '报销', true)
    const old = { ...make('报销'), id: 'legacy' }
    old.costDetail.planId = 'plan1'
    const lines = splitLine(first, 3)
    assert.deepEqual(
      lines.map(l => l.unit),
      [3.34, 3.33, 3.33]
    )
    assert.throws(() => splitLine({ ...first, unit: 0.01 }, 2))
    const opts = { kind: '报销', project: 'a', date: '2025-05-01', stage: '汇演', allocated: allocations([old]) }
    const records = draftRecords(lines, opts)
    assert.deepEqual(
      records.map(r => r.costDetail.part),
      [2, 3, 4]
    )
    assert.deepEqual(allocations([old, ...records]).get('plan1'), { count: 4, sum: 1010, last: 4 })
    const revised = draftRecords(lines, { ...opts, original: old })
    assert.deepEqual(
      revised.map(r => r.id),
      ['legacy', undefined, undefined]
    )
    assert.deepEqual(
      revised.map(r => r.costDetail.part),
      [undefined, 2, 3]
    )
    const paid = settle(settle(records[0], '待付款'), '已付款', '2025-05-04')
    paid.costDetail.receipt = '原始凭证'
    const fresh = copyLine(paid, '报销')
    assert.ok(!fresh.receipt && !fresh.planId && !fresh.part && !fresh.status && !fresh.submitted)
  })
  it('selects matching unpaid items across pages without including another project or hidden rows', async () => {
    const list = ref(
      Array.from({ length: 65 }, (_, i) => ({ ...make('报销', i < 62 ? 'a' : 'b'), id: String(i) }))
    )
    list.value.push({ ...settle(make('报销'), '待付款'), id: 'verified' })
    const q = useCostQueue(list, ref(''))
    q.checked.value.add('1')
    q.selectAll()
    assert.equal(q.selected.value.length, 62)
    q.page.value = 3
    q.status.value = '待付款'
    await nextTick()
    assert.equal(q.selected.value.length, 0)
    assert.equal(q.page.value, 1)
    assert.deepEqual(
      q.visible.value.map(r => r.id),
      ['verified']
    )
    q.filter.value = { missing: true, person: '甲' }
    assert.equal(q.totals.value.actual, 10)
    q.filter.value.month = '2025-02'
    assert.equal(q.filtered.value.length, 0)
  })
  it('separates payees by project and kind and exports only payments in cash flow', async () => {
    const { costWorkbook } = await import('../../src/services/costExport.js')
    const { utils } = await import('xlsx')
    const items = [
      make('测算'),
      make('工资'),
      make('工资', 'b'),
      make('报销'),
      settle(settle(make('工资'), '待付款'), '已付款', '2025-02-01')
    ]
    assert.equal(byPerson(items).length, 3)
    const book = costWorkbook(
      items,
      new Map([
        ['a', '项目一'],
        ['b', '项目二']
      ])
    )
    assert.equal(book.SheetNames.length, 6)
    const table = name => utils.sheet_to_json(book.Sheets[name], { header: 1 })
    assert.equal(table('收支流水').length, 2)
    assert.equal(table('按人结算').length, 4)
    assert.equal(table('项目核算').at(-1)[3], 0.3)
  })
})
