import assert from 'node:assert/strict'
import { read, utils } from 'xlsx'
import { CFB } from 'xlsx/xlsx.mjs'
import { buildImportWorkbook } from '../../src/services/importWorkbook.js'

function unpack(columns, sheetName = '报名名单') {
  const bytes = buildImportWorkbook(columns, sheetName)
  assert.ok(bytes instanceof Uint8Array)
  const zip = CFB.read(bytes, { type: 'array' })
  const xml = new TextDecoder().decode(CFB.find(zip, '/xl/worksheets/sheet1.xml').content)
  const book = read(bytes, { type: 'array', cellNF: true })
  return { xml, book, sheet: book.Sheets[sheetName] }
}

describe('Excel 导入模板', () => {
  it('以当前标题生成空表，文本列保留前导零、长证件号和日期，不含保存过的内容', () => {
    const { book, sheet, xml } = unpack([
      { label: '姓名', type: 'text', value: '不得导出' },
      { label: '联系电话', type: 'text', width: 21 },
      { label: '身份证号', type: 'text' },
      { label: '自定义·日期', type: 'date' },
      { label: '自定义·人数', type: 'number' }
    ])
    assert.deepEqual(book.SheetNames, ['报名名单'])
    assert.equal(sheet['!ref'], 'A1:E501')
    for (const addr of ['B2', 'C2', 'D2', 'E501']) {
      assert.equal(sheet[addr].z, '@')
      assert.equal(sheet[addr].v, '')
    }
    assert.doesNotMatch(xml, /不得导出/)
    assert.match(xml, /sqref="D2:D501"[^>]*2028-03-09/)
    assert.match(xml, /sqref="E2:E501"[^>]*数字/)
    const matrix = utils.sheet_to_json(sheet, { header: 1 })
    assert.deepEqual(matrix[0], ['姓名', '联系电话', '身份证号', '自定义·日期', '自定义·人数'])
    assert.ok(matrix.slice(1).every(row => row.every(v => v === '')))
  })

  it('下拉使用命名区域保留长列表与特殊字符，允许手填建议之外的值', () => {
    const label = '自定义·校区 & "班级" <A> _x0041_'
    const options = [
      '001',
      '甲,乙',
      '"双引号"',
      'A<B>&C',
      '=1+2',
      '_x0041_',
      ...Array.from({ length: 80 }, (_, i) => '分校区 ' + i)
    ]
    const { book, sheet, xml } = unpack(
      [
        { label: '机构名称', type: 'text' },
        { label, type: 'select', options, hint: '选项 "<A>" & $&' },
        { label: '自定义·参加', type: 'boolean' },
        { label: '机构类型', options: ['培训机构', '艺术团'], suggest: true }
      ],
      '机构名单'
    )
    assert.equal(sheet.B1.v, label)
    assert.deepEqual(book.SheetNames, ['机构名单', '_workbench_options'])
    assert.equal(book.Workbook.Sheets[1].Hidden, 1)
    const dictionary = book.Sheets._workbench_options
    options.forEach((v, i) => {
      assert.equal(dictionary['A' + (i + 1)].v, v)
      assert.equal(dictionary['A' + (i + 1)].f, undefined)
    })
    assert.equal(dictionary.B1.v, '是')
    assert.equal(dictionary.B2.v, '否')
    assert.equal(book.Workbook.Names[0].Ref, "'_workbench_options'!$A$1:$A$86")
    assert.match(xml, /<dataValidations count="3">/)
    assert.match(xml, /sqref="B2:B501"[^>]*showErrorMessage="1"/)
    assert.match(xml, /sqref="D2:D501"[^>]*showErrorMessage="0"/)
    assert.ok(xml.includes('prompt="选项 &quot;&lt;A&gt;&quot; &amp; $&amp;"'))
    for (const { Name } of book.Workbook.Names)
      assert.ok(xml.includes('<formula1>' + Name + '</formula1>'))
  })

  it('连续生成时不缓存旧列或旧选项，支持超过 Z 的列', () => {
    const fields = Array.from({ length: 26 }, (_, i) => ({ label: '字段' + i, type: 'text' }))
    const previous = unpack([
      ...fields,
      { label: '自定义·旧列', type: 'select', options: ['一', '二'] }
    ])
    assert.match(previous.xml, /sqref="AA2:AA501"/)
    const next = unpack([{ label: '项目名称', type: 'text' }], '项目名单')
    assert.deepEqual(next.book.SheetNames, ['项目名单'])
    assert.equal(next.sheet.A1.v, '项目名称')
    assert.equal(next.sheet.B1, undefined)
    assert.doesNotMatch(next.xml, /dataValidations|旧列/)
  })
})
