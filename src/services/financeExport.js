import { utils, writeFile } from 'xlsx'
import { cash, ledgerCents, today } from '../utils/costs.js'

// 仅导出当前可见流水的白名单列。结算中的人员、工资构成、凭证索引不进入收支报表。
export function ledgerWorkbook(records, projects, organizations) {
  const rows = [['日期', '类型', '分类', '金额（元）', '摘要', '关联机构', '关联项目', '备注']]
  for (const row of records) {
    if (!cash(row)) continue
    const fields = [row.date, row.type, row.category, row.title,
      organizations.get(row.orgId), projects.get(row.projectId), row.note]
    const cells = fields.map(value => String(value ?? ''))
    cells.splice(3, 0, ledgerCents(row.amount) / 100)
    rows.push(cells)
  }
  const sheet = utils.aoa_to_sheet(rows)
  sheet['!cols'] = [15, 10, 20, 17, 32, 24, 24, 36].map(wch => ({ wch }))
  for (let i = 2; i <= rows.length; i++) sheet['D' + i].z = '#,##0.00'
  sheet['!autofilter'] = { ref: 'A1:H' + rows.length }
  const book = utils.book_new()
  utils.book_append_sheet(book, sheet, '收支流水')
  return book
}

export function exportLedger(records, projects, organizations) {
  writeFile(ledgerWorkbook(records, projects, organizations), '收支流水_' + today() + '.xlsx')
}
