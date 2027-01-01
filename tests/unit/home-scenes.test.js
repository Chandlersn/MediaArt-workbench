/* global describe, it */
import assert from 'node:assert/strict'
import { projectTasks } from '../../src/utils/projectDesk.js'
import { activityFor, suggestedTask, singleStage, usesScores } from '../../src/utils/homeGuide.js'
import { projectScenes } from '../../src/utils/projectScenes.js'

describe('场景化概览', () => {
  const forRoster = (stats, batches = []) =>
    projectTasks('课程&2', {
      participation: { stages: [{ name: '三年级周末班', ...stats }] },
      certificates: { batches }
    })

  it('只有一个当前阶段时才预选，沿用实际阶段，排除历史记录', () => {
    const current = { name: '社区巡演', registered: 2 }
    const past = { name: '内部彩排', registered: 0, scheduled: 20 }
    assert.equal(singleStage({ stages: [past, current] }), '社区巡演')
    assert.equal(singleStage({ stages: [current, { name: '首次联排', registered: 1 }] }), '')
    assert.equal(singleStage({ stages: [past] }), '')
    assert.equal(singleStage(undefined), '')
  })

  it('不同场景的建议沿用现场任务的阶段和入口，不修改完整概览', () => {
    const tasks = forRoster({ unscheduled: 2 })
    const training = suggestedTask(tasks, '进行中', '培训活动')
    assert.equal(training.label, '准备签到表')
    assert.equal(suggestedTask(tasks, '进行中', '艺术展演').label, '安排出场')
    assert.equal(suggestedTask(tasks, '进行中', '展览活动'), null)
    assert.equal(tasks[0].label, '出场编排')
    assert.equal(tasks[0].name, '待编排')
    assert.deepEqual(training.target, {
      path: '/events',
      query: { project: '课程&2', stage: '三年级周末班', tab: 'plan', task: 'unscheduled' }
    })
    assert.equal(suggestedTask(tasks, '已归档', '培训活动'), null)
  })

  it('比赛及旧类型保留计分，非比赛项目优先确认出勤与证书交付', () => {
    const tasks = forRoster({ unscored: 3 }, [{ id: 'b', name: '结业', sent: 2 }])
    for (const type of ['比赛活动', '旧类型', undefined]) {
      assert.equal(usesScores(type), true)
      assert.equal(suggestedTask(tasks, '进行中', type).target.query.tab, 'scores')
    }
    for (const { type } of projectScenes) {
      assert.ok(activityFor(type)?.roster)
      if (type === '比赛活动') continue
      assert.equal(usesScores(type), false)
      assert.equal(suggestedTask(tasks, '进行中', type).target.path, '/delivery')
      const waiting = suggestedTask(forRoster({ unscored: 3, pending: 1 }), '进行中', type)
      assert.equal(waiting.target.query.tab, 'attendance')
      assert.equal(suggestedTask(forRoster({ unscored: 3 }), '进行中', type), null)
    }
  })
})
