// Keep original template bindings stable. New independent fields are appended.
const fields = [
  ['certNumber', '证书编号', 24],
  ['playerName', '姓名', 16],
  ['groupName', '组别', 18],
  ['award', '奖项', 14],
  ['certRound', '赛段', 16],
  ['workName', '作品名称', 34],
  ['instructor', '指导老师', 20],
  ['orgName', '选送机构', 34],
  ['category', '艺术类别', 20],
  ['level', '专业等级', 18],
  ['projectName', '项目名称', 36]
]
export const certificateKeys = fields.map(([key]) => key)
export const certificateColumns = fields.map(([, label]) => label)
export const certificateWidths = fields.map(([, , wch]) => ({ wch }))

// Excel and SheetJS decode a literal _x0041_ as "A" unless its underscore is escaped.
export const excelLiteral = value => typeof value === 'string' ? value.replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_') : value

// Check both schema and identity. A stale service must never shift values into other columns.
export function checkedHandoff(data, numbers) {
  const { columns, rows, withdrawn } = data || {}
  if (
    !Array.isArray(columns) ||
    columns.length !== fields.length ||
    !certificateColumns.every((name, i) => columns[i] === name) ||
    !Array.isArray(rows) ||
    !Array.isArray(withdrawn) ||
    rows.length + withdrawn.length !== numbers.length
  )
    throw new Error('名单字段或数量不一致，请刷新工作台后重新核对。')
  const excluded = new Set(withdrawn)
  const review = data.reviewGroups ?? []
  const expected = numbers.filter(n => !excluded.has(n))
  if (
    !Array.isArray(review) ||
    new Set(review).size !== review.length ||
    new Set(numbers).size !== numbers.length ||
    expected.length !== rows.length ||
    !rows.every(
      (row, i) =>
        Array.isArray(row) &&
        row.length === fields.length &&
        row[0] === expected[i] &&
        certificateKeys.every((_, j) => typeof row[j] === 'string')
    )
  )
    throw new Error('名单编号、顺序或内容已变化，请重新核对本批证书。')
  if (review.length) {
    const active = new Set(expected)
    if (review.some(n => !active.has(n))) throw new Error('旧组别与本批名单不一致，请重新核对。')
  }
  if (data.reviewResults !== undefined) {
    const active = new Set(expected)
    if (!Array.isArray(data.reviewResults) || !data.reviewResults.every(item =>
      item && typeof item.version === 'string' && item.version.trim() && active.delete(item.certNumber)
    )) throw new Error('现场结果与本批名单不一致，请重新核对。')
  }
  return data
}
