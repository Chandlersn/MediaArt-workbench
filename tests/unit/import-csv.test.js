import assert from 'node:assert/strict'
import { parseCsv, newImportId } from '../../src/utils/importCsv.js'

describe('CSV records', () => {
  it('keeps commas, escaped quotes, multiple lines and duplicate names', () => {
    const { rows } = parseCsv('\uFEFF姓名,备注\r\n甲,"第一行,\r\n""第二行"""\r\n甲,不同选手\r\n')
    assert.deepEqual(rows, [{ 姓名: '甲', 备注: '第一行,\n"第二行"' }, { 姓名: '甲', 备注: '不同选手' }])
    assert.notEqual(newImportId(), newImportId())
  })
  it('does not guess the meaning of malformed input', () => {
    for (const text of ['姓名,备注\n甲,"缺失', '姓名,姓名\n甲,乙', '姓名\n甲,乙', '姓名\n']) {
      assert.throws(() => parseCsv(text))
    }
  })
})
