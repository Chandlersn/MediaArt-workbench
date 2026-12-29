import assert from 'node:assert/strict'
import {
  artCategories,
  categoryKey,
  cleanCategory,
  resolveCategory
} from '../../src/utils/artCategories.js'
import { required } from '../../src/utils/formValidator.js'

describe('选手艺术类别', () => {
  it('keeps built-ins and deduplicates historical, imported and typed names', () => {
    const base = ['音乐', '舞蹈', '美术', '戏剧', '其他']
    const rows = [' 舞蹈 ', '书法', '书法　', 'Hip   Hop', 'ｈｉｐ hop', '', '   ', null]
    assert.deepEqual(artCategories(), base)
    const names = artCategories(rows)
    assert.deepEqual(names.slice(0, base.length), base)
    assert.deepEqual(new Set(names.slice(5)), new Set(['Hip Hop', '书法']))
    assert.deepEqual(artCategories(rows.reverse()), names)
    assert.equal(resolveCategory('  HİP HOP  ', names), 'HİP HOP')
    assert.equal(resolveCategory('　HIP   HOP  ', names), 'Hip Hop')
    assert.equal(resolveCategory('  民族  器乐 ', names), '民族 器乐')
    assert.equal(resolveCategory('　舞蹈 ', names), '舞蹈')
  })

  it('leaves historical spelling alone when editing the name and rejects empty text', () => {
    const original = '  ｈｉｐ   Hop　'
    const names = artCategories(['Hip Hop', original])
    assert.equal(resolveCategory(original, names, original), original)
    assert.equal(resolveCategory('Hip Hop', names, original), 'Hip Hop')
    for (const value of ['', '　 ', '\t', null]) {
      assert.equal(cleanCategory(value), '')
      assert.match(required(resolveCategory(value, names, original), '艺术类别'), /不能为空/)
    }
  })

  it('uses a separate empty filter so imported labels are never interpreted as control values', () => {
    const labels = ['all', '__custom__', '-1', '京剧']
    const names = artCategories(labels)
    for (const label of labels) {
      assert.ok(names.includes(label))
      assert.notEqual(categoryKey(label), '')
    }
    assert.equal(categoryKey('　ALL  '), categoryKey('all'))
    assert.equal(categoryKey('Hip Hop'), categoryKey('  hip   hop '))
  })
})
