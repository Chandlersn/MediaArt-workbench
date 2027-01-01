import { extraHeader, extraPrefix, fieldKey } from '../../utils/extraFields.js'
import { estimateCells, estimateColumns, exportFactors } from '../../utils/costEstimates.js'
import { normalizeLibraries } from '../../utils/businessLibraries.js'

// 字段中文名映射（未收录的字段回退显示原始键名，保证新字段不会被静默漏掉）
const PROJECT_FIELD_LABELS = {
  name: '项目名称', type: '项目类型', status: '项目状态', manager: '负责人',
  startDate: '开始日期', endDate: '结束日期', budget: '预算', description: '描述', orgIds: '关联机构',
  stageNames: '项目专用阶段', id: 'ID'
}
const ORG_FIELD_LABELS = {
  name: '机构名称', type: '机构类型', level: '合作等级', contact: '联系人',
  phone: '联系电话', address: '机构地址', note: '备注', id: 'ID'
}
const PLAYER_FIELD_LABELS = {
  name: '姓名', gender: '性别', category: '艺术类别', level: '专业等级',
  phone: '联系电话', idCard: '身份证号', orgId: '所属机构', projectId: '所属项目',
  stage: '赛段', stageHistory: '赛段历史', note: '备注', customFields: '报名信息（作品与指导老师等）',
  id: 'ID'
}

export const sections = [
  { key: 'projects', title: '项目', labels: PROJECT_FIELD_LABELS },
  { key: 'organizations', title: '机构', labels: ORG_FIELD_LABELS },
  { key: 'players', title: '选手', labels: PLAYER_FIELD_LABELS },
  { key: 'finances', title: '财务' },
  { key: 'knowledge', title: '业务资料库' }
]

export const configurable = sections.filter(section => section.labels)

// Use a union so fields present only in later records remain selectable.
export function buildFields(records, labels) {
  const keys = new Set()
  const extra = new Map()
  for (const record of records || []) {
    if (record && typeof record === 'object') {
      for (const key of Object.keys(record)) keys.add(key)
      for (const field of record.extraFields || []) {
        const key = fieldKey(field.name)
        if (!extra.has(key)) extra.set(key, extraHeader(field))
      }
    }
  }
  keys.delete('createdAt')
  keys.delete('updatedAt')
  keys.delete('extraFields')
  const fields = []
  for (const [key, label] of Object.entries(labels)) {
    if (keys.delete(key)) fields.push({ key, label })
  }
  for (const key of [...keys].sort()) fields.push({ key, label: key })
  for (const label of extra.values()) fields.push({ key: label, label })
  return fields
}

function escapeCell(value) {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)
  return /[,"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
}

const line = cells => cells.map(escapeCell).join(',')
const nameMap = records => new Map(records.map(r => [r.id, r.name]))

export async function exportCSV(dataService, selected, fields = {}) {
  const keys = sections.map(s => s.key).filter(key =>
    selected[key] || (selected.finances && ['projects', 'organizations'].includes(key)))
  if (!keys.length) return ''
  // Recheck access on confirmation. Column discovery never authorizes a later download.
  await dataService.load(keys)
  const output = []
  // getData returns a deep copy. Reuse each section for financial name lookups.
  const names = {}

  for (const { key, title, labels } of configurable) {
    if (!selected[key] || !fields[key]?.length) continue
    const rows = dataService.getData(key)
    if (!rows.length) continue
    if (selected.finances && (key === 'projects' || key === 'organizations')) names[key] = nameMap(rows)
    const columns = Array.from(fields[key])
    output.push('=== ' + title + '数据 ===', line(columns.map(k => Object.hasOwn(labels, k) ? labels[k] : k)))
    const custom = columns.map(k => k.startsWith(extraPrefix) ? fieldKey(k.slice(extraPrefix.length)) : null)
    for (const row of rows) {
      const values = new Map((row.extraFields || []).map(field => [fieldKey(field.name), field.value]))
      output.push(line(columns.map((k, index) => {
        if (!custom[index]) return Object.hasOwn(row, k) ? row[k] : ''
        const value = values.get(custom[index]) ?? ''
        // Spreadsheets must not evaluate user-supplied text as formulas.
        return /^\s*[=+@-]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value) ? "'" + value : value
      })))
    }
    output.push('')
  }

  if (selected.finances) {
    const finances = dataService.getData('finances')
    if (finances.length) {
      const orgs = names.organizations ?? nameMap(dataService.getData('organizations'))
      const projects = names.projects ?? nameMap(dataService.getData('projects'))
      const extended = finances.some(f => f.costDetail)
      const withSources = finances.some(f => f.costDetail?.estimate)
      output.push('=== 财务数据 ===', 'ID,类型,分类,金额,日期,关联机构,关联项目,摘要,备注' + (extended ? ',单据,状态,人员,阶段,商户,凭证索引,数量,次数,单价,加班费,登记日期,消费日期,来源测算,分摊序号,明细备注,数量来源,次数来源,人员识别标签,计费单位' : '') +
        (withSources ? ',' + estimateColumns.join(',') : ''))
      for (const f of finances) {
        const d = f.costDetail || {}
        const factors = exportFactors(d)
        output.push(line([f.id, f.type, f.category, f.amount, f.date,
          orgs.get(f.orgId), projects.get(f.projectId), f.title, f.note,
          ...(extended ? [d.kind,d.status,d.person,d.stage,d.vendor,d.receipt,factors.qty,factors.times,d.unit,d.extra,d.submitted || f.date,d.occurred,d.planId,d.planId ? d.part || 1 : '',d.memo,d.qtyBasis,d.timesBasis,d.personLabel,factors.label] : []),
          ...(withSources ? estimateCells(f) : [])]))
      }
      output.push('')
    }
  }

  if (selected.knowledge) {
    const data = normalizeLibraries(dataService.getData('knowledge'))
    const populated = data.libraries.filter(lib => data[lib.id]?.length)
    if (populated.length) {
      output.push('=== 业务资料库 ===', 'ID,资料库,标题,说明,记录人,日期,标签,内容,关联,分组')
    }
    for (const lib of populated) {
      const labels = new Map(lib.fields.map(f => [f.key, f.label]))
      for (const item of data[lib.id]) {
        const date = String(item.date || item.updatedAt || item.createdAt || '').slice(0, 10)
        const values = Object.entries(item.fields || {}).map(([key,value]) => [labels.get(key) || key, value])
        output.push(line([item.id, lib.name, item.title, item.description, item.author, date,
          item.tags || [], Object.fromEntries(values), item.links || [], lib.group]))
      }
    }
  }
  return output.length ? '\uFEFF' + output.join('\n') + '\n' : ''
}
