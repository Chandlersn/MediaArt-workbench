/* global describe, it */
import assert from 'node:assert/strict'
import { utils } from 'xlsx'
import { exportCSV } from '../../src/components/settings/dataExport.js'
import { costWorkbook } from '../../src/services/costExport.js'
import {
  certificateLine,
  estimateHistory,
  estimatePreview,
  estimateRecords,
  mealLine,
  supplyLines
} from '../../src/utils/costEstimates.js'
import { blank, toRecord } from '../../src/utils/costs.js'
import { parseCsv } from '../../src/utils/importCsv.js'

const project = { id: 'p', startDate: '2027-01-01', endDate: '2027-01-03' }
const source = {
  projectId: project.id,
  generatedAt: '2027-01-01T10:00:00+08:00',
  sourceVersion: 'a'.repeat(64)
}
const history = rows => estimateHistory(rows, project.id)
const certificate = (active, reprints, rows = [], unit = 3.5) =>
  certificateLine({ unit, reprints }, { active, withdrawn: 1 }, history(rows))
const list = (id, items = '彩带,红色,米,1.25') => ({
  id,
  title: '展演,舞台',
  links: [{ type: 'project', id: project.id }],
  fields: { scope: '项目清单', items: '物料名称,规格型号,单位,数量\n' + items }
})
function ribbon() {
  const [line] = supplyLines(list('a'), project.id, history([])).lines
  line.unit = 2.1
  const [row] = estimateRecords(estimatePreview([line]), source)
  return { ...row, id: 'ribbon' }
}
async function exportsFor(records) {
  const book = costWorkbook(records, new Map([[project.id, '展演']]))
  const sheet = name => utils.sheet_to_json(book.Sheets[name], { header: 1 })
  const text = await exportCSV(
    { load: async () => {}, getData: key => (key === 'finances' ? records : []) },
    { finances: true }
  )
  const [, ...csv] = parseCsv(text, { matrix: true }).filter(row => row.some(Boolean))
  return { sheet, csv }
}

