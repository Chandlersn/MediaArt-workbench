import { projectTasks } from '../../src/utils/projectDesk.js'
import { publicToolResult } from '../../src/utils/externalTools.js'

const project = '项目 /+1'
const counts = { registered: 5, ready: 1, missingPeople: 1, missingItems: 3, unconfigured: 1, failed: 1, ambiguous: 1 }
const scan = { success: true, projectId: project, ...counts, stage: '初赛', stages: [{ name: '初赛', ...counts, path: 'private' }] }
const batch = { name: '首批', id: 's', active: 3, withdrawn: 1, received: 0, missingOrg: 0, missingWork: 1,
  unpacked: 1, ready: 1, sent: 1 }
const report = { unassigned: 1, certificates: { ...batch, batches: [batch] } }
describe('首页项目待办', () => {
  it('报名、交付、签收均锁定项目，核对未完成时不推断缺件', () => {
    const list = projectTasks(project, report, { ...scan, projectId: 'other' })
    assert.equal(list.length, 5)
    assert.deepEqual(list[0].target.query, { project, missingOrg: '1' })
    const delivery = list.filter(t => t.type === '交付')
    assert.equal(delivery.length, 3)
    assert.deepEqual(delivery[2].target.query, { sessionId: 's', pending: '1', projectId: project })
    assert.ok(delivery.every(t => t.target.query.projectId === project && !t.label.includes('整批')))
  })

  it('资料状态单列，缺件入口携带赛段', () => {
    const list = projectTasks(project, report, scan)
    assert.deepEqual(list[0].target.query, { project, stage: '初赛', tab: 'reminders' })
    assert.equal(list[0].value, 1)
    assert.equal(list.filter(t => t.type === '资料').length, 4)
    assert.equal(list[3].target.path, '/material-config')
    assert.deepEqual(projectTasks(project, null), [])
  })

  it('外部只返回允许的任务和人数，拒绝错误范围和统计值', () => {
    const queue = publicToolResult('mediaart_project_tasks', { success: true, projectId: project, report })
    assert.equal(queue.participationAvailable, false)
    assert.equal(queue.tasks.length, 4)
    assert.ok(!JSON.stringify(queue).includes('target'))
    const material = data => publicToolResult('mediaart_check_materials', data)
    assert.ok(!JSON.stringify(material(scan)).includes('private'))
    assert.throws(() => material({ ...scan, stage: '复赛' }))
    assert.throws(() => material({ ...scan, ready: 2 }))
    assert.throws(() => material({ ...scan, stages: [{ ...scan.stages[0], failed: 0 }] }))
  })
})
