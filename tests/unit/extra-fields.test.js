import assert from 'node:assert/strict'
import { blankField, csvTemplate, fieldError, fieldKey, fieldOptions, updateDefaults, valueError } from '../../src/utils/extraFields.js'
import { parseCsv } from '../../src/utils/importCsv.js'
import { buildFields, exportCSV } from '../../src/components/settings/dataExport.js'
import { previewRegistration, readSheet } from '../../src/utils/registration.js'

const size = { name: '尺码', type: 'select', options: ['S', 'M'] }
const venue = { name: '场地', type: 'text' }

describe('Reusable record fields', () => {
  it('pins, renames and removes only definitions and never reuses values or option arrays', () => {
    const original = { ...size, value: 'M' }
    const defaults = updateDefaults([venue], null, original, true)
    assert.deepEqual(defaults, [venue, size])
    const next = blankField(defaults[1])
    assert.equal(next.value, '')
    next.options.push('L')
    assert.deepEqual(defaults[1].options, ['S', 'M'])
    const renamed = updateDefaults(defaults, '尺码', { ...original, name: '新尺码' }, true)
    assert.equal(renamed[1].name, '新尺码')
    assert.deepEqual(updateDefaults(renamed, '新尺码', original, false), [venue])
    assert.throws(() => updateDefaults(defaults, '尺码', venue, true), /已有常用字段/)
    assert.equal(defaults[1].name, '尺码')
  })

  it('checks names, options, zero, false, invalid dates and text lengths', () => {
    const check = (row, others = []) => fieldError('players', row, others)
    assert.equal(fieldKey(' Ａ '), 'a')
    assert.match(check({ ...blankField(size), name: '指导老师' }), /固定字段/)
    assert.match(check({ ...blankField(size), name: 'Ａ' }, [{ name: 'a' }]), /同名/)
    assert.match(check({ ...blankField(size), options: fieldOptions('M\r\n ｍ \n') }), /不能重复/)
    assert.match(check({ ...size, value: 'L' }), /重新选择/)
    for (const [type, value] of [['number', '0'], ['number', '-0.25'], ['boolean', '否'], ['date', '2024-02-29'], ['longText', 'a\nb']]) {
      assert.equal(valueError({ type, value }), '')
    }
    for (const [type, value] of [['number', 'NaN'], ['boolean', 'false'], ['date', '2025-02-29'], ['text', 'a\nb'], ['longText', 'a'.repeat(4001)]]) {
      assert.ok(valueError({ type, value }))
    }
  })

  it('round trips templates with commas and quotes, without conflating custom school and organization', () => {
    const label = '编号,"校区"'
    const header = csvTemplate('姓名,学校', [{ name: label }, { name: '学校' }])
    const csv = header + '\n林一,星河,001,一中'
    assert.equal(parseCsv(csv).rows[0]['自定义·' + label], '001')
    const { rows } = readSheet(parseCsv(csv, { matrix: true }), '表.csv')
    assert.equal(rows[0].values.org, '星河')
    assert.equal(rows[0].values['自定义·学校'], '一中')
    assert.throws(() => readSheet([['姓名', '自定义·a', '自定义·Ａ']], '表.csv'), /重复/)
  })

  it('blocks invalid typed values before registration and ignores unmarked columns', () => {
    const { rows, ignored } = readSheet([['姓名', '自定义·尺码', '私密', '作品名'], ['甲', 'L', '跳过', '舞曲'], ['乙', 'M']], '报名.csv')
    const context = { organizations: [], projects: [], players: [], extraDefaults: [size] }
    const [a, b] = previewRegistration(rows, context)
    assert.deepEqual(ignored, ['私密'])
    assert.equal(a.checked, false)
    assert.match(a.error, /尺码/)
    assert.equal(a.player.customFields.workName, '舞曲')
    assert.equal(a.player['私密'], undefined)
    assert.deepEqual(b.extras, [['尺码', 'M']])
    assert.equal(b.checked, true)
  })

  it('provides one export column per field and keeps formula-like text inert', async () => {
    const rows = [{ name: '甲', extraFields: [{ ...venue, value: '演播厅,1' }] },
      { name: '乙', extraFields: [{ ...venue, value: '=123' }, { ...size, value: 'S' }] }]
    const fields = buildFields(rows, { name: '项目' }).map(f => f.key)
    assert.deepEqual(fields, ['name', '自定义·场地', '自定义·尺码'])
    const output = await exportCSV({ load: async () => {}, getData: () => rows }, { projects: true }, { projects: fields })
    assert.ok(output.includes('甲,"演播厅,1",'))
    assert.ok(output.includes("乙,'=123,S"))
    assert.ok(!output.includes('extraFields'))
  })
})
