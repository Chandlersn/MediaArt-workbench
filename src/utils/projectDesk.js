import { reportTasks, stageTarget } from './projectReport.js'

export function projectTasks(project, report, materials = null) {
  if (!project || !report) return []
  const tasks = reportTasks(project, report)
  if (report.unassigned > 0) {
    tasks.unshift({ type: '报名', scope: '全部赛段', name: '未分配机构', value: report.unassigned, unit: '人',
      attention: true, label: '查看选手', target: { path: '/players', query: { project, missingOrg: '1' } } })
  }
  if (materials?.projectId !== project) return tasks
  const checks = []
  for (const stage of materials.stages) {
    const target = stage.name
      ? { path: '/intake', query: { project, stage: stage.name, tab: 'reminders' } }
      : stageTarget(project, '')
    const add = (name, value, label, to = target) => {
      if (value > 0) checks.push({ type: '资料', scope: stage.name || '未填赛段', name, value, unit: '人',
        attention: true, label: stage.name ? label : '查看选手', target: to })
    }
    add('缺少资料', stage.missingPeople, '查看缺件')
    add('同名资料待核对', stage.ambiguous, '核对归属')
    add('资料扫描失败', stage.failed, '重新核对')
    add('未配置资料要求', stage.unconfigured, '查看配置', stage.name ? { path: '/material-config' } : target)
  }
  return [...checks, ...tasks]
}
