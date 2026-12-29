import { artCategories, cleanCategory } from './artCategories.js'
import { fieldKey, fieldError, extraPrefix, extraHeader, fieldScopes } from './extraFields.js'
import { projectScenes } from './projectScenes.js'
import { previewRegistration, registrationValues } from './registration.js'
import { stagesFor } from './stages.js'

const text = (label, width = 18, hint) => ({ label, type: 'text', width, hint })
const choice = (label, options, suggest = false) => ({
  label,
  type: 'select',
  options,
  suggest,
  width: 20
})
const date = label => ({ label, type: 'date' })
const names = (options, fallback) => {
  const values = Array.isArray(options)
    ? options.filter(v => typeof v === 'string' && v.trim())
    : []
  return values.length ? [...new Set(values)] : fallback
}

export const importLabels = {
  players: '选手',
  organizations: '机构',
  projects: '项目',
  registration: '选手报名表'
}
export const scopeOf = kind => (kind === 'registration' ? 'players' : kind)

// A template contains field definitions only. Never embed contacts, roster entries or example records.
export function templateColumns(kind, { fields, config = {}, choices = {}, projectId = '' }) {
  let fixed
  if (kind === 'projects') {
    fixed = [
      text('项目名称', 28, '必填，已存在的项目会跳过'),
      choice(
        '项目类型',
        names(
          config.projectTypes,
          projectScenes.map(scene => scene.type)
        ),
        true
      ),
      choice('状态', names(config.statusList, ['筹备中', '进行中', '已结束', '已归档'])),
      date('开始日期'),
      date('结束日期'),
      text('负责人'),
      text('项目描述', 36),
      { label: '预算', type: 'number' }
    ]
  } else if (kind === 'organizations') {
    fixed = [
      text('机构名称', 28, '必填，已存在的机构会跳过'),
      choice(
        '机构类型',
        names(config.orgTypes, ['培训机构', '艺术团体', '设备供应商', '媒体合作', '场地提供']),
        true
      ),
      choice('合作级别', ['待评估', '潜在合作', '普通合作', '核心伙伴']),
      text('联系人'),
      text('联系电话', 22),
      text('地址', 32),
      text('备注', 30)
    ]
  } else {
    const registration = kind === 'registration'
    const project = choices.projects?.find(item => item.id === projectId)
    const stage = choice(
      registration ? '赛段' : '当前阶段',
      stagesFor(project, config.stages),
      true
    )
    const category = choice(
      registration ? '类别' : '艺术类别',
      artCategories(choices.artCategories),
      true
    )
    const level = text(registration ? '级别' : '专业等级')
    const group = fields.some(f => ['参赛组别', '组别'].includes(fieldKey(f.name)))
      ? []
      : [text('参赛组别', 20, '选填，例如 少年组。与专业等级分别填写。')]
    const contact = [
      text('联系电话', 20),
      text(registration ? '身份证号' : '身份证', 26, '按原号码输入，保留末位 X')
    ]
    const links = [
      text(registration ? '机构' : '所属机构', 24, '按系统中的机构全称填写'),
      text('所属项目', 26, '按系统中的项目全称填写')
    ]
    fixed = [
      text('姓名', 16, '必填'),
      choice('性别', ['男', '女']),
      ...(registration
        ? [...links, stage, category, level, ...group, ...contact]
        : [category, level, ...group, ...contact, links[1], links[0], stage]),
      text('备注', 30),
      text('作品名称', 32),
      text('指导老师', 20)
    ]
  }
  return [
    ...fixed,
    ...fields.map(field => ({
      label: extraHeader(field),
      type: field.type,
      width: Math.min(44, Math.max(22, field.name.length * 2 + 10)),
      options: field.options
    }))
  ]
}

