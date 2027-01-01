import { batchTarget, percent, projectBrief, reportSheets, reportTasks, stageTarget } from '../../src/utils/projectReport.js'

describe('项目看板', () => {
  const project = { id: 'p / +1', name: '冬季展演' }
  const initials = {
    registered: 5, unscheduled: 1, scheduled: 6, present: 4, pending: 1, absent: 1, scored: 3,
    unscored: 1, advanced: 2, changed: 1
  }
  const certs = { active: 5, withdrawn: 1, received: 2, sent: 1, unpacked: 0, ready: 1, missingOrg: 1, missingWork: 2 }
  const report = {
    generatedAt: '2026-12-27T12:30:22+08:00',
    participation: { ...initials, stages: [{ ...initials, name: '决赛', startsAt: '2026-12-26T10:20', venue: '大厅' }], organizations: [] },
    certificates: { ...certs, batches: [{ ...certs, name: '第一批', id: 'b&2' }], awards: [{ name: '金奖', count: 5 }] },
    finance: { income: 185808, expense: 55404, categories: [{ name: '敏感分类' }] }
  }
  it('uses the correct denominators and never rounds incomplete progress up to 100%', () => {
    assert.equal(percent(0, 0), '—')
    assert.equal(percent(0, 2), '0%')
    assert.equal(percent(1, 3), '33%')
    assert.equal(percent(999, 1000), '99%')
    assert.equal(percent(2, 2), '100%')
  })

  it('prioritizes discrepancies and opens exact stage / batch filters', () => {
    const tasks = reportTasks(project.id, report)
    const task = name => tasks.find(t => t.name === name)
    assert.equal(tasks.length, 8)
    assert.ok(tasks.slice(0, 3).every(t => t.attention))
    assert.equal(task('待打包'), undefined)
    assert.deepEqual(task('已到场待记分').target, {
      path: '/events', query: { project: project.id, stage: '决赛', tab: 'scores', task: 'unscored' }
    })
    assert.deepEqual(task('缺收件机构').target, {
      path: '/certificates', query: { projectId: project.id, sessionId: 'b&2', reportIssue: 'org' }
    })
    assert.deepEqual(task('待签收').target, { path: '/delivery', query: { projectId: project.id, sessionId: 'b&2', pending: '1' } })
    assert.deepEqual(batchTarget(project.id, 'b&2').query, { projectId: project.id, sessionId: 'b&2' })
  })

  it('directs incomplete registrations to the project player list without selecting another stage', () => {
    const tasks = reportTasks(project.id, {
      participation: { stages: [{ name: '', unscheduled: 3 }] }, certificates: { batches: [] }
    })
    assert.equal(tasks.length, 1)
    assert.deepEqual(tasks[0].target, stageTarget(project.id, ''))
    assert.deepEqual(tasks[0].target, { path: '/players', query: { project: project.id, missingStage: '1' } })
  })

  it('exports numeric totals, names and times but omits routing keys, finance and private fields', () => {
    const brief = projectBrief(project, report)
    assert.match(brief, /12:30/)
    assert.match(brief, /待记分 1/)
    assert.match(brief, /有效证书 5 份/)
    const sheets = reportSheets(project, report)
    assert.equal(sheets.length, 6)
    assert.deepEqual(sheets.find(t => t.name === '赛段进度').data[1].slice(-2), ['2026-12-26 10:20', '大厅'])
    assert.equal(sheets.find(t => t.name === '制证交付').data[1][1], 5)
    assert.doesNotMatch(brief + JSON.stringify(sheets), /b&2|p \/ \+1|185808|55404|敏感分类|\/events|\/delivery/)
  })

  it('does not infer zero participation if access is restricted', () => {
    const limited = { generatedAt: report.generatedAt, certificates: report.certificates }
    assert.deepEqual(reportSheets(project, limited).map(tab => tab.name), ['项目概况', '待处理', '制证交付', '奖项分布'])
    assert.doesNotMatch(projectBrief(project, limited), /报名|到场|记分/)
  })
})
