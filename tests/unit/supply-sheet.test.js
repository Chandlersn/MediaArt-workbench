/* global describe, it */
import assert from 'node:assert/strict'
import { utils, write } from 'xlsx/xlsx.mjs'
import { normalizeLibraries, validateLibrary } from '../../src/utils/businessLibraries.js'
import {
  blankSupply,
  gearOptions,
  openSupplyList,
  parseSupplyTable,
  prepareSupplySave,
  readSupplyFile,
  summarizeSupplies,
  supplyColumns,
  supplyLists
} from '../../src/utils/supplySheet.js'

const project = { id: 'p1', name: '项目一' }
const other = { id: 'p2', name: '项目二' }
const line = {
  ...blankSupply(),
  name: '转接线',
  model: 'A,"B"',
  unit: '米',
  qty: '1.5',
  note: '临时\n寄放'
}
const list = { title: '舞台配置', author: '演示', lines: [line] }

describe('活动物料清单', () => {
  it('只输出六列，按单位分别汇总，未填单位和小数数量独立计算', () => {
    const sheet = summarizeSupplies([
      { ...line, qty: '0.1', price: '334.5' },
      { ...line, unit: '卷', qty: '5' },
      { ...line, unit: ' 米 ', qty: '0.2' },
      { ...line, unit: '' },
      blankSupply()
    ])
    assert.deepEqual(supplyColumns, ['序号', '物料名称', '规格型号', '单位', '数量', '备注'])
    assert.deepEqual(sheet.rows[0], [1, line.name, line.model, '米', 0.1, line.note])
    assert.equal(sheet.rows.length, 4)
    assert.ok(!JSON.stringify(sheet).includes('334.5'))
    assert.deepEqual(sheet.quantities, [
      { unit: '米', qty: 0.3 },
      { unit: '卷', qty: 5 },
      { unit: '', qty: 1.5 }
    ])
    assert.equal(sheet.totals, undefined)
    for (const bad of [
      { qty: '0' },
      { qty: '-1' },
      { qty: '10.005' },
      { qty: '1e4' },
      { name: '' },
      { qty: '1000000.01' }
    ]) {
      assert.equal(summarizeSupplies([{ ...line, ...bad }]).errors[0].index, 0)
    }
  })
  it('读取 CSV 与 Excel，兼容旧列并忽略价格、金额和合计行', async () => {
    const csv = new TextEncoder().encode('\uFEFF单价,名称,数量,小计,额外列\n2,"A,B",20,999,未选')
    const table = await readSupplyFile({ name: '物料.CSV', arrayBuffer: async () => csv })
    assert.deepEqual(table.lines, [{ ...blankSupply(), name: 'A,B', qty: '20' }])
    assert.deepEqual(table.ignored, ['额外列'])
    const book = utils.book_new()
    utils.book_append_sheet(
      book,
      utils.aoa_to_sheet([
        ['序号', '物料名称', '规格型号', '单位', '数量', '单价（元）', '金额（元）', '备注'],
        [1, line.name, line.model, line.unit, 1.5, '错值', 24, line.note],
        ['已报价合计', '', '', '米', 1.5, '', 24, '']
      ]),
      '物料'
    )
    const file = {
      name: '表格.xlsx',
      arrayBuffer: async () => write(book, { type: 'array', bookType: 'xlsx' })
    }
    assert.deepEqual((await readSupplyFile(file)).lines, [line])
    utils.book_append_sheet(book, utils.aoa_to_sheet([['其他']]), '其他')
    await assert.rejects(readSupplyFile(file), /一张可见工作表/)
    assert.deepEqual(
      parseSupplyTable([
        ['品名', '金额', '数量'],
        ['车贴', 18, 3]
      ]).lines,
      [{ ...blankSupply(), name: '车贴', qty: '3' }]
    )
  })
  it('拒绝表头歧义、数量错误、列缺失及超量表格，错误指向原行号', () => {
    assert.throws(
      () =>
        parseSupplyTable([
          ['名称', '物品名称'],
          ['纸', '袋']
        ]),
      /重复/
    )
    assert.throws(() => parseSupplyTable([['数量'], [1]]), /物料名称/)
    assert.throws(() => parseSupplyTable([['名称'], ['纸', 1]]), /没有表头/)
    assert.throws(
      () =>
        parseSupplyTable([
          [],
          ['名称', '数量', '单价', '金额'],
          ['纸', 1, 2, 2],
          ['卡片', 0, 1, 2]
        ]),
      /第 4 行.*数量/
    )
    assert.throws(() => parseSupplyTable([['名称'], ...Array(1001).fill(['条幅'])]), /1000/)
  })
  it('设备库只带入名称、规格和单位，不挪用库存数量、单价、保管人或地点', () => {
    const scope = normalizeLibraries({})
    scope.libraries
      .find(l => l.id === 'lib_gear')
      .fields.push(
        { key: 'rate', label: '参考单价（元）', kind: 'number', required: false },
        { key: 'measure', label: '单位', kind: 'text' }
      )
    const item = {
      id: 'g',
      title: '灯',
      fields: {
        model: '小号',
        owner: '未公开',
        location: '未公开',
        quantity: '32',
        status: '可用',
        measure: '台',
        rate: '178.9'
      }
    }
    scope.lib_gear = [item, { ...item, id: 'gone', fields: { status: '已报废' } }]
    const options = gearOptions(scope)
    assert.equal(options.length, 1)
    assert.deepEqual(options[0].row, { ...blankSupply(), name: '灯', model: '小号', unit: '台' })
    assert.ok(!JSON.stringify(options).includes('178.9'))
    assert.ok(!JSON.stringify(options).includes('未公开'))
  })
  it('旧项目清单和常用清单只读取明细，套用和另存不带价格，也不改旧原文', () => {
    const { next, record: own } = prepareSupplySave({}, { ...list, project })
    const { next: all, record: shared } = prepareSupplySave(next, list)
    own.fields.items = '物料名称,规格型号,单位,数量,单价（元）,备注\n灯,LED,台,2,985,现场'
    shared.fields.items = '物料名称,规格型号,单位,数量,单价（元）\n灯,LED,台,2,985'
    assert.equal(openSupplyList(own, project.id).hasLegacyColumns, true)
    const before = JSON.stringify(all)
    const { lines: rows } = openSupplyList(own, project.id)
    assert.deepEqual(rows, [{ name: '灯', model: 'LED', unit: '台', qty: '2', note: '现场' }])
    assert.deepEqual(openSupplyList(shared).lines, [{ ...rows[0], note: '' }])
    const copy = prepareSupplySave(all, { ...list, project: other, lines: rows })
    assert.equal(openSupplyList(copy.record, other.id).hasLegacyColumns, false)
    assert.equal(copy.record.fields.items, '物料名称,规格型号,单位,数量,备注\n灯,LED,台,2,现场')
    const common = prepareSupplySave(all, {
      ...list,
      title: '新常用',
      lines: [{ ...rows[0], price: '985' }]
    })
    assert.equal(common.record.fields.items, '物料名称,规格型号,单位,数量\n灯,LED,台,2')
    assert.equal(JSON.stringify(all), before)
    assert.deepEqual(copy.next.lib_supply_lists.slice(0, 2), all.lib_supply_lists)
    own.fields.items = '物料名称,数量,不明列\n灯,1,说明'
    assert.throws(() => openSupplyList(own, project.id), /无法识别/)
  })
  it('从旧清单的完整 CSV 表头识别换行和全角括号，覆盖保存只保留新字段', () => {
    const { next, record } = prepareSupplySave({}, { ...list, project })
    record.fields.items = '物料名称,数量,"单价\n（元）",备注\n线材,3,10,后台'
    const opened = openSupplyList(record, project.id)
    assert.equal(opened.hasLegacyColumns, true)
    const saved = prepareSupplySave(next, {
      ...list,
      project,
      lines: opened.lines,
      original: record
    })
    assert.equal(saved.record.fields.items, '物料名称,规格型号,单位,数量,备注\n线材,,,3,后台')
    assert.equal(openSupplyList(saved.record, project.id).hasLegacyColumns, false)
  })
  it('首次原子建库，保留原记录，项目备注和项目名不进入常用清单', () => {
    const before = { guide: [{ id: 'legacy', title: '旧记录' }] }
    const { next: first, record: own } = prepareSupplySave(before, { ...list, project })
    assert.equal(before.libraries, undefined)
    assert.deepEqual(first.guide, before.guide)
    assert.equal(validateLibrary(first.libraries.at(-1), first.libraries), '')
    assert.deepEqual(openSupplyList(own, project.id).lines, [line])
    const { next: both, record: shared } = prepareSupplySave(first, list)
    assert.equal(first.lib_supply_lists.length, 1)
    assert.deepEqual(supplyLists(both, project.id), { project: [own], common: [shared] })
    assert.deepEqual(supplyLists(both, other.id), { project: [], common: [shared] })
    assert.deepEqual(supplyLists(both, ''), { project: [], common: [shared] })
    assert.ok(!JSON.stringify(shared).includes('寄放'))
    assert.ok(!JSON.stringify(shared).includes('项目一'))
    assert.deepEqual(openSupplyList(shared).lines, [{ ...line, note: '' }])
    assert.throws(() => openSupplyList(own, other.id), /关联/)
    assert.throws(
      () => prepareSupplySave(both, { ...list, project: other, original: own }),
      /已变更/
    )
    const misplaced = { ...own, links: [] }
    assert.deepEqual(supplyLists({ lib_supply_lists: [misplaced] }, '').common, [])
  })
  it('同名不覆盖，更新仅限本项目原条目，拒绝丢失其他端的修改', () => {
    const { next, record } = prepareSupplySave(normalizeLibraries({}), { ...list, project })
    assert.throws(() => prepareSupplySave(next, { ...list, project }), /同名/)
    const { next: more, record: second } = prepareSupplySave(next, { ...list, project: other })
    const update = { ...list, project, original: record, lines: [{ ...line, qty: '20' }] }
    const changed = prepareSupplySave(more, update)
    assert.equal(changed.record.id, record.id)
    assert.equal(openSupplyList(changed.record, project.id).lines[0].qty, '20')
    assert.equal(changed.next.lib_supply_lists[1], second)
    assert.throws(() => prepareSupplySave(changed.next, update), /已变更/)
    assert.throws(() => prepareSupplySave(next, { ...update, project: null }), /已变更/)
  })
  it('普通资料库改坏明细或模板字段时给出提示，原文不被改写', () => {
    const { next, record } = prepareSupplySave(normalizeLibraries({}), list)
    record.fields.items = '标题,说明\n明细,正文'
    assert.throws(() => openSupplyList(record), /物料名称/)
    assert.equal(record.fields.items, '标题,说明\n明细,正文')
    next.libraries.at(-1).fields.pop()
    assert.throws(() => prepareSupplySave(next, { ...list, title: '新清单' }), /字段已变更/)
    assert.equal(next.lib_supply_lists.length, 1)
  })
})
