const sheetNames = { program: '节目单', supplies: '物料清单' }
// Both destinations use this same column list. Empty fields on paper forms are intentional.
const supplyBasics = ['序号', '物料名称', '规格型号', '单位', '数量']
export const sheetOptions = {
  program: [
    { name: '完整节目单' },
    {
      name: '主持人提示单',
      fields: [
        '出场号',
        '预计开始',
        '节目名称',
        '表演者',
        '选送机构',
        '指导老师',
        '每位时长（分钟）'
      ]
    },
    {
      name: '舞台执行单',
      fields: ['出场号', '预计开始', '每位时长（分钟）', '节目名称', '表演者', '舞台提示', '场地']
    },
    { name: '观众节目单', fields: ['出场号', '节目名称', '表演者', '选送机构'] }
  ],
  supplies: [
    { name: '完整物料表', fields: [...supplyBasics, '备注'] },
    { name: '备货核对表', fields: supplyBasics, blank: ['已备数量', '待补数量', '核对人'] },
    {
      name: '领用核对表',
      fields: supplyBasics,
      blank: ['实领数量', '领用人', '归还数量', '核对人']
    }
  ]
}
const wide = new Set([
  '备注',
  '舞台提示',
  '项目名称',
  '节目名称',
  '物料名称',
  '选送机构',
  '规格型号'
])

function rowCopy(row, length) {
  if (!Array.isArray(row) || row.length !== length)
    throw new Error('表格列数发生变化，请刷新后重试。')
  return Array.from(row, cell => {
    if (cell == null) return ''
    if (typeof cell === 'number' && Number.isFinite(cell)) return cell
    if (typeof cell !== 'string' || cell.length > 32767 || cell.includes('\0'))
      throw new Error('单元格内容异常或过长，请检查。')
    return cell
  })
}

// Snapshot the visible selection before any async file or desktop operation.
export function readSheet({ kind, title, projectId, columns, rows }, option = 0) {
  if (
    !Object.hasOwn(sheetNames, kind) ||
    !rows.length ||
    !columns.length ||
    new Set(columns).size !== columns.length
  )
    throw new Error('请检查表头和要输出的内容。')
  const preset = sheetOptions[kind][option]
  if (!preset) throw new Error('请重新选择输出用途。')
  if (preset.fields) {
    const indices = preset.fields.map(label => columns.indexOf(label))
    if (indices.includes(-1)) throw new Error('表格字段已变化，请重新读取。')
    const extra = preset.blank || []
    return {
      kind,
      projectId,
      title: option ? title + '-' + preset.name : title,
      name: preset.name,
      columns: [...preset.fields, ...extra],
      rows: rows.map(row => {
        const cells = rowCopy(row, columns.length)
        return [...indices.map(i => cells[i]), ...extra.map(() => '')]
      })
    }
  }
  return {
    kind,
    title,
    projectId,
    columns: [...columns],
    rows: rows.map(row => rowCopy(row, columns.length))
  }
}
export function handoffSheet({ kind, projectId, title, columns, rows }) {
  if (rows.length > 10000) throw new Error('单次交接最多 10,000 行，请缩小范围或导出 Excel。')
  return {
    kind,
    sessionId: JSON.stringify([kind, projectId]),
    title,
    columns,
    rows: rows.map(row =>
      row.map(cell => {
        const text = String(cell).replace(/\r\n?/g, '\n')
        if (text.length > 30000) throw new Error('单元格过长，请缩短内容或改用 Excel 导出。')
        return text
      })
    )
  }
}
export function sheetWorkbook(utils, { kind, columns, rows, name }) {
  const book = utils.book_new()
  // AOA strings (including an initial "=" or a leading zero) stay literal strings.
  const sheet = utils.aoa_to_sheet([columns, ...rows])
  sheet['!cols'] = columns.map((label, c) => {
    let width = label.length * 2 + 3
    for (let i = 0; i < Math.min(rows.length, 500); i++) {
      const cell = String(rows[i][c]).slice(0, 60)
      width = Math.max(width, cell.replace(/[\u0100-\uffff]/g, 'xx').length + 2)
    }
    return { wch: Math.min(48, Math.max(wide.has(label) ? 22 : 12, width)) }
  })
  sheet['!autofilter'] = {
    ref: utils.encode_range({ s: { c: 0, r: 0 }, e: { c: columns.length - 1, r: rows.length } })
  }
  utils.book_append_sheet(book, sheet, name || sheetNames[kind])
  return book
}

export function sheetFilename(title) {
  return (
    (title
      .replace(/[<>:"/\\|?*\p{Cc}]/gu, '_')
      .trim()
      .slice(0, 100)
      .replace(/[. ]+$/, '') || '活动表格') + '.xlsx'
  )
}
