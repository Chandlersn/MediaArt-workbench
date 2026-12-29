// Load SheetJS only when opening a workbook. Keep date serials out of ISO fields.
export async function openImportWorkbook(bytes) {
  const { read, utils, SSF } = await import('xlsx/xlsx.mjs')
  const book = read(bytes, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellNF: true,
    sheetRows: 50001
  })
  const sheets = book.SheetNames.map((name, i) => ({
    name,
    hidden: !!book.Workbook?.Sheets?.[i]?.Hidden,
    read: () => readTable(book.Sheets[name], utils, SSF, !!book.Workbook?.WBProps?.date1904)
  }))
  return sheets.filter(sheet => !(sheet.hidden && sheet.name === '_workbench_options'))
}

// Apply identical limits to single-list imports and multi-sheet registrations.
function readTable(sheet, utils, SSF, date1904) {
  const range = utils.decode_range(sheet['!fullref'] || sheet['!ref'] || 'A1')
  if (range.e.r >= 50000 || range.e.c >= 256 || (range.e.r + 1) * (range.e.c + 1) > 2000000) {
    throw new Error('表格范围过大，请拆分或清除多余空行和空列')
  }
  const rows = utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: '',
    blankrows: true,
    range: 0
  })
  for (const [i, row] of rows.entries()) {
    row.forEach((value, j) => {
      if (typeof value !== 'number') return
      const format = sheet[utils.encode_cell({ r: i, c: j })]?.z
      if (format && SSF.is_date(format)) row[j] = SSF.format('yyyy-mm-dd', value, { date1904 })
    })
  }
  return rows
}
