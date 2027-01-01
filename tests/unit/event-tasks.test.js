import assert from 'node:assert/strict'
import { eventTask, nextScoreIndex, taskTabs } from '../../src/utils/eventTasks.js'

describe('赛事待办', () => {
  const entries = [
    { id: '0', attendance: 'present', score: 0, position: 1 },
    { id: '1', attendance: 'present', score: null, position: 4, changed: true },
    { id: '2', attendance: 'present', score: null, position: 5 },
    { id: '3', attendance: 'pending', score: null, position: 6, changed: true },
    { id: '4', attendance: 'pending', score: null, position: 7 },
    { id: '5', attendance: 'absent', score: null, position: 8, changed: true }
  ]
  const extra = [{ playerId: 'new' }]
  const open = (task, overrides = {}, tab = taskTabs[task]) => eventTask(
    { project: 'p', stage: '初赛', tab, task, ...overrides }, 'p', '初赛', tab, entries, extra)

  it('要求项目、赛段、任务和页签同时匹配，不用默认选择替代缺失参数', () => {
    for (const overrides of [{ project: 'p2' }, { stage: '决赛' }, { stage: undefined }, { project: undefined },
      { tab: 'results' }, { task: ['unscored'] }, { task: 'constructor' }, { task: 'unrecognized' }]) {
      assert.equal(open('unscored', overrides), null)
    }
    assert.equal(open('pending', {}, 'scores'), null)
    assert.equal(open('changed', {}, 'attendance'), null)
  })

  it('待记分不包含零分、缺席和未签到人员，保留需先核对报名者及原出场号', () => {
    const task = open('unscored')
    assert.deepEqual(task.rows.map(r => r.position), [4, 5])
    assert.deepEqual(task.review.map(r => r.id), ['1'])
  })

  it('签到核对名单仅包含该任务受阻的报名，变更待办涵盖全部出勤状态', () => {
    const pending = open('pending')
    assert.deepEqual(pending.rows.map(r => r.id), ['3', '4'])
    assert.deepEqual(pending.review.map(r => r.id), ['3'])
    assert.deepEqual(open('changed').rows.map(r => r.id), ['1', '3', '5'])
    assert.deepEqual(open('unscheduled').rows, extra)
  })

  it('成绩保存后可跨页跳过待核对项，末尾返回较早的未记分记录，无可编辑记录时停止', () => {
    const canScore = row => !row.changed
    const rows = Array.from({ length: 31 }, (_, i) => ({ position: i + 1, changed: i === 29 }))
    assert.equal(nextScoreIndex(rows, 29, canScore), 30)
    assert.equal(nextScoreIndex(rows, 31, canScore), 0)
    assert.equal(nextScoreIndex([{ position: 44, changed: true }], 29, canScore), -1)
    assert.equal(nextScoreIndex([], 29, canScore), -1)
  })
})
