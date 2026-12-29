import { get, fetchWithAuth } from './http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { loadPlayerView } from './dataService.js'
import { fieldScopes, csvTemplate } from '../utils/extraFields.js'
import {
  importLabels,
  scopeOf,
  templateColumns,
  preparePlayers,
  inspectBatch
} from '../utils/importTemplates.js'
import { parseCsv, decodeCsv, newImportId } from '../utils/importCsv.js'
import { openImportWorkbook } from '../utils/importSheet.js'

// Do not reuse a page's writable snapshot. Capture definitions and their revision from one response.
async function fieldSnapshot(kind, includeConfig = false) {
  const section = fieldScopes[scopeOf(kind)].section
  const { data } = await get(
    '/api/data/load?sections=' + section + (includeConfig ? ',config' : '')
  )
  const fields = data?.[section]?.fields
  const revision = data?._revisions?.[section]
  if (!revision || !Array.isArray(fields)) {
    throw new Error('无法读取最新常用字段，请检查查看权限后重试')
  }
  return { fields, revision, config: data.config }
}

export async function playerImportSnapshot() {
  const { view, data } = await get(
    '/api/data/load?sections=config,organizations,playerFieldDefaults,players,projects&view=playerImport'
  )
  if (
    view !== 'playerImport' ||
    !data?.revision ||
    !data.rosterRevision ||
    ![data.fields, data.players, data.projects, data.organizations, data.commonStages].every(
      Array.isArray
    )
  )
    throw new Error('无法核对最新名单和字段，请刷新后重试')
  return {
    ...data,
    extraDefaults: data.fields,
    orgNames: new Map(data.organizations.map(o => [o.id, o.name])),
    projectNames: new Map(data.projects.map(p => [p.id, p.name]))
  }
}

async function playerChoices() {
  const choices = await loadPlayerView(true)
  if (!choices) throw new Error('无法读取最新项目与机构，请刷新后重试')
  return choices
}

function checkSession(session) {
  if (session !== getAuthSession()) throw new Error('账号已切换，请重新操作')
}

export async function downloadImportTemplate(kind, format, projectId = '') {
  const session = getAuthSession()
  const excel = format === 'xlsx'
  const [snapshot, choices, workbook] = await Promise.all([
    fieldSnapshot(kind, excel),
    excel && scopeOf(kind) === 'players' ? playerChoices() : undefined,
    excel ? import('./importWorkbook.js') : undefined
  ])
  checkSession(session)
  const columns = templateColumns(kind, { ...snapshot, choices, projectId })
  const label = importLabels[kind]
  const registration = kind === 'registration'
  let blob
  if (excel) {
    const sheetName = registration ? '报名名单' : label + '名单'
    blob = new Blob([workbook.buildImportWorkbook(columns, sheetName)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    })
  } else {
    const fixed = columns.slice(0, columns.length - snapshot.fields.length).map(c => c.label)
    blob = new Blob(['\uFEFF', csvTemplate(fixed.join(','), snapshot.fields)], {
      type: 'text/csv;charset=utf-8'
    })
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = label + (registration ? '模板.' : '导入模板.') + format
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return snapshot
}

async function readBatchFile(file) {
  if (file.size > 16 * 1024 * 1024) throw new Error('文件超过 16 MB，请拆分后导入')
  const bytes = await file.arrayBuffer()
  if (/\.csv$/i.test(file.name)) return parseCsv(decodeCsv(bytes))
  if (!/\.xlsx?$/i.test(file.name)) throw new Error('请选择 Excel 或 CSV 文件')
  const sheets = (await openImportWorkbook(bytes)).filter(sheet => !sheet.hidden)
  if (sheets.length !== 1) throw new Error('请使用一张可见工作表，多个报名表可到「报名与资料」合并')
  const table = sheets[0].read()
  const [header, ...body] = table.filter(row => row.some(value => String(value).trim()))
  if (!body.length) throw new Error('没有可导入的数据行，请填写模板后重试')
  const headers = header.map(v => String(v).trim())
  while (headers.length && !headers.at(-1)) headers.pop()
  if (!headers.length || headers.some(h => !h) || new Set(headers).size !== headers.length) {
    throw new Error('表头为空或重复，请检查模板')
  }
  const rows = body.map(row => {
    if (row.slice(headers.length).some(v => String(v).trim()))
      throw new Error('数据列缺少表头，请核对模板')
    return Object.fromEntries(headers.map((h, i) => [h, String(row[i] ?? '')]))
  })
  return { headers, rows, sheet: sheets[0].name }
}

export async function previewBatch(scope, file, projectId = '') {
  const session = getAuthSession()
  const players = scope === 'players'
  const [table, snapshot] = await Promise.all([
    readBatchFile(file),
    players ? playerImportSnapshot() : fieldSnapshot(scope)
  ])
  checkSession(session)
  const { records, issues, notes, issueCount } = inspectBatch(scope, table, snapshot.fields)
  const { rows, errors, checks } = players
    ? preparePlayers(records, snapshot, projectId, {
        sheet: table.sheet,
        base: file.name.replace(/\.[^.]+$/, '')
      })
    : { rows: records, errors: [] }
  return {
    headers: table.headers,
    sample: players ? table.rows : table.rows.slice(0, 5),
    checks,
    projectNames: snapshot.projectNames,
    orgNames: snapshot.orgNames,
    defaultProject: snapshot.projectNames?.get(projectId),
    rosterRevision: snapshot.rosterRevision,
    rows,
    errors,
    issues,
    issueCount,
    notes,
    session,
    scope,
    fieldRevision: snapshot.revision,
    id: newImportId()
  }
}

export async function submitBatch(batch, send = fetchWithAuth) {
  const { scope, rows, errors, issues, id, fieldRevision, rosterRevision, session } = batch
  if (issues.length) throw new Error('请修正模板内容并重新预览')
  if (!rows.length) return { success: true, imported: 0, failed: errors.length, errors }
  checkSession(session)
  const response = await send('/api/import-' + scope, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Import-Id': id },
    body: JSON.stringify({ [scope]: rows, fieldRevision, rosterRevision })
  })
  const data = await response.json()
  checkSession(session)
  if (!data.success) return data
  return {
    ...data,
    failed: errors.length + (data.failed || 0),
    errors: [...errors, ...(data.errors || [])]
  }
}
