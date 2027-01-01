import { playerTarget, playerTaskReturn } from '../../src/utils/playerTasks.js'

describe('报名待办的选手详情和编辑', () => {
  const project = '冬季 / 乙'
  const id = '选手 / 001'
  const desk = { project, origin: 'desk', category: '报名' }

  it('名单、详情和编辑往返只延续指定项目、待办筛选和来源', () => {
    for (const query of [{ ...desk, missingOrg: '1' }, { ...desk, missingStage: '1' },
      { project, origin: 'report', missingStage: '1' }]) {
      const detail = playerTarget(id, { ...query, redirect: '/other', org: 'ignored' })
      assert.deepEqual(detail, { name: 'PlayerDetail', params: { id }, query })
      const edit = playerTarget(id, detail.query, true)
      assert.deepEqual(edit, { name: 'PlayerEdit', params: { id }, query })
      assert.deepEqual(playerTaskReturn(edit.query), { path: '/players', query })
    }
  })

  it('普通入口、非法来源、重复和冲突参数不能创建待办返回链接', () => {
    for (const query of [{ project }, { ...desk, origin: 'other', missingOrg: '1' },
      { ...desk, origin: 'report', missingOrg: '1' }, { ...desk, missingStage: '1', missingOrg: '1' },
      { ...desk, missingStage: ['1'] }, { ...desk, project: ['a', 'b'], missingOrg: '1' }]) {
      assert.equal(playerTaskReturn(query), null)
      assert.deepEqual(playerTarget(id, query).query, {})
    }
    assert.deepEqual(playerTarget(id, { ...desk, missingOrg: '1', category: '赛段' }).query,
      { project, origin: 'desk', missingOrg: '1' })
  })

  it('从重复报名详情继续编辑后仍然返回对比页', () => {
    const query = { project, duplicatePage: '2', task: 'duplicates' }
    const edit = playerTarget(id, { ...query, ignored: '1' }, true)
    assert.deepEqual(edit.query, query)
    assert.deepEqual(playerTaskReturn(edit.query), { path: '/', query: { project, duplicatePage: '2' } })
  })
})
