import assert from 'node:assert/strict'
import { supplyDrafts, supplyKey, supplyQuotes } from '../../src/utils/supplyEstimates.js'

const projectId = '项目 A'
const list = (items, id = '清单/1') => ({
  id,
  links: [{ type: 'project', id: projectId }],
  fields: { scope: '项目清单', items: '物料名称,规格型号,单位,数量,备注,单价,金额\n' + items }
})
const saved = {
  projectId,
  costDetail: {
    kind: '测算',
    unit: 2.35,
    estimate: {
      kind: 'supply',
      sourceId: '清单/1',
      name: '电缆',
      model: 'A',
      measure: '米',
      quantity: 1.5
    }
  }
}
const line = '电缆,A,米,1.5,仅内部,18,27'

describe('物料成本来源', () => {
  it('按名称、规格和单位合并，保留精确小数，忽略原表备注、单价和金额', () => {
    const data = list('电缆,A,米,0.1,内部,12,1.2\n电缆,B,米,1\n电缆,A,米,0.2\n电缆,A,卷,3')
    const drafts = supplyDrafts(data, projectId)
    assert.equal(drafts.length, 3)
    assert.deepEqual(
      drafts.map(d => [d.model, d.measure, d.quantity, d.count]),
      [
        ['A', '米', 0.3, 2],
        ['B', '米', 1, 1],
        ['A', '卷', 3, 1]
      ]
    )
    assert.ok(drafts.every(d => d.selected && d.unit === '' && !('note' in d)))
    assert.doesNotMatch(JSON.stringify(drafts), /内部|12|1\.2/)
    assert.notEqual(
      supplyKey({ name: '甲/乙', model: '丙', measure: '包' }),
      supplyKey({ name: '甲', model: '乙/丙', measure: '包' })
    )
  })

  it('重排或改备注不重复勾选，改数量沿用同一项目、同一清单和同一规格的旧单价', () => {
    const reordered = list('电缆,B,米,1\n' + line + '\n电缆,A,卷,3')
    const drafts = supplyDrafts(reordered, projectId, [saved])
    assert.deepEqual(
      drafts.map(d => [d.selected, d.unit]),
      [
        [true, ''],
        [false, 2.35],
        [true, '']
      ]
    )
    const [changed] = supplyDrafts(list('电缆,A,米,1.75'), projectId, [saved])
    assert.equal(changed.previousQuantity, 1.5)
    assert.equal(changed.unit, 2.35)
    assert.equal(changed.selected, true)
    assert.equal(supplyDrafts(list(line, '清单/2'), projectId, [saved])[0].unit, '')
    assert.equal(
      supplyDrafts(list(line), projectId, [{ ...saved, projectId: '项目 B' }])[0].unit,
      ''
    )
    assert.equal(supplyDrafts(list(line), projectId, [saved, saved])[0].unit, '')
  })

  it('拒绝无项目、跨项目、常用清单或含无效数量的来源，避免部分计价', () => {
    assert.throws(() => supplyDrafts(list(line), ''), /项目/)
    assert.throws(() => supplyDrafts(list(line), '项目 B'), /关联/)
    const common = list(line)
    common.fields.scope = '常用清单'
    common.links = []
    assert.throws(() => supplyDrafts(common, projectId), /关联/)
    assert.throws(() => supplyDrafts(list(line + '\n电缆,A,米,2.123'), projectId), /数量/)
  })

  it('大清单默认不批量选中，报价仅列出启用且金额有效的费用', () => {
    const data = list(Array.from({ length: 1000 }, (_, i) => '电缆,A' + i + ',米,1').join('\n'))
    const drafts = supplyDrafts(data, projectId)
    assert.equal(drafts.length, 1000)
    assert.ok(drafts.every(item => !item.selected))
    const fee = { id: 'fee', kind: '费用', name: '电缆', title: '电缆', unit: 20 }
    const quotes = supplyQuotes([
      fee,
      { ...fee, archived: true },
      { ...fee, kind: '人才' },
      { ...fee, kind: '商户' },
      { ...fee, unit: 0 },
      { ...fee, unit: 2.125 }
    ])
    assert.deepEqual(quotes.get('电缆'), [fee])
    assert.equal(drafts[0].unit, '')
  })
})
