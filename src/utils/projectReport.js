// Opening a delivery task preserves both project and batch, even for a shared batch.
export function stageTarget(project, stage, tab = 'attendance', task) {
  return stage
    ? { path: '/events', query: { project, stage, tab, ...(task && { task }) } }
    : { path: '/players', query: { project, missingStage: '1' } }
}

export const batchTarget = (projectId, sessionId) => ({ path: '/certificates', query: { projectId, sessionId } })

export function reportTasks(project, report) {
  const tasks = []
  function add(type, scope, name, value, unit, label, target, attention = false) {
    if (value > 0) tasks.push({ type, scope, name, value, unit, label, target, attention })
  }
  for (const stage of report.participation?.stages || []) {
    const event = (tab, task) => stageTarget(project, stage.name, tab, task)
    if (!stage.name) {
      add('报名', '未填赛段', '补充当前赛段', stage.unscheduled, '人', '查看选手', event(), true)
      continue
    }
    const scope = stage.name
    add('赛段', scope, '报名信息有变化', stage.changed, '人次', '核对名单', event('plan', 'changed'), true)
    add('赛段', scope, '待编排', stage.unscheduled, '人', '出场编排', event('plan', 'unscheduled'))
    add('赛段', scope, '待确认出勤', stage.pending, '人次', '现场签到', event('attendance', 'pending'))
    add('赛段', scope, '已到场待记分', stage.unscored, '人次', '成绩录入', event('scores', 'unscored'))
  }
  for (const batch of report.certificates.batches) {
    const sessionId = batch.id
    const ledger = reportIssue => ({ path: '/certificates', query: { projectId: project, sessionId, reportIssue } })
    const delivery = filter => ({ path: '/delivery', query: { projectId: project, sessionId, ...filter } })
    add('证书', batch.name, '缺作品名', batch.missingWork, '份', '补作品名', ledger('work'), true)
    add('证书', batch.name, '缺收件机构', batch.missingOrg, '份', '补收件机构', ledger('org'), true)
    add('交付', batch.name, '待打包', batch.unpacked, '份', '打包', delivery({ task: 'waiting' }))
    add('交付', batch.name, '已打包待交付', batch.ready, '份', '交付', delivery({ task: 'ready' }))
    add('交付', batch.name, '待签收', batch.sent, '份', '签收记录', delivery({ pending: '1' }))
  }
  return tasks.sort((a, b) => Number(b.attention) - Number(a.attention))
}

export function percent(n, total) {
  if (!total) return '—'
  if (n === total) return '100%'
  return Math.min(99, Math.round(n * 100 / total)) + '%'
}

export function reportTime(iso) {
  return iso.slice(0, 16).replace('T', ' ')
}

export function projectBrief(project, report) {
  const { participation: p, certificates: c } = report
  const lines = ['【' + project.name + '】项目简报 · ' + reportTime(report.generatedAt)]
  if (p) {
    lines.push('报名 ' + p.registered + ' 人，当前赛段待编排 ' + p.unscheduled + ' 人。')
    lines.push('累计编排 ' + p.scheduled + ' 人次，到场 ' + p.present + '，缺席 ' + p.absent +
      '，待确认 ' + p.pending + '。已记分 ' + p.scored + '，待记分 ' + p.unscored + '，晋级 ' + p.advanced + ' 人次。')
    if (p.changed) lines.push('有 ' + p.changed + ' 人次的报名信息需要核对。')
  }
  lines.push('有效证书 ' + c.active + ' 份，已签收 ' + c.received + '，待签收 ' + c.sent +
    '，待交付 ' + c.ready + '，待打包 ' + c.unpacked + '，缺收件机构 ' + c.missingOrg + '。')
  if (c.missingWork) lines.push('需补作品名 ' + c.missingWork + ' 份。')
  return lines.join('\n')
}

