import { taskContext, taskLink, taskProgress } from '../../src/utils/taskNavigation.js'
import { projectTasks } from '../../src/utils/projectDesk.js'
import { stageTarget } from '../../src/utils/projectReport.js'

const project = '春季 /+1'
const data = {
  success: true, projectId: project,
  report: {
    unassigned: 4,
    participation: { stages: [
      { name: '初赛', changed: 1, unscheduled: 2, pending: 5, unscored: 8 },
      { name: '复赛', unscored: 3 }
    ] },
    certificates: { batches: [
      { name: '首批', id: 'a', ready: 4, unpacked: 1, sent: 1 },
      { name: '首批', id: 'b', ready: 5 }
    ] }
  }
}
const targets = projectTasks(project, data.report).map(task => task.target)
const route = (task, scope, category) => taskLink(targets.find(({ query: q }) =>
  q.task === task && (q.stage || q.sessionId) === scope), 'desk', category)

describe('项目待办连续处理', () => {
  it('按具体事项和范围匹配，相同页签、同名批次互不混淆', () => {
    assert.deepEqual(targets.filter(t => t.path === '/events').map(t => t.query.task),
      ['changed', 'unscheduled', 'pending', 'unscored', 'unscored'])
    assert.equal(taskProgress(route('changed', '初赛'), data).next.query.task, 'unscheduled')
    assert.equal(taskProgress(route('unscored', '初赛'), data).next.query.stage, '复赛')
    assert.equal(taskProgress(route('waiting', 'a'), data).next.query.task, 'ready')
    assert.equal(taskProgress(route('ready', 'b'), data).current.value, 5)
    assert.equal(taskProgress(route('ready', 'a'), data).next.query.pending, '1')
  })

  it('保留首页分类，按最新数量跳过已完成任务，看板不加入首页专属待办', () => {
    const selected = route('unscored', '复赛', '赛段')
    assert.deepEqual(taskContext(selected).back, { path: '/', query: { project, queue: '赛段' } })
    assert.deepEqual(taskProgress(selected, data).next, route('changed', '初赛', '赛段'))
    const fresh = { ...data, report: { ...data.report, participation: { stages: [] } } }
    assert.ok(!taskProgress(selected, fresh).current && !taskProgress(selected, fresh).next)
    const report = taskLink(targets.at(-1), 'report')
    assert.deepEqual(taskContext(report).back, { path: '/reports', query: { project, sheet: 'tasks' } })
    assert.equal(taskProgress(report, data).next.query.task, 'changed')
    assert.equal(taskProgress(route('ready', 'b'), data).next.query.missingOrg, '1')
    const only = { ...data, report: { certificates: { batches: [data.report.certificates.batches[1]] } } }
    assert.ok(!taskProgress(report, only).next)
  })

  it('忽略普通导航、非法来源和不匹配的范围，项目消失时不能跳转到默认项目', () => {
    const event = route('pending', '初赛')
    assert.equal(taskContext(stageTarget(project, '初赛')), undefined)
    for (const patch of [{ origin: 'other' }, { stage: ['x'] }, { project: '' }, { tab: 'plan' }, { task: 'toString' }]) {
      assert.equal(taskContext({ ...event, query: { ...event.query, ...patch } }), undefined)
    }
    assert.throws(() => taskProgress(event, { ...data, projectId: 'other' }))
    assert.throws(() => taskProgress(event, { ...data, report: null }))
    assert.throws(() => taskProgress(event, { ...data, report: { certificates: { batches: [] } } }))
    assert.throws(() => taskProgress(event, { ...data, success: false }))
  })
})
