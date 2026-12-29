import assert from 'node:assert/strict'
import { utils, write } from 'xlsx'
import { inspectBatch, preparePlayers, templateColumns } from '../../src/utils/importTemplates.js'
import { openImportWorkbook } from '../../src/utils/importSheet.js'
import { previewRegistration, readSheet } from '../../src/utils/registration.js'
import { decodeCsv } from '../../src/utils/importCsv.js'

const fields = [
  { name: '班级', type: 'select', options: ['A', 'B'] },
  { name: '入学日期', type: 'date' }
]
const inspect = (scope, row) =>
  inspectBatch(scope, { headers: Object.keys(row), rows: [row] }, fields)

describe('按配置生成并核对导入模板', () => {
  it('专业等级与参赛组别分开导入，拒绝同一组别列重复出现', () => {
    for (const kind of ['players', 'registration']) {
      assert.ok(templateColumns(kind, { fields }).some(c => c.label === '参赛组别'))
      for (const name of ['组别', '参赛组别']) {
        const result = templateColumns(kind, { fields: [{ name, type: 'select', options: ['青年组'] }] })
        assert.deepEqual(result.filter(c => c.label.includes('组别')).map(c => c.label), ['自定义·' + name])
      }
    }
    const data = { 姓名: '选手甲', 专业等级: '八级', 组别: '少年组' }
    const row = readSheet([Object.keys(data), Object.values(data)], '现场').rows[0]
    assert.equal(row.values.level, '八级')
    assert.equal(row.values['自定义·参赛组别'], '少年组')
    const checked = inspect('players', data)
    assert.equal(checked.records[0]['自定义·参赛组别'], '少年组')
    assert.equal(checked.records[0].专业等级, '八级')
    assert.throws(() => inspect('players', { ...data, 参赛组别: '青年组' }), /重名/)
    assert.throws(() => readSheet([['姓名','组别','自定义·参赛组别']], '现场'), /重复/)
  })
  it('选手列表和合并报名表沿用同一默认项目、阶段、同名和证件检查', () => {
    const idCard = '11010519491231002X'
    const context = {
      projects: [
        { id: 'p', name: '当前项目', stageNames: ['签到', '复核'] },
        { id: 'q', name: '另一项目', stageNames: ['展演'] }
      ],
      organizations: [{ id: 'org', name: '艺术团' }],
      players: [{ name: '甲', projectId: 'p', orgId: 'org', idCard }],
      extraDefaults: fields,
      commonStages: ['通用赛段']
    }
    const matrix = [
      ['姓名', '所属项目', '赛段', '身份证号', '自定义·班级'],
      ['甲'],
      ['乙', '', '', idCard.toLowerCase()],
      ['丙', '', '', '', 'A'],
      ['丙'],
      ['甲', '另一项目'],
      ['丁', '另一项目', '特邀'],
      ['戊', '不存在']
    ]
    const source = readSheet(matrix, '艺术团.xlsx').rows
    const all = previewRegistration(source, context, { project: 'p' })
    const headers = matrix[0]
    const rows = matrix
      .slice(1)
      .map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])))
    const { records } = inspectBatch('players', { headers, rows }, fields)
    const batch = preparePlayers(records, context, 'p', { base: '艺术团' })
    const outcome = r => [
      r.player.project_id,
      r.player.org_id,
      r.player.stage,
      r.checked,
      r.duplicate,
      r.review,
      r.error
    ]
    assert.deepEqual(batch.checks.map(outcome), all.map(outcome))
    assert.deepEqual(
      batch.checks.map(r => r.duplicate),
      [true, true, false, true, false, false, false]
    )
    assert.deepEqual(
      batch.checks.map(r => r.review),
      [false, false, false, false, true, true, false]
    )
    assert.equal(batch.checks[4].player.stage, '展演')
    assert.equal(batch.checks[5].player.stage, '特邀')
    assert.deepEqual(
      batch.rows.map(r => [r.name, r.stage, r.project_id, r['自定义·班级']]),
      [['丙', '签到', 'p', 'A']]
    )
    assert.match(batch.errors[0], /不存在/)
    assert.throws(() => preparePlayers(records, context, 'removed'), /项目已不可用/)
    assert.match(
      preparePlayers([{ 姓名: '甲', 所属项目: '另一项目', project_id: 'p' }], context).errors[0],
      /编号不符/
    )
  })

  it('三类模板每个表头都可直接导回；两种选手表头也能在报名入口互认', () => {
    for (const scope of ['projects', 'organizations', 'players', 'registration']) {
      const labels = templateColumns(scope, { fields }).map(c => c.label)
      const row = Object.fromEntries(labels.map(k => [k, '']))
      const result = inspect(scope === 'registration' ? 'players' : scope, row)
      assert.deepEqual(result.notes, [])
      assert.deepEqual(result.issues, [])
      assert.equal(Object.keys(result.records[0]).length, labels.length)
      if (['players', 'registration'].includes(scope)) {
        const parsed = readSheet(
          [labels, labels.map(k => (k === '姓名' ? '小禾' : k))],
          '示例.xlsx'
        )
        assert.deepEqual(parsed.ignored, [])
        assert.ok(['级别', '专业等级'].includes(parsed.rows[0].values.level))
        assert.ok(['赛段', '当前阶段'].includes(parsed.rows[0].values.stage))
      }
    }
  })
  it('保留旧列和自定义文本，识别旧称，拒绝同义列或错误的模板类型', () => {
    const old = inspect('organizations', {
      机构名称: '星光',
      合作等级: '普通合作',
      机构地址: '东区',
      '自定义·旧列': '001',
      未知: '甲'
    })
    assert.equal(old.records[0].合作级别, '普通合作')
    assert.equal(old.records[0].地址, '东区')
    assert.equal(old.records[0]['自定义·旧列'], '001')
    assert.equal(old.notes.length, 2)
    assert.equal(
      inspect('projects', { 项目名称: '作品展', 项目负责人: '张老师' }).records[0].负责人,
      '张老师'
    )
    assert.throws(() => inspect('players', { 姓名: '甲', 级别: '甲', 专业等级: '乙' }), /相同/)
    assert.throws(() => inspect('projects', { 姓名: '甲' }), /项目名称/)
    assert.throws(
      () => inspect('players', { 姓名: '甲', '自定义·A': 'A', '自定义·Ａ': 'A' }),
      /重名/
    )
    assert.equal(decodeCsv(Uint8Array.of(0xd0, 0xd5, 0xc3, 0xfb)), '姓名')
  })
  it('第六行以后的数据也按当前类型和选项预检，不依赖预览行数', () => {
    const headers = ['姓名', '自定义·班级', '自定义·入学日期']
    const rows = Array.from({ length: 7 }, (_, i) => ({
      姓名: '学员' + i,
      '自定义·班级': i === 5 ? '已停用' : 'A',
      '自定义·入学日期': i === 6 ? '2028-02-31' : ''
    }))
    const result = inspectBatch('players', { headers, rows }, fields)
    assert.equal(result.issueCount, 2)
    assert.match(result.issues[0], /第 7 行.*班级.*A、B/)
    assert.match(result.issues[1], /第 8 行.*入学日期/)
  })
  it('Excel 真实日期按工作簿纪元转成年月日，数字列保持数值', async () => {
    for (const date1904 of [false, true]) {
      const sheet = utils.aoa_to_sheet([
        ['日期', '预算'],
        [date1904 ? 43830 : 45292, 45292]
      ])
      sheet.A2.z = 'm/d/yy'
      const book = utils.book_new()
      utils.book_append_sheet(book, sheet, '项目名单')
      book.Workbook = { WBProps: { date1904 } }
      const [table] = await openImportWorkbook(write(book, { type: 'array', bookType: 'xlsx' }))
      assert.deepEqual(table.read()[1], ['2024-01-01', 45292])
    }
  })
})