// Shared column definitions keep the exported counts consistent with the on-screen tables.
const attendance = [
  ['registered', '报名人数'], ['unscheduled', '待编排'], ['scheduled', '已编排'], ['present', '已到场'],
  ['absent', '缺席'], ['pending', '待确认'], ['scored', '已记分'], ['unscored', '待记分'],
  ['advanced', '晋级'], ['changed', '需核对']
]
const certificates = [
  ['active', '有效'], ['received', '已签收'], ['sent', '待签收'], ['ready', '待交付'],
  ['unpacked', '待打包'], ['missingOrg', '缺收件机构'], ['missingWork', '缺作品名'], ['withdrawn', '退赛']
]
const stageNote = '报名和待编排按选手当前赛段统计。出场、签到和成绩按历次编排累计人次，需核对的记录仍计入原场次。'
const batchNote = '按本项目有效证书份数统计，退赛单列。缺作品名可能与其他状态重叠。'
export function reportSections(project, report) {
  const { participation: p, certificates: c, finance } = report
  const tables = [{
    id: 'tasks', title: '待处理', rows: reportTasks(project, report),
    columns: [['type', '来源'], ['scope', '赛段 / 批次', 32], ['name', '事项', 24], ['value', '数量'], ['unit', '单位']],
    note: '同一人或证书可能涉及多项。交付按本项目和批次筛选，跨项目交付单请在完整批次中核对。'
  }]
  if (p) {
    tables.push({
      id: 'stages', title: '赛段进度', rows: p.stages,
      columns: [['name', '赛段', 18], ...attendance, ['startsAt', '开始时间', 22], ['venue', '场地', 24]],
      note: stageNote
    }, {
      id: 'orgs', title: '机构统计', rows: p.organizations, columns: [['name', '机构', 32], ...attendance],
      note: '按机构编号分组，报名使用当前所属机构，已编排人次归入排场时的机构。'
    })
  }
  tables.push({
    id: 'batches', title: '制证交付', rows: c.batches, columns: [['name', '证书批次', 32], ...certificates],
    note: batchNote
  }, {
    id: 'awards', title: '奖项分布', rows: c.awards, columns: [['name', '奖项', 32], ['count', '有效证书份数', 18]],
    note: '汇总本项目全部批次，按有效证书份数从多到少排列。'
  })
  if (finance) {
    tables.push({
      id: 'finance', title: '项目收支', rows: finance.categories,
      columns: [['name', '分类'], ['count', '笔数'], ['income', '收入'], ['expense', '支出'], ['net', '结余']],
      note: '仅统计本项目已关联记录。简报和 Excel 均不包含收支信息。' +
        (finance.invalid ? '另有 ' + finance.invalid + ' 笔记录缺少有效类型或金额，未计入。' : '')
    })
  }
  return tables
}

export function reportSheets(project, report) {
  const { participation: p, certificates: c } = report
  const overview = [['项目', project.name], ['项目状态', project.status || ''], ['生成时间', reportTime(report.generatedAt)]]
  if (p) overview.push(['赛事统计', stageNote], ...attendance.map(([key, name]) => [name, p[key]]))
  overview.push(['制证交付', batchNote], ...certificates.map(([key, name]) => [name, c[key]]))
  const sheets = [{ name: '项目概况', data: overview, widths: [20, 95] }]
  for (const table of reportSections(project.id, report)) {
    if (table.id === 'finance') continue
    const data = [table.columns.map(([, title]) => title)]
    for (const row of table.rows) {
      data.push(table.columns.map(([key]) => {
        if (key === 'startsAt') return reportTime(row.startsAt)
        if (key === 'name' && !row.name) return '未填赛段'
        return row[key]
      }))
    }
    sheets.push({ name: table.title, data, widths: table.columns.map(([, , width]) => width || 14) })
  }
  return sheets
}

export async function exportProjectReport(project, report) {
  const { utils, writeFile } = await import('xlsx')
  const workbook = utils.book_new()
  for (const { name, data, widths } of reportSheets(project, report)) {
    const sheet = utils.aoa_to_sheet(data)
    sheet['!cols'] = widths.map(wch => ({ wch }))
    if (name !== '项目概况' && data.length > 1) sheet['!autofilter'] = { ref: sheet['!ref'] }
    utils.book_append_sheet(workbook, sheet, name)
  }
  const safe = project.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80)
  writeFile(workbook, safe + '-项目报表-' + report.generatedAt.slice(0, 10) + '.xlsx')
}
