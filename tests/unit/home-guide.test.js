import assert from 'node:assert/strict'
import { overviewMode, finishedProject, suggestedTask } from '../../src/utils/homeGuide.js'
import { projectTasks } from '../../src/utils/projectDesk.js'

describe('上手模式', () => {
  const empty = { projectCount: 0, organizationCount: 0, playerCount: 0, knowledgeCount: 0 }
  const settings = new Map()
  const storage = { getItem: key => settings.get(key) }
  it('新账号可切换概览偏好，空库不能由缺失权限推断', () => {
    assert.equal(overviewMode(storage, 'first', empty, true), 'guided')
    assert.equal(overviewMode(storage, 'first', empty, false), 'full')
    for (const key of Object.keys(empty)) {
      assert.equal(overviewMode(storage, 'first', { ...empty, [key]: undefined }, true), 'full')
      assert.equal(overviewMode(storage, 'first', { ...empty, [key]: 1 }, true), 'full')
    }
    settings.set('workbench_onboarding_done', '1')
    assert.equal(overviewMode(storage, 'first', empty, true), 'full')
    settings.set('first', 'guided')
    assert.equal(overviewMode(storage, 'first', { ...empty, projectCount: 5 }, true), 'guided')
    assert.equal(overviewMode(storage, 'second', empty, true), 'full')
  })
  it('未分配机构不会拦截编排，建议沿用原项目和赛段', () => {
    const stage = { name: '公开赛', unscheduled: 4 }
    const tasks = projectTasks('pr&1', {
      participation: { stages: [stage] },
      certificates: { batches: [] },
      unassigned: 4
    })
    assert.equal(tasks[0].name, '未分配机构')
    assert.deepEqual(suggestedTask(tasks, '筹备中').target, {
      path: '/events',
      query: { project: 'pr&1', stage: '公开赛', tab: 'plan', task: 'unscheduled' }
    })
    assert.equal(suggestedTask(tasks, '已归档'), null)
    assert.equal(suggestedTask([tasks[0]], '进行中'), null)
  })
  it('已结束的活动优先办完交付，不建议新增报名或继续编排', () => {
    const tasks = projectTasks('pr', {
      participation: { stages: [{ name: '复赛', pending: 2 }] },
      certificates: { batches: [{ id: 'b', name: '第一批', sent: 4 }] }
    })
    for (const state of ['已归档', '已结束', '已完成']) {
      assert.equal(finishedProject(state), true)
      assert.deepEqual(suggestedTask(tasks, state).target, {
        path: '/delivery',
        query: { projectId: 'pr', sessionId: 'b', pending: '1' }
      })
    }
  })
})
