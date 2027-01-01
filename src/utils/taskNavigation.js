import { projectTasks } from './projectDesk.js'
import { reportTasks } from './projectReport.js'
import { taskTabs } from './eventTasks.js'

const present = value => typeof value === 'string' && !!value.trim()

function taskType(path, q) {
  if (path === '/events' && present(q.stage) && present(q.task) &&
      Object.hasOwn(taskTabs, q.task) && taskTabs[q.task] === q.tab) return '赛段'
  if (path === '/players' && (q.missingOrg === '1') !== (q.missingStage === '1')) return '报名'
  if (!present(q.sessionId)) return
  if (path === '/certificates' && ['work', 'org'].includes(q.reportIssue)) return '证书'
  if (path === '/delivery' && (q.pending === '1' ? !q.task : ['waiting', 'ready'].includes(q.task))) return '交付'
}

// Only known task destinations participate. A return URL is never supplied by the caller.
export function taskContext({ path, query: q }) {
  if (!q || !['desk', 'report'].includes(q.origin)) return
  const type = taskType(path, q)
  const project = path === '/players' || path === '/events' ? q.project : q.projectId
  if (!type || !present(project)) return
  const desk = q.origin === 'desk'
  const category = desk && q.category === type ? type : ''
  const back = desk
    ? { path: '/', query: { project, queue: category || 'all' } }
    : { path: '/reports', query: { project, sheet: 'tasks' } }
  return { project, desk, category, back, type }
}

export function taskLink(target, origin, category) {
  if (!target.query || !taskType(target.path, target.query)) return target
  const query = { ...target.query, origin }
  if (origin === 'desk' && category && category !== '全部') query.category = category
  return { path: target.path, query }
}

// Rebuild from the authorized server response. Never advance by a cached row index:
// the task may have vanished, or another stage in the same project may have changed.
export function taskProgress(route, result) {
  const ctx = taskContext(route)
  if (!ctx || !result?.success || result.projectId !== ctx.project || !result.report ||
      (['赛段', '报名'].includes(ctx.type) && !result.report.participation)) {
    throw new Error('无法核对当前项目进度')
  }
  const list = ctx.desk ? projectTasks(ctx.project, result.report) : reportTasks(ctx.project, result.report)
  const tasks = ctx.category ? list.filter(item => item.type === ctx.category) : list
  const index = tasks.findIndex(({ target }) => target.path === route.path &&
    Object.entries(target.query).every(([key, value]) => route.query[key] === value))
  const current = tasks[index]
  const next = index < 0 ? tasks[0] : tasks.length > 1 ? tasks[(index + 1) % tasks.length] : null
  return { current, next: next && taskLink(next.target, route.query.origin, ctx.category) }
}
