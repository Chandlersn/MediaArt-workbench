import { decodeCsv, parseCsv } from './importCsv.js'
import { openImportWorkbook } from './importSheet.js'
import {
  makeRecordId,
  normalizeLibraries,
  validateLibrary,
  validateRecord
} from './businessLibraries.js'

export const supplyLimit = 1000
export const supplyColumns = ['序号', '物料名称', '规格型号', '单位', '数量', '备注']
const keys = ['index', 'name', 'model', 'unit', 'qty', 'note']
const clean = value => String(value ?? '').trim()
const norm = text => clean(text).normalize('NFKC').toLowerCase()
const header = value => norm(value).replace(/\s|\(元\)|\/元/g, '')
// Allow legacy headers in stored records without loading any of their values.
const legacy = new Set('单价 参考单价 价格 报价 金额 小计 总价 合计金额 预算 预算金额'.split(' '))
const aliases = new Map()
for (const [index, words] of [
  '序号 编号',
  '物料名称 物品名称 物资名称 设备名称 材料名称 名称 物料 品名',
  '规格型号 型号规格 规格 型号',
  '单位 计量单位',
  '数量 需求数量 采购数量 用量',
  '备注 说明 用途'
].entries()) {
  for (const word of words.split(' ')) aliases.set(word, keys[index])
}

export const blankSupply = () => ({ name: '', model: '', unit: '', qty: '1', note: '' })
export const emptySupply = line =>
  ![line.name, line.model, line.unit, line.note].some(clean) && ['1', ''].includes(clean(line.qty))

function inspect(line) {
  const row = Object.fromEntries(Object.keys(blankSupply()).map(key => [key, clean(line[key])]))
  const { name, model, unit, note } = row
  if (!name) throw new Error('请填写物料名称')
  if (name.length > 200 || model.length > 200 || unit.length > 24 || note.length > 500)
    throw new Error('名称和规格最多 200 个字符，单位 24 个，备注 500 个')
  if ([name, model, unit].some(value => /[\r\n]/.test(value)))
    throw new Error('名称、规格和单位请使用单行文本')
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(row.qty) || !(row.qty > 0 && row.qty <= 1000000))
    throw new Error('数量须大于 0 且不超过 100 万，最多两位小数')
  return row
}

export function summarizeSupplies(lines) {
  const rows = [],
    data = [],
    errors = []
  const units = new Map()
  lines.forEach((line, i) => {
    if (emptySupply(line)) return
    try {
      const row = inspect(line)
      const { name, model, unit, note } = row
      const qty = Number(row.qty)
      // Sum hundredths so fractional lengths such as 0.1 + 0.2 stay exact.
      units.set(unit, (units.get(unit) || 0) + Math.round(qty * 100))
      data.push(row)
      rows.push([rows.length + 1, name, model, unit, qty, note])
    } catch (error) {
      errors.push({ index: i, message: error.message })
    }
  })
  const quantities = Array.from(units, ([unit, n]) => ({ unit, qty: n / 100 }))
  return { rows, data, quantities, errors }
}

// A whole import is validated before it can change the open sheet.
export function parseSupplyTable(matrix, strict = false) {
  const start = matrix.findIndex(row => row.some(clean))
  if (start < 0) throw new Error('表格为空，请选择填好的清单')
  const columns = matrix[start].map(value => aliases.get(header(value)))
  const found = columns.filter(Boolean)
  if (!found.includes('name')) throw new Error('缺少「物料名称」列，请检查首行表头')
  if (new Set(found).size !== found.length) throw new Error('存在重复或含义相同的列，请合并后导入')
  const ignored = matrix[start].filter(
    (name, i) => clean(name) && !columns[i] && !legacy.has(header(name))
  )
  if (strict && ignored.length) throw new Error('清单含无法识别的列，请在业务资料库核对原文')
  const lines = []
  for (let i = start + 1; i < matrix.length; i++) {
    const cells = matrix[i]
    if (!cells.some(clean)) continue
    const values = {}
    cells.forEach((cell, j) => {
      if (columns[j]) values[columns[j]] = clean(cell)
      else if (clean(cell) && !clean(matrix[start][j]))
        throw new Error(`第 ${i + 1} 行存在没有表头的内容`)
    })
    if (!Object.values(values).some(Boolean)) continue
    if (
      ['合计', '已报价合计', '总计', '小计'].includes(values.name || values.index) &&
      !values.model
    )
      continue
    if (lines.length >= supplyLimit) throw new Error('每张清单最多 1000 条，请拆分后导入')
    try {
      lines.push(inspect({ ...blankSupply(), ...values }))
    } catch (error) {
      throw new Error(`第 ${i + 1} 行，${error.message}`)
    }
  }
  if (!lines.length) throw new Error('没有可导入的物料')
  return { lines, ignored, hasLegacyColumns: matrix[start].some(name => legacy.has(header(name))) }
}

export async function readSupplyFile(file) {
  if (!file || !/\.(csv|xlsx?)$/i.test(file.name)) throw new Error('请选择 Excel 或 CSV 文件')
  if (file.size > 16 * 1024 * 1024) throw new Error('文件超过 16 MB，请拆分后导入')
  const bytes = await file.arrayBuffer()
  if (/\.csv$/i.test(file.name))
    return parseSupplyTable(parseCsv(decodeCsv(bytes), { matrix: true }))
  const sheets = (await openImportWorkbook(bytes)).filter(sheet => !sheet.hidden)
  if (sheets.length !== 1) throw new Error('请保留一张可见工作表再导入')
  return parseSupplyTable(sheets[0].read())
}

