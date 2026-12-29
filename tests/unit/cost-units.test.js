import assert from 'node:assert/strict'
import { blank } from '../../src/utils/costs.js'
import { pickCost, releasePick } from '../../src/utils/costPick.js'
import { fillCostColumn, setChargeUnit, setCostNumber } from '../../src/utils/costUnits.js'

describe('核算表格计费单位与填充', () => {
  it('validates the full target range before an edit in either direction', () => {
    const lines = ['天', '天', '场', '天'].map((chargeUnit, i) => ({
      ...blank('工资'),
      chargeUnit,
      unit: 50 + i
    }))
    const before = structuredClone(lines)
    assert.throws(() => fillCostColumn(lines, lines, 'unit', 0, 3), /计费单位不同/)
    assert.throws(() => fillCostColumn(lines, lines, 'times', 3, 0), /计费单位不同/)
    assert.deepEqual(lines, before)
    fillCostColumn(lines, lines, 'unit', 1, 0)
    assert.equal(lines[0].unit, 51)
  })
  it('copies the projected value and detaches only the user-edited field', () => {
    const rows = Array.from({ length: 3 }, () => ({
      ...blank('测算'),
      qtyBasis: '报名人数',
      qty: '',
      timesBasis: '项目周期',
      times: ''
    }))
    fillCostColumn(
      rows,
      rows.map(row => ({ ...row, qty: 24, times: 2 })),
      'qty',
      2,
      0,
      '测算'
    )
    assert.deepEqual(
      rows.map(row => row.qty),
      [24, 24, '']
    )
    assert.deepEqual(
      rows.map(row => row.qtyBasis),
      [undefined, undefined, '报名人数']
    )
    assert.ok(rows.every(row => row.timesBasis === '项目周期'))
    assert.throws(
      () => fillCostColumn(rows, [{ ...rows[0], times: 2 }, blank('测算')], 'times', 0, 1, '测算'),
      /计费单位不同/
    )
  })
  it('switching units clears dependent day prices and cancels calendar counts', () => {
    const line = blank('工资')
    pickCost(
      line,
      'person',
      { label: '陈禾', item: { id: 'one', title: '现场执行', unit: 210 } },
      '工资'
    )
    Object.assign(line, { timesBasis: '项目周期', times: 4 })
    setChargeUnit(line, '场')
    assert.equal(line.unit, '')
    assert.equal(line.times, 1)
    assert.equal(line.timesBasis, undefined)
    assert.equal(line.chargeUnit, '场')
    assert.equal(line.personId, 'one')
    setCostNumber(line, 'unit', 80)
    releasePick(line, 'person')
    assert.equal(line.unit, 80)
    assert.equal(line.chargeUnit, '场')
  })
  it('does not propagate a person or source link during a fill from a shared rate', () => {
    const lines = [
      { ...blank('工资'), person: '甲' },
      { ...blank('工资'), person: '乙', unit: 250, rateSource: { person: '乙' } }
    ]
    fillCostColumn(lines, [{ ...lines[0], unit: 180 }, lines[1]], 'unit', 0, 1)
    assert.equal(lines[1].unit, 180)
    assert.equal(lines[1].person, '乙')
    assert.equal(lines[1].rateSource, undefined)
    assert.equal(lines[0].unit, '')
  })
})
