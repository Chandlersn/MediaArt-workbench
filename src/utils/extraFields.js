export const fieldScopes = {
  projects: {
    title: '项目', section: 'projectFieldDefaults', example: '活动场地、主办单位',
    builtins: '项目名称 项目类型 项目状态 合作机构 项目负责人 开始日期 结束日期 预算 项目描述'
  },
  organizations: {
    title: '机构', section: 'organizationFieldDefaults', example: '统一社会信用代码、开票抬头',
    builtins: '机构名称 机构类型 合作等级 联系人 联系电话 机构地址 备注 备注信息'
  },
  players: {
    title: '选手', section: 'playerFieldDefaults', example: '学校、年级、服装尺码',
    builtins: '姓名 性别 艺术类别 专业等级 所属项目 所属机构 联系电话 身份证 身份证号 当前阶段 备注 备注信息 作品名 作品名称 指导老师'
  }
}

export const fieldTypes = [
  { value: 'text', label: '单行文本' },
  { value: 'longText', label: '多行文本' },
  { value: 'number', label: '数字' },
  { value: 'date', label: '日期' },
  { value: 'select', label: '下拉单选' },
  { value: 'boolean', label: '是 / 否' }
]

export const fieldKey = name => name.normalize('NFKC').trim().toLowerCase()
export const extraPrefix = '自定义·'
export const extraHeader = field => extraPrefix + field.name
export function csvTemplate(headers, fields) {
  return [headers, ...fields.map(field => '"' + extraHeader(field).replaceAll('"', '""') + '"')].join(',')
}
export const fieldOptions = text => text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
export const definitionOf = ({ name, type, options }) => type === 'select'
  ? { name, type, options: [...options] } : { name, type }
export const blankField = field => ({ ...definitionOf(field), value: '' })

export function valueError({ value, type, options }) {
  if (value === '') return ''
  if (typeof value !== 'string' || value.includes('\0')) return '请输入有效内容'
  const limit = type === 'longText' ? 4000 : 500
  if ([...value].length > limit) return '最多可以填写 ' + limit + ' 个字符'
  if (type === 'number' && !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return '请输入数字，可包含小数'
  if (type === 'boolean' && !['是', '否'].includes(value)) return '请选择是或否'
  if (type === 'select' && !options?.includes(value)) return '请重新选择可用选项或清空内容'
  if (type === 'text' && /[\r\n]/.test(value)) return '请切换为多行文本'
  if (type === 'date') {
    const date = new Date(value)
    if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== value) return '请输入有效日期'
  }
  return ''
}

function validLabel(label, length) {
  return typeof label === 'string' && !!label.trim() && label === label.trim() &&
    [...label].length <= length && ![...label].some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
}

export function fieldError(scope, field, otherRows) {
  if (!validLabel(field.name, 60)) return '请填写字段名称，最多 60 个字符'
  const key = fieldKey(field.name)
  if (fieldScopes[scope].builtins.split(' ').includes(key)) return '名称与已有的固定字段重复，请换一个名称'
  if (otherRows.some(row => fieldKey(row.name) === key)) return '已存在同名字段，请换一个名称'
  if (!fieldTypes.some(t => t.value === field.type)) return '请选择字段类型'
  if (field.type === 'select') {
    const options = field.options
    if (!Array.isArray(options) || !options.length) return '请至少填写一个选项'
    if (options.length > 100 || options.some(opt => !validLabel(opt, 80))) return '最多 100 个选项，每项最多 80 个字符'
    if (new Set(options.map(fieldKey)).size !== options.length) return '下拉选项不能重复'
  }
  return valueError(field)
}

// Defining, renaming or unpinning a default never rewrites another record.
export function updateDefaults(defaults, previousName, field, pinned) {
  const before = previousName && fieldKey(previousName)
  const key = fieldKey(field.name)
  const next = defaults.slice()
  const index = next.findIndex(row => fieldKey(row.name) === before)
  if (index >= 0) next.splice(index, 1)
  if (pinned) {
    if (next.some(row => fieldKey(row.name) === key)) throw new Error('该名称已有常用字段，可从常用字段直接添加')
    if (next.length >= 100) throw new Error('常用字段最多 100 个')
    next.splice(index < 0 ? next.length : index, 0, definitionOf(field))
  }
  return next
}
