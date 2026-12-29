import * as XLSX from 'xlsx'
import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import bridge from '../../electron/printpress.cjs'
import {
  readSheet,
  sheetWorkbook,
  handoffSheet,
  sheetOptions,
  sheetFilename
} from '../../src/utils/activitySheets.js'
import { supplyColumns } from '../../src/utils/supplySheet.js'
import { programColumns } from '../../src/utils/programSheet.js'

const order = {
  kind: 'supplies',
  title: '设备 / 声音',
  projectId: '春',
  columns: supplyColumns,
  rows: [[1, '线材', '001', '米', 2, '内部\r\n说明']]
}
const program = {
  kind: 'program',
  title: '音乐节',
  projectId: '春',
  columns: programColumns,
  rows: [
    [
      '007',
      '=春日',
      '测试队',
      '声乐',
      '四级',
      '少儿组',
      '2026-12-29 10:30',
      3,
      '甲机构',
      '指导老师甲',
      '仅限舞台',
      '音乐节',
      '决赛',
      '主会场'
    ]
  ]
}
describe('活动表格输出与批印坊列映射', () => {
  it('七种用途按列名投影，工作簿只含一张对应的表，公式样式的标题保持文本', () => {
    for (const source of [order, program]) {
      for (const [index, option] of sheetOptions[source.kind].entries()) {
        const data = readSheet(source, index)
        const xlsx = sheetWorkbook(XLSX.utils, data)
        const sheet = xlsx.Sheets[xlsx.SheetNames[0]]
        assert.equal(xlsx.SheetNames.length, 1)
        const output = XLSX.utils.sheet_to_json(sheet, { header: 1 })
        assert.deepEqual(output[0], data.columns)
        assert.deepEqual(output[1], data.rows[0])
        assert.equal(output.length, 2)
        const packet = handoffSheet(data)
        assert.equal(packet.rows.length, 1)
        assert.ok(bridge.validPayload(packet), option.name)
        assert.deepEqual(packet.columns, output[0])
        if (source === order) {
          assert.doesNotMatch(JSON.stringify(output), /单价|金额|报价/)
          if (index) assert.doesNotMatch(JSON.stringify(output), /内部/)
        } else {
          assert.equal(packet.columns[0], '出场号')
          assert.equal(packet.rows[0][0], '007')
          assert.doesNotMatch(JSON.stringify(packet.columns), /序号|原出场号/)
        }
        if (option.name === '观众节目单')
          assert.doesNotMatch(JSON.stringify(output), /舞台|指导|主会场/)
        if (source === program && !index)
          assert.deepEqual([sheet.B2.t, sheet.B2.v, sheet.B2.f], ['s', '=春日', undefined])
      }
    }
    assert.equal(sheetFilename(order.title), '设备 _ 声音.xlsx')
    assert.throws(() => readSheet({ ...order, columns: ['数量'] }, 1), /字段/)
  })
  it('旧版物料即使带有价格列和汇总行，两种输出也只取物料字段', () => {
    const old = {
      ...order,
      columns: [...order.columns, '单价（元）', '金额（元）'],
      rows: [[...order.rows[0], 3.75, 7.5]],
      totals: ['合计', '', '', '', 2, '', '', 7.5]
    }
    for (const index of [0, 1, 2]) assert.deepEqual(readSheet(old, index), readSheet(order, index))
  })
  it('不允许空行、非法列名、额外数据类型或跨类型的交接请求', () => {
    const packet = handoffSheet(readSheet(order))
    for (const patch of [
      { kind: 'open' },
      { kind: undefined },
      { columns: ['--allow-write'], rows: [['test']] },
      { columns: ['名称', '名称'], rows: [['1', '2']] },
      { columns: ['constructor'], rows: [['test']] },
      { columns: ['名称'], rows: [[' ']] },
      { columns: ['名称'], rows: [['字'.repeat(30001)]] }
    ]) {
      assert.equal(bridge.validPayload({ ...packet, ...patch }), false)
    }
    assert.throws(() => readSheet({ ...program, rows: [[1]] }), /列数/)
    assert.throws(
      () => readSheet({ ...order, rows: [[...order.rows[0].slice(0, -1), { f: '1' }]] }),
      /异常/
    )
    const long = readSheet({
      ...order,
      rows: [[...order.rows[0].slice(0, -1), '字'.repeat(30001)]]
    })
    assert.throws(() => handoffSheet(long), /过长/)
  })
  it('别名必须一致，使用回读后的内部列名，保留前导零和换行，同表复用不重复写入', async () => {
    const payload = handoffSheet(readSheet(order))
    payload.columns[4] = '数量（米）'
    const commands = []
    let saved
    const run = async args => {
      commands.push(args)
      assert.equal(args[0], 'dataset')
      if (args[1] === 'list') return saved ? [saved] : []
      if (args[1] === 'import') {
        assert.ok(!existsSync(saved?.path || ''))
        const csv = readFileSync(args[2], 'utf8')
        assert.match(csv, /"单位","数量（米）","备注"/)
        assert.match(csv, /"001"/)
        assert.match(csv, /"内部\n说明"/)
        const columns = payload.columns.map(alias => ({
          alias,
          key: alias.replace(/[（）]/gu, '')
        }))
        saved = {
          id: 'ds1',
          source: { fileName: basename(args[2]) },
          name: args[4],
          columns,
          path: args[2],
          rows: payload.rows.map(row =>
            Object.fromEntries(columns.map(({ key }, i) => [key, row[i]]))
          )
        }
        return saved
      }
      if (args[1] === 'get') return saved
      assert.equal(args[1], 'set-column-print')
      return {}
    }
    assert.equal((await bridge.transfer(payload, run)).state, 'imported')
    assert.equal(existsSync(saved.path), false)
    assert.deepEqual(
      commands.filter(a => a[1] === 'set-column-print').map(a => a[3]),
      saved.columns.map(col => col.key)
    )
    commands.length = 0
    assert.equal((await bridge.transfer(payload, run)).state, 'reused')
    saved.columns[0].alias = '改过的标题'
    assert.equal((await bridge.transfer(payload, run)).state, 'conflict')
    saved.columns[0].alias = '序号'
    saved.rows[0]['数量米'] = '0'
    assert.equal((await bridge.transfer(payload, run)).state, 'conflict')
    assert.ok(commands.every(a => a[1] === 'list' || a[1] === 'get'))
  })
})