describe('项目自动测算', () => {
  it('人数调整按上一次核对差额，沿用编号并保留第一次金额', () => {
    function preview(staff, rows = []) {
      const draft = { staffBasis: 'manual', staff, daysBasis: 'project', meals: 2, unit: 35 }
      return estimatePreview([mealLine(draft, rows, project, history(rows))])
    }
    const [first] = estimateRecords(preview(20), source)
    first.id = 'meal'
    assert.equal(first.amount, 4200)
    const increase = preview(25, [first])
    assert.equal(increase.delta, 105000)
    const [second] = estimateRecords(increase, source)
    const decrease = preview(23, [second])
    assert.deepEqual([decrease.prior, decrease.next, decrease.delta], [525000, 483000, -42000])
    const [third] = estimateRecords(decrease, source)
    assert.equal(third.id, 'meal')
    assert.equal(third.costDetail.estimate.initialCents, 420000)
    assert.equal(first.costDetail.estimate.staff, 20)
  })

  it('有效份数和补印份数一增一减仍更新依据，取数时间变化不重复保存', () => {
    const rows = estimateRecords(estimatePreview([certificate(10, 2)]), source)
    const preview = estimatePreview([certificate(11, 1, rows)])
    assert.equal(preview.delta, 0)
    assert.equal(preview.changes.length, 1)
    const fresh = {
      ...source,
      sourceVersion: 'b'.repeat(64),
      generatedAt: '2027-01-02T10:00:00+08:00'
    }
    const updated = estimateRecords(preview, fresh)
    assert.equal(updated[0].costDetail.estimate.active, 11)
    assert.equal(updated[0].costDetail.estimate.capturedAt, fresh.generatedAt)
    const same = estimatePreview([certificate(11, 1, updated)])
    assert.equal(same.unchanged, 1)
    assert.throws(() => estimateRecords(same, source), /没有可保存/)
  })

  it('拒绝空数量、超限份数、非整数补印和超过两位小数的单价', () => {
    for (const line of [
      certificate(0, 0),
      certificate(100000, 1),
      certificate(1, 0.5),
      certificate(1, 0, [], 1.235)
    ]) {
      assert.ok(estimatePreview([line]).error)
    }
  })

  it('仅锁定本项目已转单的来源，同名物料不能跨清单沿用，移除清单行仅提示', () => {
    const saved = ribbon()
    assert.equal(saved.amount, 2.63)
    const linked = { projectId: project.id, costDetail: { kind: '报销', planId: saved.id } }
    const changed = list('a', '彩带,红色,米,2')
    const other = history([saved, { ...linked, projectId: 'other' }])
    assert.equal(estimatePreview(supplyLines(changed, project.id, other).lines).delta, 157)
    const locked = history([saved, linked])
    const { lines } = supplyLines(changed, project.id, locked)
    assert.equal(lines[0].locked, true)
    lines[0].selected = true
    assert.deepEqual(estimatePreview(lines).changes, [])
    const [independent] = supplyLines(list('b'), project.id, locked).lines
    assert.equal(independent.previous, undefined)
    assert.equal(independent.unit, '')
    assert.equal(independent.locked, false)
    const replaced = supplyLines(list('a', '彩带,蓝色,米,2'), project.id, locked)
    assert.deepEqual(replaced.removed, [saved])
  })

  it('混合导出保留旧列，测算依据在 Excel 和 CSV 中对齐且不计入流水', async () => {
    const manual = toRecord({ ...blank('测算'), unit: 5 }, '测算', project.id, '2027-01-01')
    const income = { id: 'cash', projectId: project.id, type: '收入', amount: 100 }
    const legacy = await exportsFor([manual, income])
    const first = estimateRecords(estimatePreview([certificate(5, 0)]), source)
    const [updated] = estimateRecords(estimatePreview([certificate(3, 1, first)]), source)
    const { sheet, csv } = await exportsFor([manual, income, updated, ribbon()])
    const [headers, ordinary, cert, material] = sheet('测算明细')
    const columns = ['测算来源', '测算公式', '首次测算（元）', '较首次差额（元）', '取数时间']
    assert.deepEqual(headers, [...legacy.sheet('测算明细')[0], ...columns])
    assert.deepEqual(csv[0], [...legacy.csv[0], ...columns])
    assert.equal(legacy.csv[0].at(-1), '计费单位')
    assert.deepEqual(sheet('工资明细'), legacy.sheet('工资明细'))
    assert.deepEqual(sheet('收支流水'), legacy.sheet('收支流水'))
    assert.deepEqual(ordinary.slice(-5), ['', '', '', '', ''])
    for (const [name, value] of [['数量', 1.25], ['次数', 1], ['单价', 2.1], ['金额', 2.63]]) {
      assert.equal(material[headers.indexOf(name)], value)
      assert.equal(csv[4][csv[0].indexOf(name)], String(value))
    }
    assert.deepEqual(cert.slice(-5), [
      '全部批次 · 已排除退赛 1 份',
      '（3 份有效 + 1 份补印）× ¥3.50',
      17.5,
      -3.5,
      source.generatedAt
    ])
    assert.deepEqual(material.slice(-6), [
      '米',
      '项目清单 · 展演,舞台',
      '1.25 米 × ¥2.10',
      2.63,
      0,
      source.generatedAt
    ])
    assert.ok(csv.every(row => row.length === csv[0].length))
    assert.deepEqual(csv[1].slice(-5), ordinary.slice(-5))
    assert.deepEqual(csv[2].slice(-5), ordinary.slice(-5))
    assert.deepEqual(csv[3].slice(-5), cert.slice(-5).map(String))
    assert.deepEqual(csv[4].slice(-6), material.slice(-6).map(String))
  })
})