const aliases = {
  players: {
    姓名: 'name 选手姓名',
    性别: 'gender',
    艺术类别: '类别 category',
    专业等级: '级别 level',
    [extraPrefix + '参赛组别']: '组别 参赛组别 分组 groupName',
    身份证: '身份证号 idCard',
    所属机构: '机构 机构名称',
    所属项目: '项目 项目名称',
    当前阶段: '阶段 赛段 stage',
    联系电话: '电话 phone',
    备注: 'note',
    作品名称: '作品名 workName',
    指导老师: '指导教师 instructor',
    project_id: 'projectId',
    org_id: 'orgId'
  },
  projects: {
    项目名称: '名称 name',
    项目类型: '类型 type',
    状态: '项目状态 status',
    负责人: '项目负责人 manager',
    项目描述: '描述 description',
    开始日期: '起始日期 start_date startDate',
    结束日期: '截止日期 end_date endDate',
    预算: 'budget'
  },
  organizations: {
    机构名称: '名称 name',
    机构类型: '类型 type',
    合作级别: '合作等级 级别 level',
    联系人: 'contact',
    联系电话: '电话 phone',
    地址: '机构地址 address',
    备注: '备注信息 note'
  }
}

export function unmatchedExtras(headers, fields, scope) {
  const current = new Set(fields.map(f => fieldKey(extraHeader(f))))
  if (scope === 'players') current.add(extraPrefix + '参赛组别')
  return headers.filter(key => key.startsWith(extraPrefix) && !current.has(fieldKey(key)))
}

// All three list imports share the same header contract regardless of file format.
export function inspectBatch(scope, { headers, rows }, fields) {
  const byAlias = new Map()
  for (const [key, words] of Object.entries(aliases[scope])) {
    for (const word of [key, ...words.split(' ')]) byAlias.set(fieldKey(word), key)
  }
  const byName = new Map(fields.map(f => [fieldKey(f.name), f]))
  const mapped = headers.map(header => {
    const key = header.trim()
    if (!key.startsWith(extraPrefix)) return byAlias.get(fieldKey(key))
    const name = key.slice(extraPrefix.length).trim()
    if (!name) throw new Error('自定义列缺少字段名称')
    const definition = byName.get(fieldKey(name))
    return definition ? extraHeader(definition) : extraPrefix + name
  })
  const keys = mapped.filter(Boolean).map(fieldKey)
  if (new Set(keys).size !== keys.length)
    throw new Error('存在重名或含义相同的列，请合并后重新预览')
  const required = scope === 'players' ? '姓名' : fieldScopes[scope].title + '名称'
  if (!mapped.includes(required))
    throw new Error('缺少「' + required + '」列，请核对模板类型和表头')
  const ignored = headers.filter((_, i) => !mapped[i])
  const unknown = unmatchedExtras(mapped.filter(Boolean), fields, scope)
  const notes = []
  if (ignored.length) notes.push('未识别的列不会导入：' + ignored.join('、'))
  if (unknown.length) notes.push('以下列不在当前常用字段中，将按文本保留：' + unknown.join('、'))
  const issues = []
  let issueCount = 0
  const records = rows.map((row, index) => {
    const result = {}
    let count = 0
    headers.forEach((header, i) => {
      const key = mapped[i]
      if (!key) return
      const value = String(row[header] ?? '')
      result[key] = value
      if (!key.startsWith(extraPrefix) || !value) return
      const name = key.slice(extraPrefix.length)
      const field = byName.get(fieldKey(name)) || { name, type: 'longText' }
      const problem =
        ++count > 100 ? '每条记录最多 100 个自定义字段' : fieldError(scope, { ...field, value }, [])
      if (problem && ++issueCount <= 10)
        issues.push(
          '第 ' +
            (index + 2) +
            ' 行「' +
            name +
            '」' +
            problem +
            (field.type === 'select' ? '，可选 ' + field.options.join('、') : '')
        )
    })
    return result
  })
  return { records, notes, issues, issueCount }
}

export function preparePlayers(records, context, project = '', source = {}) {
  if (project && !context.projects.some(item => item.id === project))
    throw new Error('当前项目已不可用，请返回列表重新选择项目')
  const entries = records.map((row, i) => ({
    values: registrationValues(row),
    source: '第 ' + (i + 2) + ' 行',
    ...source
  }))
  const checks = previewRegistration(entries, context, { project })
  const errors = []
  const rows = []
  for (const check of checks) {
    if (check.error) errors.push(check.source + '：' + check.error)
    else {
      check.player.category = cleanCategory(check.player.category)
      if (check.checked) rows.push(check.player)
    }
  }
  return { rows, errors, checks }
}
