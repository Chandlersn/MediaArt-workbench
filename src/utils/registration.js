import { phone, idCard } from './formValidator.js'
import { openImportWorkbook } from './importSheet.js'
import { parseCsv, decodeCsv } from './importCsv.js'
import { extraPrefix, fieldError, fieldKey } from './extraFields.js'
import { stagesFor, stageError } from './stages.js'

const aliases = {
  name: '姓名 选手姓名 参赛选手姓名 学员姓名 学生姓名 参赛者姓名 参赛人 姓名全称 名字 姓名必填 name',
  gender: '性别 男女 gender',
  category: '类别 艺术类别 专业 参赛类别 参赛专业 科目 参赛科目 category',
  level: '级别 专业等级 等级 level',
  [extraPrefix + '参赛组别']: '组别 参赛组别 分组 groupName',
  phone: '电话 联系电话 手机 手机号 手机号码 联系方式 家长电话 家长手机号 家长联系电话 phone',
  idCard: '身份证 身份证号 身份证号码 证件号 证件号码 idcard',
  org: '机构 机构名称 所属机构 培训机构 单位 所属单位 学校 学校名称 选送单位 报送机构 代表队 org',
  project: '项目 项目名称 所属项目 赛事 赛事名称 活动名称 project',
  project_id: 'project_id projectId',
  org_id: 'org_id orgId',
  stage: '阶段 当前阶段 赛段 赛程 参赛阶段 stage',
  workName: '作品名称 作品名 workName',
  instructor: '指导教师 指导老师 instructor',
  note: '备注 说明 note'
}
const clean = value => String(value ?? '').trim()
// Count code points like the API, without expanding a whole oversized CSV cell.
const exceedsAwardLimit = value => value.length > 400 || (value.length > 200 && [...value].length > 200)
const normal = value => clean(value).normalize('NFKC').replace(/[\s*：:()【】]/gu, '').toLowerCase()
const columns = new Map(Object.entries(aliases).flatMap(([field, words]) => words.split(' ').map(w => [normal(w), field])))

// List imports have already checked duplicate headers and custom field definitions.
export function registrationValues(record) {
  const values = {}
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith(extraPrefix)) values[key] = value
    else if (columns.has(normal(key))) values[columns.get(normal(key))] = clean(value)
  }
  return values
}

export function readSheet(matrix, fileName, sheet = '') {
  const source = [fileName, sheet].filter(Boolean).join(' / ')
  const head = matrix.slice(0, 20).findIndex(row => row.some(cell => columns.get(normal(cell)) === 'name'))
  if (head === -1) throw new Error('前 20 行未找到姓名列')
  const fields = matrix[head].map(label => {
    const key = clean(label)
    if (!key.startsWith(extraPrefix)) return columns.get(normal(key))
    const name = key.slice(extraPrefix.length).trim()
    if (!name) throw new Error('自定义列缺少字段名称')
    return extraPrefix + name
  })
  const used = fields.filter(Boolean)
  if (new Set(used.map(fieldKey)).size !== used.length) throw new Error('存在重复的同义列，请合并后重试')
  const rows = []
  for (let i = head + 1; i < matrix.length; i++) {
    const input = matrix[i]
    if (!input?.some(v => clean(v))) continue
    const values = {}
    fields.forEach((field, j) => { if (field) values[field] = clean(input[j]) })
    if (!Object.values(values).some(Boolean) || /^(合计|总计|小计)(?:[:：\s\d]|$)/.test(values.name)) continue
    if (columns.get(normal(values.name)) === 'name') continue
    rows.push({ values, source: source + ' · 第 ' + (i + 1) + ' 行', sheet, base: fileName.replace(/\.[^.]+$/, '') })
  }
  if (!rows.length) throw new Error('未找到有效数据行')
  const ignored = matrix[head].filter((field, i) => clean(field) && !fields[i])
  return { rows, ignored }
}

export async function readRegistrations(files) {
  const entries = []
  const warnings = []
  function collect(file, sheet, parse) {
    try {
      const { rows, ignored } = readSheet(parse(), file, sheet)
      entries.push(...rows)
      if (ignored.length) warnings.push([file, sheet].filter(Boolean).join(' / ') + ' 未导入列 ' + ignored.join('、'))
    } catch (e) { warnings.push([file, sheet].filter(Boolean).join(' / ') + ' · ' + e.message) }
  }
  for (const file of files) {
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error('单表超过 16 MB，请拆分')
      const bytes = await file.arrayBuffer()
      if (/\.csv$/i.test(file.name)) {
        const text = decodeCsv(bytes)
        collect(file.name, '', () => parseCsv(text, { matrix: true }))
      } else if (/\.xlsx?$/i.test(file.name)) {
        for (const sheet of await openImportWorkbook(bytes)) {
          if (sheet.hidden) warnings.push(file.name + ' / ' + sheet.name + ' · 已跳过隐藏工作表')
          else collect(file.name, sheet.name, sheet.read)
        }
      } else throw new Error('仅支持 Excel 和 CSV')
    } catch (e) { warnings.push(file.name + ' · ' + e.message) }
  }
  return { entries, warnings }
}

