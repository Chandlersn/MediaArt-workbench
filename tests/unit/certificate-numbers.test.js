import assert from 'node:assert/strict'
import {
  formatNumber,
  numberRule,
  numberScope,
  sampleNumbers
} from '../../src/utils/certificateNumbers.js'
import { draftFor, ruleFromDraft, numberStyles } from '../../src/utils/numberEditor.js'

const settings = {
  templates: { province: '【{province}】{code}{year}{seq:4}', national: 'Q{seq}' },
  defaults: { province: '川', code: 'ZS', year: 2028 }
}
const original = numberRule(settings, 'province')
const used = new Set([
  '【川】ZS20280001',
  '【川】ZS20280007',
  '【川】ZS20280009-A',
  '【川】ZS2028011'
])
describe('证书编号生成器', () => {
  it('按完整格式跨批次续号，预览不占用编号', () => {
    const next = () => sampleNumbers(original, used).samples
    assert.deepEqual(next(), ['【川】ZS20280008', '【川】ZS20280009', '【川】ZS20280010'])
    assert.equal(next()[0], '【川】ZS20280008')
    assert.equal(used.size, 4)
    assert.equal(numberScope('市级展演'), 'province')
    assert.equal(numberScope('国赛总决赛'), 'national')
    assert.equal(numberScope('第二届全国展演'), 'national')
  })
  it('纯数字起始为零，超过最少位数不截断，数字尾缀不参与计数', () => {
    const rule = { ...original, start: 0, step: 2, template: '{seq:2}' }
    assert.deepEqual(sampleNumbers(rule, new Set()).samples, ['00', '02', '04'])
    assert.deepEqual(sampleNumbers(rule, new Set(['98', '99a', '000021'])).samples, [
      '100',
      '102',
      '104'
    ])
    const suffixed = { ...rule, template: 'YS-{year}-{seq:4}-8' }
    assert.deepEqual(sampleNumbers(suffixed, new Set(['YS-2028-0010-8'])).samples, [
      'YS-2028-0012-8',
      'YS-2028-0014-8',
      'YS-2028-0016-8'
    ])
    assert.equal(sampleNumbers({ ...rule, start: 150 }, new Set(['98'])).samples[0], '150')
  })
  it('四个样式都从中文格式生成，旧的固定开头可以直接更改', () => {
    const draft = draftFor(settings, 'province')
    assert.deepEqual(
      numberStyles.map(({ format }) => formatNumber(ruleFromDraft({ ...draft, format }), 1)),
      ['【川】ZS20280001', 'ZS-2028-0001', 'ZS0001', '0001']
    )
    const national = draftFor(settings, 'national')
    assert.equal(national.code, 'Q')
    assert.equal(ruleFromDraft(national, national, 'Q{seq}').template, 'Q{seq}')
    assert.equal(
      formatNumber(ruleFromDraft({ ...national, code: 'JS' }, national, 'Q{seq}'), 9),
      'JS9'
    )
  })
  it('多段流水号按同格式最大号续编，兼容不同补零宽度及相邻的流水号', () => {
    const template = 'A{seq:2}-{seq:4}'
    const draft = draftFor({ ...settings, templates: { province: template } }, 'province')
    const rule = ruleFromDraft({ ...draft, start: 1 }, draft, template)
    assert.equal(rule.template, template)
    const preview = sampleNumbers(rule, new Set(['A09-0009', 'A99-0009', 'A18-19']))
    assert.equal(preview.last, 'A09-0009')
    assert.deepEqual(preview.samples, ['A10-0010', 'A11-0011', 'A12-0012'])
    const adjacent = { ...rule, template: 'A{seq:2}{seq:4}8', step: 2 }
    const old = new Set(['A99909998', 'A99910008'])
    assert.deepEqual(sampleNumbers(adjacent, old).samples, [
      'A100110018',
      'A100310038',
      'A100510058'
    ])
  })
  it('拒绝遗漏流水号、非法输入和不安全的大数', () => {
    for (const invalid of [
      { template: 'NO' },
      { template: '{bad}{seq}' },
      { template: '{seq:0}' },
      { template: '{seq:21}' },
      { start: -1 },
      { start: 0.5 },
      { step: 0 },
      { step: 1.5 },
      { code: ' ' },
      { year: 202 },
      { start: Number.MAX_SAFE_INTEGER },
      { code: '长'.repeat(260) }
    ]) {
      const result = sampleNumbers({ ...original, ...invalid }, used)
      assert.ok(result.error)
      assert.equal(result.samples.length, 0)
    }
    assert.throws(() => ruleFromDraft({ format: '{年份}{错误}', width: 4 }), /无法识别/)
  })
})
