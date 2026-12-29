import { normalizeLibraries } from '../../src/utils/businessLibraries.js'
import {
  validEntryTool,
  entryInstruction,
  entrySchema,
  entryIssue,
  titleKey,
  priorTitles,
  libraryDirectory
} from '../../src/utils/entryTools.js'

const libs = normalizeLibraries({}).libraries
const lib = id => libs.find(l => l.id === id)
const entry = fields => ({ title: '冬季展演', fields })
const valid = (entries, extra = {}) =>
  validEntryTool('mediaart_prepare_entries', { libraryId: 'lib_reviews', entries, ...extra })

describe('外部助手填写业务资料', () => {
  it('每种工具按白名单校验，拒绝文件路径和直接写入指令', () => {
    assert.ok(validEntryTool('mediaart_list_libraries', { query: '场地', offset: 0 }))
    assert.ok(!validEntryTool('mediaart_list_libraries', { offset: -1 }))
    assert.ok(!validEntryTool('mediaart_library_schema', { libraryId: '' }))
    assert.ok(!validEntryTool('mediaart_entry_status', { ticket: 'ok', raw: true }))
    assert.ok(!validEntryTool('mediaart_confirm_entries', {}))
    for (const arg of [{ path: 'C:/test' }, { archive: 1 }, { save: true }, { projectId: ' \t' }]) {
      assert.ok(!valid([entry({})], arg))
    }
    for (const fields of [
      { prototype: 'abc' },
      { constructor: 'abc' },
      JSON.parse('{"__proto__":"abc"}'),
      { a: ['a'] },
      { a: 1 },
      { a: '\u0000' },
      Object.create({ a: 'abc' })
    ]) {
      assert.ok(!valid([entry(fields)]))
    }
    const accessor = Object.defineProperty({}, 'a', {
      enumerable: true,
      get() {
        throw Error('不应执行取值器')
      }
    })
    assert.ok(!valid([entry(accessor)]))
  })
  it('接收长篇中文和段落，按字数、条数及整批 UTF-8 字节数限制', () => {
    const full = entry({ result: '成绩\n\t'.repeat(2000) })
    assert.ok(valid([full], { archive: true }))
    assert.ok(!valid([entry({ result: full.fields.result + 'x' })]))
    assert.ok(!valid([]))
    assert.ok(valid(Array(20).fill(entry({}))))
    assert.ok(!valid(Array(21).fill(entry({}))))
    assert.ok(!valid(Array(3).fill(entry({ notes: '中'.repeat(8000) }))))
    assert.ok(!valid([{ ...full, tags: ['\n'] }]))
    assert.ok(!valid([{ ...full, description: '🍎'.repeat(2001) }]))
    assert.ok(!valid([{ ...full, title: '  ' }]))
  })
  it('目录和字段只展示收录所需的结构，隐藏内部说明、样例及真实数据', () => {
    const gear = lib('lib_gear')
    const fields = gear.fields.map(f => ({ ...f, hint: '私有提示', outline: '内部说明' }))
    const library = { ...gear, fields, entries: ['正文'], desc: '库说明' }
    const directory = libraryDirectory([library], { query: '物料' })
    assert.deepEqual(directory.libraries, [
      { libraryId: gear.id, name: gear.name, group: gear.group }
    ])
    const schema = entrySchema({
      library,
      project: { id: 'p', name: '项目名称' },
      facts: { overview: '私有汇总' },
      canArchive: false
    })
    assert.deepEqual(schema.fields.find(f => f.kind === 'select').options, [
      '可用',
      '使用中',
      '待维修',
      '已报废'
    ])
    assert.doesNotMatch(JSON.stringify(schema), /私有|内部|正文|库说明|项目名称/)
    const reviews = entrySchema({
      library: lib('lib_reviews'),
      facts: { overview: '内容' },
      canArchive: true
    })
    assert.ok(reviews.fields.find(f => f.key === 'background').autoFill)
    assert.ok(!reviews.fields.find(f => f.key === 'retrospect').autoFill)
    assert.doesNotMatch(JSON.stringify(reviews), /内容/)
    assert.throws(() => entrySchema({ library: { ...gear, fields: [{ key: '__proto__' }] } }))
  })
  it('与手工录入共用自定义类型、必填项和选项校验', () => {
    const gear = lib('lib_gear')
    const custom = {
      ...gear,
      fields: [...gear.fields, { kind: 'date', label: '使用日', key: 'day', required: true }]
    }
    const check = fields => entryIssue(entry(fields), custom)
    assert.match(check({}), /必填/)
    assert.match(check({ day: '2025-02-29' }), /日期/)
    assert.match(check({ quantity: '两个' }), /数字/)
    assert.match(check({ status: '丢失' }), /选项/)
    assert.match(check({ model: 'a\nb' }), /一行/)
    assert.match(check({ unknown: 'x' }), /未知/)
    assert.equal(check({ day: '2024-02-29', quantity: '2', status: '可用' }), '')
  })
  it('标题查重区分项目，对齐全角、大小写和空格', () => {
    const rows = [
      { title: 'Ａ区   音箱', links: [{ type: 'project', id: 'a' }] },
      { title: 'B区音箱', links: [{ type: 'project', id: 'b' }] }
    ]
    const titles = priorTitles(rows, { id: 'a' })
    assert.ok(titles.has(titleKey('a 区音箱')))
    assert.ok(!titles.has(titleKey('B区音箱')))
    assert.equal(priorTitles(rows).size, 2)
  })
  it('指令继承当前范围，禁止擅自归档和代点确认', () => {
    const prompt = entryInstruction({
      projectId: 'xyz',
      libraryId: 'lib_reviews',
      content: '不应复制的草稿'
    })
    assert.match(prompt, /"projectId":"xyz"/)
    assert.match(prompt, /mediaart_library_schema.*mediaart_prepare_entries/)
    assert.match(prompt, /autoFill/)
    assert.match(prompt, /canArchive/)
    assert.match(prompt, /代点确认/)
    assert.doesNotMatch(prompt, /不应复制的草稿/)
    assert.match(entryInstruction({}), /mediaart_list_libraries/)
  })
})