function lookup(list) {
  const index = new Map()
  const ids = new Map()
  for (const item of list) {
    const key = normal(item.name)
    index.set(key, index.has(key) ? null : item.id)
    ids.set(String(item.id), key)
  }
  return (name, id) => {
    if (!id) return index.get(normal(name))
    return ids.has(id) && (!name || ids.get(id) === normal(name)) ? id : undefined
  }
}

export function previewRegistration(entries, context, defaults = {}) {
  const definitions = new Map((context.extraDefaults || []).map(f => [fieldKey(f.name), f]))
  const orgs = lookup(context.organizations)
  const projects = lookup(context.projects)
  const starts = new Map(context.projects.map(p => [p.id, stagesFor(p, context.commonStages)[0]]))
  const commonStart = stagesFor(null, context.commonStages)[0]
  const identity = (name, org, project) => JSON.stringify([normal(name), org || '', project || ''])
  const seen = new Set(context.players.map(p => identity(p.name, p.orgId, p.projectId)))
  const cards = new Set(context.players.filter(p => p.idCard).map(p => identity(p.idCard, '', p.projectId)))
  return entries.map(({ values, source, sheet, base }, index) => {
    const { org, project, org_id: orgId, project_id: projectId, workName = '', instructor = '', ...player } = values
    const issues = []
    const extras = []
    for (const key of Object.keys(player)) {
      if (!key.startsWith(extraPrefix) || !player[key]) continue
      const name = key.slice(extraPrefix.length)
      const value = player[key]
      const definition = definitions.get(fieldKey(name)) ?? { name, type: 'longText' }
      const message = fieldError('players', { ...definition, value }, [])
      if (message) issues.push('「' + name + '」' + message)
      extras.push([name, value])
    }
    if (extras.length > 100) issues.push('自定义字段最多 100 个')
    if (!player.name) issues.push('缺少姓名')
    else if (/[<>:"/\\|?*\p{Cc}]|\.\.|\.$/u.test(player.name)) issues.push('姓名包含归档不支持的字符')
    player.project_id = project || projectId ? projects(project, projectId) : defaults.project || ''
    const otherProject = Boolean(defaults.project && player.project_id && player.project_id !== defaults.project)
    const inferred = [...new Set([sheet, base].filter(Boolean).map(s => orgs(s)).filter(v => v !== undefined))]
    if (org || orgId) player.org_id = orgs(org, orgId)
    else if (inferred.length > 1 || inferred.includes(null)) issues.push('表名对应多个机构')
    else player.org_id = inferred[0] || (!otherProject && defaults.org) || ''
    if ((org || orgId) && !player.org_id) issues.push('机构不存在、重名或编号不符 · ' + (org || orgId))
    if ((project || projectId) && !player.project_id) issues.push('项目不存在、重名或编号不符 · ' + (project || projectId))
    if (player.project_id && !starts.has(player.project_id)) issues.push('默认项目已不可用，请重新选择')
    if (!player.stage && defaults.stage === '' && !otherProject) {
      player.stage = ''
      issues.push('请选择默认赛段')
    } else player.stage ||= (!otherProject && defaults.stage) || starts.get(player.project_id) || commonStart
    if (player.stage && stageError(player.stage)) issues.push(stageError(player.stage))
    if (phone(player.phone)) issues.push('电话格式有误')
    if (idCard(player.idCard)) issues.push('身份证无效，请使用文本格式')
    if (workName || instructor) {
      player.customFields = {}
      if (workName) player.customFields.workName = workName
      if (instructor) player.customFields.instructor = instructor
      if (exceedsAwardLimit(workName) || exceedsAwardLimit(instructor)) {
        issues.push('作品名称和指导老师各限 200 字')
      }
    }
    const key = identity(player.name, player.org_id, player.project_id)
    const card = player.idCard && identity(player.idCard, '', player.project_id)
    const duplicate = seen.has(key) || Boolean(card && cards.has(card))
    if (!issues.length) {
      seen.add(key)
      if (card) cards.add(card)
    }
    return { index, source, player, extras, error: issues.join('，'), duplicate, review: otherProject, checked: !issues.length && !duplicate && !otherProject }
  })
}