const libraryId = 'lib_supply_lists'
const common = '常用清单'
const projectList = '项目清单'
function listLibrary(position) {
  return {
    id: libraryId,
    name: '常用物料清单',
    group: '项目执行',
    position,
    desc: '在物料清单中打开、编辑项目清单或套用常用清单。',
    icon: 'parcel',
    color: '#0d876b',
    fields: [
      {
        key: 'scope',
        label: '清单用途',
        kind: 'select',
        options: [common, projectList],
        required: true
      },
      {
        key: 'items',
        label: '物料明细',
        kind: 'textarea',
        required: true,
        hint: '建议在物料清单中编辑。请保留首行列名，使用英文逗号分隔，物料每行一项。'
      }
    ]
  }
}

// Row numbers are generated on output. Shared lists also omit project notes.
function listText(lines, shared) {
  const indices = shared ? [1, 2, 3, 4] : [1, 2, 3, 4, 5]
  const cell = value => (/[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value)
  return [
    indices.map(i => supplyColumns[i]).join(','),
    ...lines.map(line => indices.map(i => cell(line[keys[i]])).join(','))
  ].join('\n')
}

function belongs(record, projectId) {
  const links = record.links
  if (!Array.isArray(links)) return false
  if (!projectId) return record.fields?.scope === common && !links.length
  return (
    record.fields?.scope === projectList &&
    links.length === 1 &&
    links[0]?.type === 'project' &&
    String(links[0].id) === String(projectId)
  )
}

export function supplyLists(knowledge, projectId) {
  const records = knowledge?.[libraryId] || []
  return {
    common: records.filter(row => belongs(row, '')),
    project: projectId ? records.filter(row => belongs(row, projectId)) : []
  }
}

export function openSupplyList(record, projectId = '') {
  if (!belongs(record, projectId) || typeof record.fields.items !== 'string')
    throw new Error('清单格式或关联已变更，请到业务资料库检查')
  const matrix = parseCsv(record.fields.items, { matrix: true })
  const list = parseSupplyTable(matrix, true)
  if (!projectId) for (const line of list.lines) line.note = ''
  return list
}

export function prepareSupplySave(knowledge, { title, lines, project, original, author }) {
  const projectId = project?.id || ''
  title = clean(title)
  if (!title || title.length > 100) throw new Error('请填写 1 至 100 个字符的清单名称')
  const result = summarizeSupplies(lines)
  if (!result.data.length || result.errors.length || result.data.length > supplyLimit)
    throw new Error('请先检查物料明细')
  // Preserve unrelated and legacy buckets verbatim, including custom field definitions.
  const libraries = knowledge.libraries ?? normalizeLibraries({}).libraries
  let library = libraries.find(item => item.id === libraryId)
  const next = { ...knowledge, libraries }
  if (!library) {
    library = listLibrary((libraries.at(-1)?.position ?? -1) + 1)
    const issue = validateLibrary(library, libraries)
    if (issue) throw new Error(issue)
    next.libraries = [...libraries, library]
  }
  const definitions = new Map(library.fields.map(field => [field.key, field]))
  if (definitions.get('items')?.kind !== 'textarea' || definitions.get('scope')?.kind !== 'select')
    throw new Error('常用物料清单的字段已变更，请先在资料库检查清单用途和物料明细')
  const records = knowledge[libraryId] || []
  const old = original && records.find(row => row.id === original.id)
  if (
    original &&
    (!projectId ||
      !old ||
      !belongs(old, projectId) ||
      old.updatedAt !== original.updatedAt ||
      old.fields.items !== original.fields.items ||
      old.title !== original.title)
  )
    throw new Error('原清单已变更，请重新打开或将本次修改另存为新清单')
  if (
    records.some(row => row !== old && belongs(row, projectId) && norm(row.title) === norm(title))
  )
    throw new Error('已有同名清单，请更换清单名称，原清单已保留')
  const now = new Date().toISOString()
  const record = {
    ...(old || {
      id: makeRecordId(),
      type: libraryId,
      author,
      description: '',
      tags: ['物料清单'],
      links: projectId ? [{ type: 'project', id: projectId, name: project.name }] : [],
      createdAt: now
    }),
    title,
    updatedAt: now,
    fields: {
      ...old?.fields,
      scope: projectId ? projectList : common,
      items: listText(result.data, !projectId)
    }
  }
  const issue = validateRecord(record, library, old)
  if (issue) throw new Error(issue)
  next[libraryId] = old ? records.map(item => (item === old ? record : item)) : [...records, record]
  return { next, record }
}

export function gearOptions(knowledge) {
  const fields = knowledge?.libraries?.find(lib => lib.id === 'lib_gear')?.fields || []
  const key = column => fields.find(field => aliases.get(header(field.label)) === column)?.key
  const unit = key('unit'),
    model = key('model') || 'model'
  return (knowledge?.lib_gear || []).flatMap(({ id, title, fields: values }) => {
    if (!clean(title) || ['已报废', '待维修'].includes(values?.status)) return []
    const row = {
      ...blankSupply(),
      name: clean(title),
      model: clean(values?.[model]),
      unit: unit ? clean(values?.[unit]) : ''
    }
    const detail = [row.model, values?.status, values?.quantity && `库存 ${values.quantity}`]
      .filter(Boolean)
      .join(' · ')
    return [{ id, label: row.name, detail, row }]
  })
}
