import assert from 'node:assert/strict'
import { certificateColumns, certificateKeys, checkedHandoff } from '../../src/utils/certificateFields.js'
import { canSendDirect } from '../../src/composables/useCertificateHandoff.js'

describe('现场制证后的打印核对', () => {
  const record = { sessionId: 'session', certNumber: '001', playerName: '李青', workName: '晨曦' }
  const request = { direct: true, ready: true, sessionId: 'session', selected: [record] }
  const preview = {
    rows: [certificateKeys.map(key => record[key] || '')],
    withdrawn: [],
    columns: certificateColumns
  }
  const review = { certNumber: '001', version: 'result-version' }
  it('现场结果变化后，台账值相同也必须停留在核对页', () => {
    assert.equal(canSendDirect(request, 'selected', preview, 0), true)
    const changed = checkedHandoff({ ...preview, reviewResults: [review] }, ['001'])
    assert.equal(canSendDirect(request, 'selected', changed, 0), false)
  })
  it('忽略退赛证书前先检查复核范围，拒绝错号、重号及缺失版本', () => {
    for (const reviews of [null, {}, [null], [{ certNumber: '001' }], [review, review],
      [{ ...review, version: ' ' }], [{ ...review, certNumber: '002' }]]) {
      assert.throws(() => checkedHandoff({
        ...preview, withdrawn: ['002'], reviewResults: reviews
      }, ['001', '002']), /重新核对/)
    }
  })
})
