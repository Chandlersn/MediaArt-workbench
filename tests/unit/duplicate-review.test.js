import { createMemoryHistory, createRouter } from 'vue-router'
import { duplicatePage, duplicatePlayerTarget, returnToDuplicates } from '../../src/utils/duplicateReview.js'

describe('项目重复报名对比', () => {
  const project = '项目 /?&甲'
  const query = { project, task: 'duplicates', duplicatePage: '2' }

  it('从详情和编辑页返回原项目与页码，只保留必要的查询条件', () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/', component: {} },
      { name: 'PlayerDetail', path: '/players/:id', component: {} },
      { name: 'PlayerEdit', path: '/players/:id/edit', component: {} }
    ] })
    for (const edit of [false, true]) {
      const id = '选手 / &=?'
      const href = router.resolve(duplicatePlayerTarget(id, project, 2, edit)).fullPath
      const resolved = router.resolve(href)
      assert.equal(resolved.name, edit ? 'PlayerEdit' : 'PlayerDetail')
      assert.equal(resolved.params.id, id)
      assert.deepEqual(resolved.query, query)
      const back = returnToDuplicates({ ...resolved.query, other: 'ignored' })
      assert.deepEqual(back, { path: '/', query: { project, duplicatePage: '2' } })
      assert.equal(duplicatePage(back.query, project), 2)
      assert.equal(duplicatePage(back.query, '其他项目'), 0)
    }
  })

  it('普通选手链接、重复参数与非法页码均不自动展开对比', () => {
    for (const duplicatePage of [undefined, '0', '01', '-1', '1.1', '10000000', ['1', '2']]) {
      assert.equal(returnToDuplicates({ ...query, duplicatePage }), null)
    }
    for (const project of [undefined, ' ', ['甲', '乙']]) {
      assert.equal(returnToDuplicates({ ...query, project }), null)
    }
    assert.equal(returnToDuplicates({ ...query, task: undefined }), null)
    assert.equal(returnToDuplicates({ ...query, task: 'unscored' }), null)
  })
})
