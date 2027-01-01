import { applyPacked, nextPackingOrg, packingBoard, packingGroups, packingTask, reconcileScans } from '../../src/utils/delivery.js'

describe('证书交付待办', () => {
  const cert = (certNumber, receivingOrg, packed = false, fields = {}) =>
    ({ certNumber, receivingOrg, packed, version: 'original', ...fields })

  it('requires an unambiguous project and batch and keeps pending receipts separate', () => {
    const link = { projectId: '项目 / 1', sessionId: '批次 #1', task: 'ready' }
    assert.equal(packingTask(link), 'ready')
    assert.equal(packingTask({ ...link, task: 'waiting' }), 'waiting')
    assert.equal(packingTask({ ...link, pending: '1' }), '')
    assert.equal(packingTask({ sessionId: 'batch' }), '')
    assert.equal(packingTask({ ...link, task: 'delivered' }), '')
    for (const part of [{ projectId: '' }, { projectId: ['a', 'b'] }, { sessionId: ' ' }, { sessionId: undefined }]) {
      assert.throws(() => packingTask({ ...link, ...part }), /缺少项目或批次/)
    }
  })

  it('selects only organizations whose certificates count toward the requested task', () => {
    const board = packingBoard([
      cert('1', 'C', true), cert('2', 'B'), cert('3', 'A', true, { deliveryId: 'sent' }),
      cert('4', 'A', false, { withdrawn: true }), cert('5', '', true), cert('6', 'D', true),
      cert('7', 'D'), cert('8', 'D')
    ])
    const groups = packingGroups(board)
    assert.equal(nextPackingOrg(groups, 'waiting'), 'B')
    assert.equal(nextPackingOrg(groups, 'ready'), 'C')
    assert.equal(nextPackingOrg(groups, ''), 'B')
    assert.equal(nextPackingOrg(groups, 'ready', 'C'), 'D')
    assert.equal(nextPackingOrg(groups, 'ready', 'D'), 'C')
    assert.equal(board.total.waiting, 3)
    assert.equal(board.total.ready, 2)
  })

  it('continues after the completed organization without repeating it or expanding an empty task', () => {
    const rows = ['A', 'B', 'C'].map(name => cert(name, name))
    const board = packingBoard(rows)
    const groups = packingGroups(board)
    const pack = row => applyPacked(board, row, { ...row, packed: true, version: 'new' })
    assert.equal(nextPackingOrg(groups, 'ready'), undefined)
    pack(rows[1])
    assert.equal(nextPackingOrg(groups, 'waiting', 'B'), 'C')
    assert.equal(nextPackingOrg(groups, 'ready', 'B'), undefined)
    pack(rows[2])
    assert.equal(nextPackingOrg(groups, 'waiting', 'C'), 'A')
    pack(rows[0])
    assert.equal(nextPackingOrg(groups, 'waiting'), undefined)
    assert.equal(nextPackingOrg(groups, 'waiting', 'A'), undefined)
    assert.equal(board.total.waiting, 0)
    assert.equal(board.total.ready, 3)
    assert.equal(nextPackingOrg(packingGroups(packingBoard([cert('4', '')])), ''), '')
  })

  it('retains exceptions through another interrupted retry and reports why each needs manual review', () => {
    const rows = Array.from('1234', n => cert(n, '甲'))
    const items = rows.map(original => ({ original, code: original.certNumber, packed: true }))
    const board = packingBoard([rows[0], rows[1], { ...rows[2], receivingOrg: '乙' }, { ...rows[3], version: 'new' }])
    const first = reconcileScans(board, { org: '甲', items: [...items, items[0]] })
    assert.deepEqual(first.retry, items.slice(0, 2))
    assert.deepEqual(first.issues, [
      { code: '3', reason: '收件机构不符' }, { code: '4', reason: '台账版本有变化' }, { code: '1', reason: '重复扫码' }
    ])
    const refreshed = packingBoard([{ ...rows[0], packed: true }, { ...rows[1], withdrawn: true }])
    const second = reconcileScans(refreshed, { org: '甲', items: first.retry, issues: first.issues })
    assert.deepEqual(second.retry, [])
    assert.deepEqual(second.done, ['1'])
    assert.deepEqual(second.check, ['3', '4', '1', '2'])
    assert.deepEqual(second.issues.at(-1), { code: '2', reason: '已退赛' })
  })
})
