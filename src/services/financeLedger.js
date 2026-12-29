import { cash, ledgerCents } from '../utils/costs.js'

export function ledgerRows(records) {
  return records.filter(cash).map(row => {
    if (row.type === 'income') return { ...row, type: '收入' }
    if (row.type === 'expense') return { ...row, type: '支出' }
    return row
  })
}

// 先按笔转换为分，项目、分类及月度趋势均使用相同金额。收支可以使用同名分类。
export function ledgerSummary(rows, currentMonth) {
  const byMonth = new Map()
  const byType = { income: new Map(), expense: new Map() }
  const totals = { income: 0, expense: 0, invalid: 0 }
  for (const row of rows) {
    const field = row.type === '收入' ? 'income' : row.type === '支出' ? 'expense' : ''
    if (!field || row.amount == null || String(row.amount).trim() === '' || !Number.isFinite(Number(row.amount))) {
      totals.invalid++
      continue
    }
    const amount = ledgerCents(row.amount)
    totals[field] += amount
    const category = row.category || '未分类'
    const items = byType[field]
    items.set(category, (items.get(category) || 0) + amount)
    const month = row.date?.slice(0, 7)
    if (!month) continue
    if (!byMonth.has(month)) byMonth.set(month, { income: 0, expense: 0 })
    byMonth.get(month)[field] += amount
  }
  const month = byMonth.get(currentMonth)
  const labels = [...byMonth.keys()].sort()
  return {
    ...totals, balance: totals.income - totals.expense,
    monthBalance: month ? month.income - month.expense : 0,
    byType,
    trend: {
      labels,
      income: labels.map(label => byMonth.get(label).income / 100),
      expense: labels.map(label => byMonth.get(label).expense / 100)
    }
  }
}
