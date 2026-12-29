export function decodeCsv(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes) }
}

// 按逻辑记录解析。双引号内的逗号、换行与转义引号都属于同一个字段。
export function parseCsv(text, { matrix = false } = {}) {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  let value = ''
  let values = []
  let quoted = false
  let closed = false
  const headers = []
  const rows = []

  function finishRecord() {
    if (matrix) rows.push(values)
    else if (values.some(Boolean)) {
      if (!headers.length) {
        if (values.some(name => !name) || new Set(values).size !== values.length) {
          throw new Error('CSV 表头为空或重复，请检查模板')
        }
        headers.push(...values)
      } else {
        if (values.length > headers.length) throw new Error('CSV 数据列超过表头，请检查引号和逗号')
        rows.push(Object.fromEntries(headers.map((name, i) => [name, values[i] ?? ''])))
      }
    }
    values = []
  }

  for (let i = 0; i <= source.length; i++) {
    const ch = source[i] ?? '\n'
    if (quoted) {
      if (ch !== '"') value += ch
      else if (source[i + 1] === '"') { value += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (ch === ',' || ch === '\n') {
      values.push(closed ? value : value.trim())
      value = ''
      closed = false
      if (ch === '\n') finishRecord()
    } else if (closed) {
      if (ch.trim()) throw new Error('CSV 结束引号后存在多余字符')
    } else if (ch === '"' && !value.trim()) {
      quoted = true
      value = ''
    } else value += ch
  }
  if (quoted) throw new Error('CSV 引号未闭合，请检查文件')
  if (matrix) return rows
  if (!rows.length) throw new Error('CSV 中没有可导入的记录')
  return { headers, rows }
}

// 一次预览对应一次提交，双击和网络重试共享同一编号。
export function newImportId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16))).join('-')
}
