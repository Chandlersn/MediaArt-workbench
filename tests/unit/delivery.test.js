import { applyPacked, deliverySheets, matchesDelivery, packState, packingBoard, scanCertificate } from '../../src/utils/delivery.js'

describe('证书交付', () => {
  const example = (code, more = {}) => ({ certNumber: code, receivingOrg: '青禾', packed: false, ...more })

  it('keeps sent, unassigned and withdrawn certificates out of ready counts', () => {
    const board = packingBoard([example('01'), example('02', { packed: true }),
      example('03', { packed: true, deliveryId: 'receipt' }), example('04', { withdrawn: true, packed: true }),
      example('05', { receivingOrg: '' }), example('06', { receivingOrg: '星光' })])
    assert.deepEqual(board.total, { waiting: 2, ready: 1, delivered: 1, missing: 1, withdrawn: 1 })
    assert.equal(board.groups.get('青禾').waiting, 1)
    assert.equal(packState(example('07', { deliveryId: 'receipt', receivingOrg: '新机构' })), 'delivered')
  })
  it('scans exact numbers only and refuses invalid scans without changing totals', () => {
    const row = example('A001')
    const board = packingBoard([row, example('002', { packed: true }), example('003', { withdrawn: true }),
      example('004', { deliveryId: 'one' }), example('005'), example('005'), example('006', { receivingOrg: '' })])
    const counts = { ...board.total }
    assert.equal(scanCertificate(board, '青禾', ' A001\n'), row)
    for (const code of ['001', 'a001', '002', '003', '004', '005', '006', 'A00']) {
      assert.throws(() => scanCertificate(board, '青禾', code))
    }
    assert.throws(() => scanCertificate(board, '星光', 'A001'), /机构不符/)
    assert.deepEqual(board.total, counts)
  })
  it('applies only acknowledged changes to the same group and preserves the current version', () => {
    const row = example('A001')
    const board = packingBoard([row])
    assert.throws(() => applyPacked(board, row, example('A002', { packed: true })), /信息有变化/)
    applyPacked(board, row, { ...row, packed: true, version: 'v2' })
    assert.equal(board.total.ready, 1)
    assert.equal(board.groups.get('青禾').waiting, 0)
    assert.throws(() => scanCertificate(board, '青禾', 'A001'), /已打包/)
    applyPacked(board, row, { ...row, packed: false, version: 'v3' })
    assert.equal(board.groups.get('青禾').ready, 0)
    assert.equal(scanCertificate(board, '青禾', 'A001').version, 'v3')
  })
  it('finds original names, tracking and discrepancies even after ledger changes', () => {
    const record = { method: 'courier', tracking: 'ABC0005', status: 'sent',
      manifest: [{ certNumber: '001', playerName: '周林', changed: true }] }
    assert.equal(matchesDelivery(record, 'sent', ' abc0 '), true)
    assert.equal(matchesDelivery(record, 'changed', '周'), true)
    assert.equal(matchesDelivery(record, 'received', '001'), false)
    assert.equal(matchesDelivery({ ...record, manifest: [] }, 'changed', ''), false)
  })
  it('exports old and current names separately and omits internal identifiers and identity data', () => {
    const cert = example('0001', { playerName: '原名', changed: true, phone: 'secret', idCard: 'secret', version: 'secret' })
    const record = { method: 'courier', tracking: '000321', status: 'cancelled', manifest: [cert] }
    const sheets = deliverySheets({ name: '展演' }, [{ ...cert, playerName: '新名' }], [record])
    assert.equal(sheets[0][1][1][3], '新名')
    assert.equal(sheets[1][1][1][7], '000321')
    assert.equal(sheets[2][1][1][4], '原名')
    assert.doesNotMatch(JSON.stringify(sheets), /secret/)
  })
})
