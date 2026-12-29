/* global describe, it */
import assert from 'node:assert/strict'
import { catalogOptions, mergeCatalog } from '../../src/utils/costCatalog.js'
import { rankCosts } from '../../src/utils/costSearch.js'
import { blank, categories } from '../../src/utils/costs.js'
import { pickCost } from '../../src/utils/costPick.js'

describe('按项目推荐费用分类', () => {
  it('为四种项目提供可检索的分类，未知项目保留通用分类', () => {
    for (const [type, name, wage] of [
      ['比赛活动', '证书奖品', '评委费'],
      ['培训活动', '教材费', '助教费'],
      ['艺术展演', '灯光音响', '舞台执行费'],
      ['展览活动', '作品运输', '讲解费']
    ]) {
      const { fees, sceneFees } = catalogOptions([], [], 'p', '报销', type)
      assert.ok(sceneFees.includes(name))
      assert.deepEqual(
        rankCosts(fees, '', sceneFees.length).map(i => i.label),
        sceneFees
      )
      assert.equal(new Set(fees.map(i => i.label)).size, fees.length)
      const payroll = catalogOptions([], [], 'p', '工资', type)
      assert.ok(payroll.sceneFees.includes(wage))
      assert.ok(!payroll.sceneFees.includes(name))
    }
    for (const type of [undefined, '自由项目', 'constructor']) {
      const { fees, sceneFees } = catalogOptions([], [], 'p', '测算', type)
      assert.deepEqual(sceneFees, [])
      assert.deepEqual(
        fees.map(i => i.label),
        categories
      )
    }
  })
  it('优先使用本人维护的费用和历史记录，不重复推荐别名或已停用的分类', () => {
    const stored = [
      { id: 'a', kind: '费用', name: '讲师费', category: '课程支出' },
      { id: 'b', kind: '费用', name: '教材费', archived: true }
    ]
    const rows = [{ type: '支出', projectId: 'p', title: '一号室', category: '场地费' }]
    const items = mergeCatalog(stored, rows)
    const { fees, sceneFees } = catalogOptions(items, rows, 'p', '测算', '培训活动')
    assert.equal(rankCosts(fees, '')[0].label, '场地费')
    assert.equal(rankCosts(fees, '讲师')[0].label, '课程支出')
    assert.deepEqual(sceneFees, ['场地费', '设备费'])
    assert.equal(fees.filter(i => i.label === '场地费').length, 1)
    assert.ok(!fees.some(i => ['讲师费', '教材费'].includes(i.label)))
    assert.equal(items.length, 3)
  })
  it('快捷选分类不附带金额、人员或摘要', () => {
    const { fees } = catalogOptions([], [], 'p', '报销', '培训活动')
    const option = rankCosts(fees, 'jcf')[0]
    const line = { ...blank('报销'), title: '教师手册', person: '林老师', unit: 310 }
    const before = { ...line }
    pickCost(line, 'category', option, '报销')
    assert.deepEqual(line, { ...before, category: '教材费' })
  })
})
