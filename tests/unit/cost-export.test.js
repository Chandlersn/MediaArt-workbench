import assert from 'node:assert/strict'
import { utils } from 'xlsx'
import { exportCSV } from '../../src/components/settings/dataExport.js'
import { costWorkbook } from '../../src/services/costExport.js'
import { blank, chargeUnitName, toRecord } from '../../src/utils/costs.js'
import { parseCsv } from '../../src/utils/importCsv.js'

function record(kind, fields) {
  return toRecord(
    { ...blank(kind), title: '摄影', category: '劳务费', person: '陈安', unit: 80, ...fields },
    kind,
    'p',
    '2026-01-01'
  )
}

const records = [
  record('工资', { times: 2.5, chargeUnit: '小时', personLabel: '甲组' }),
  record('工资'),
  record('测算', { chargeUnit: '场' }),
  record('测算', { timesBasis: '项目周期', times: 2 }),
  record('测算'),
  record('报销'),
  { id: 'plain', type: '收入', amount: 100 }
]

describe('核算明细导出', () => {
  it('displays the saved unit and distinguishes historical defaults by kind and period', () => {
    assert.deepEqual(
      records.map(r => chargeUnitName(r.costDetail)),
      ['小时', '天', '场', '天', '次', '', '']
    )
    assert.equal(chargeUnitName({ timesBasis: '项目周期' }, '测算'), '天')
    assert.equal(chargeUnitName({ chargeUnit: '件' }, '工资'), '件')
  })

  it('appends the billing unit to detail sheets without moving existing columns', () => {
    const workbook = costWorkbook(records, new Map([['p', '赛事']]))
    const read = name => utils.sheet_to_json(workbook.Sheets[name], { header: 1 })
    const [headers, hourly, daily] = read('工资明细')
    assert.deepEqual(headers.slice(-2), ['人员识别标签', '计费单位'])
    assert.deepEqual(hourly.slice(-2), ['甲组', '小时'])
    assert.deepEqual(hourly.slice(7, 12), [1, 2.5, 80, 0, 200])
    assert.equal(daily.at(-1), '天')
    assert.deepEqual(
      read('测算明细')
        .slice(1)
        .map(row => row.at(-1)),
      ['场', '天', '次']
    )
    assert.equal(read('报销明细')[1].at(-1), '')
    assert.equal(workbook.Sheets.工资明细['!cols'].length, headers.length)
  })

  it('keeps the CSV column aligned for a mix of ledger and detail rows', async () => {
    const csv = await exportCSV(
      { load: async () => {}, getData: key => (key === 'finances' ? records : []) },
      { finances: true }
    )
    const [, headers, ...rows] = parseCsv(csv, { matrix: true }).filter(row => row.some(Boolean))
    assert.deepEqual(headers.slice(-2), ['人员识别标签', '计费单位'])
    assert.ok(rows.every(row => row.length === headers.length))
    assert.deepEqual(
      rows.map(row => row.at(-1)),
      ['小时', '天', '场', '天', '次', '', '']
    )
  })
})
