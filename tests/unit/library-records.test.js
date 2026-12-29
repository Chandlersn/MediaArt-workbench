import assert from 'node:assert/strict'
import { exportCSV } from '../../src/components/settings/dataExport.js'
import {
  matchesRecord,
  normalizeTerm,
  previewFields,
  recordLink,
  sheetValues
} from '../../src/utils/libraryRecords.js'

const lib = {
  id: 'lib_kit',
  name: '舞台器材',
  group: '舞台',
  position: 0,
  color: '#3868c9',
  desc: '',
  icon: 'parcel',
  fields: [
    { key: 'qty', label: '台数', kind: 'number', required: true },
    { key: 'serial', label: '机号', kind: 'text', required: false }
  ]
}
const row = {
  id: 'device #/17',
  title: '话筒',
  author: '测试',
  description: '备用',
  tags: ['演出'],
  type: lib.id,
  fields: { qty: '0', serial: '00001', older: '原字段' },
  links: [{ type: 'project', id: 'one', name: '春季活动' }]
}
describe('业务资料展示和导出', () => {
  it('searches custom fields, tags and permitted business links', () => {
    assert.equal(matchesRecord(normalizeTerm('演出 ００００１'), row), true)
    assert.equal(
      matchesRecord('春季活动', row, () => false),
      false
    )
    assert.equal(
      matchesRecord('春季活动', row, s => s === 'projects'),
      true
    )
    assert.equal(recordLink(row), '/libraries/records/device%20%23%2F17')
    assert.deepEqual(previewFields(lib, row), [
      { label: '台数', value: '0' },
      { label: '机号', value: '00001' }
    ])
  })
  it('retains leading zeros and historical fields, respecting link visibility', () => {
    const [head, values] = sheetValues(lib, [row])
    assert.equal(values[head.indexOf('台数')], 0)
    assert.equal(values[head.indexOf('机号')], '00001')
    assert.equal(values[head.indexOf('older')], '原字段')
    assert.equal(values[head.indexOf('业务关联')], '')
    assert.equal(sheetValues(lib, [row], () => true)[1][head.indexOf('业务关联')], '春季活动')
  })
  it('settings CSV exports the records, not library definitions', async () => {
    const text = await exportCSV(
      {
        load: async keys => assert.deepEqual(keys, ['knowledge']),
        getData: () => ({ libraries: [lib], lib_kit: [row] })
      },
      { knowledge: true }
    )
    assert.equal(text.trim().split('\n').length, 3)
    assert.ok(text.includes('舞台器材,话筒'))
    assert.ok(text.includes('机号'))
    assert.ok(!text.includes('lib_kit'))
  })
})
