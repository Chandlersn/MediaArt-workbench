import { libraryLinks } from './dataHelpers.js'

export const recordDate = row =>
  String(row.updatedAt || row.createdAt || row.date || '').slice(0, 10)
export const recordLink = record => '/libraries/records/' + encodeURIComponent(record.id)
export const normalizeTerm = value =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .trim()
export function matchesText(needle, values) {
  if (!needle) return true
  const hay = normalizeTerm(values.join(' '))
  return needle.split(/\s+/).every(part => hay.includes(part))
}
function linkedNames(record, canLink) {
  return (record.links || [])
    .filter(
      link =>
        link && Object.hasOwn(libraryLinks, link.type) && canLink?.(libraryLinks[link.type].section)
    )
    .map(link => link.name || link.id)
}
export function matchesRecord(needle, record, canLink) {
  return matchesText(needle, [
    record.title,
    record.description,
    record.author,
    ...(record.tags || []),
    ...Object.values(record.fields || {}),
    ...linkedNames(record, canLink)
  ])
}
export function previewFields(library, row) {
  const result = []
  for (const field of library.fields) {
    const value = row.fields?.[field.key]
    if (value != null && String(value).trim()) result.push({ label: field.label, value })
    if (result.length === 3) break
  }
  return result
}
export function sheetValues(library, rows, canLink) {
  const columns = [...library.fields]
  const seen = new Set(columns.map(col => col.key))
  for (const row of rows) {
    for (const [key, value] of Object.entries(row.fields || {})) {
      if (seen.has(key) || value == null || value === '') continue
      columns.push({ key, label: key })
      seen.add(key)
    }
  }
  return [
    ['标题', ...columns.map(f => f.label), '说明', '标签', '记录人', '业务关联', '更新日期'],
    ...rows.map(row => [
      row.title,
      ...columns.map(f => {
        const value = row.fields?.[f.key]
        if (value && typeof value === 'object') return JSON.stringify(value)
        return f.kind === 'number' &&
          value != null &&
          String(value).trim() &&
          Number.isFinite(Number(value))
          ? Number(value)
          : String(value ?? '')
      }),
      row.description || '',
      (row.tags || []).join('、'),
      row.author || '',
      linkedNames(row, canLink).join('、'),
      recordDate(row)
    ])
  ]
}
export async function exportRecords(library, rows, canLink) {
  const { utils, writeFile } = await import('xlsx')
  const book = utils.book_new()
  const sheet = utils.aoa_to_sheet(sheetValues(library, rows, canLink))
  sheet['!cols'] = [
    { wch: 32 },
    ...library.fields.map(f => ({ wch: f.kind === 'textarea' ? 42 : 20 })),
    { wch: 40 },
    { wch: 20 },
    { wch: 16 },
    { wch: 22 },
    { wch: 16 }
  ]
  sheet['!autofilter'] = { ref: sheet['!ref'] }
  utils.book_append_sheet(book, sheet, '业务资料')
  writeFile(book, library.name.replace(/[\\/:*?"<>|]/g, '_') + '-资料.xlsx')
}
