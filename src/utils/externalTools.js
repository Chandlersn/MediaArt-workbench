import {
  ensure, record, validText, isOffset, projects, batches, progress, queue, materials, risks, certificates
} from './externalToolResults.js'

// One allowlist controls consent text, exact arguments, local requests and public projections.
// No endpoint, action name or result selector comes from a client.
const project = ['projectId']
const certificateScope = { required: ['projectId', 'sessionId'], optional: ['award', 'round'] }
const report = { required: project, path: 'project-tasks', matches: data => !!data.report }
const tools = new Map([
  ['mediaart_list_projects', {
    label: '查找项目', optional: ['query', 'offset'], action: 'list_projects', select: projects
  }],
  ['mediaart_list_batches', {
    label: '列出证书批次', required: project, optional: ['offset'], action: 'list_batches', select: batches
  }],
  ['mediaart_project_progress', { ...report, label: '汇总项目进度', select: progress }],
  ['mediaart_project_tasks', { ...report, label: '列出项目待办', select: queue }],
  ['mediaart_project_risks', {
    label: '核对疑似重复报名、漏分和晋级记录', required: project, path: 'project-risks', select: risks
  }],
  ['mediaart_check_materials', {
    label: '核对本地资料缺件', required: project, optional: ['stage'], path: 'material-check', select: materials,
    matches: (data, args) => data.stage === (args.stage || '')
  }],
  ['mediaart_check_certificates', {
    ...certificateScope, label: '检查证书缺项', action: 'check_certificates', select: certificates
  }],
  ['mediaart_open_review', {
    ...certificateScope, label: '打开名单核对页', action: 'prepare_review', select: certificates
  }]
])

export const toolLabel = name => tools.get(name)?.label || ''

export function validateTool(name, args) {
  const spec = tools.get(name)
  if (!spec || !record(args)) return false
  const { required = [], optional = [] } = spec
  const keys = Reflect.ownKeys(args)
  return required.every(key => keys.includes(key)) && keys.every(key => {
    if (!required.includes(key) && !optional.includes(key)) return false
    const field = Object.getOwnPropertyDescriptor(args, key)
    if (!field.enumerable || !('value' in field)) return false
    return key === 'offset' ? isOffset(field.value) : validText(field.value, key === 'query' ? 200 : 500)
  })
}

export function toolRequest(name, args) {
  ensure(validateTool(name, args))
  const { path, action } = tools.get(name)
  if (path) return { path: '/api/data/' + path + '?' + new URLSearchParams(args) }
  return { path: '/api/data/external-tools', body: { action, ...args } }
}

export function matchesToolScope(name, args, data) {
  const spec = tools.get(name)
  return !!spec && (!spec.path || (data?.projectId === args.projectId && (!spec.matches || spec.matches(data, args))))
}

export function publicToolResult(name, data) {
  ensure(tools.has(name) && record(data) && data.success === true)
  return tools.get(name).select(data)
}
