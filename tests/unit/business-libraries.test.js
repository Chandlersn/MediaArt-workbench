import assert from 'node:assert/strict'
import {
  makeFieldKey,
  normalizeLibraries,
  validateLibrary,
  validateRecord
} from '../../src/utils/businessLibraries.js'

describe('业务资料库', () => {
  it('seeds independent editable defaults only when definitions are absent', () => {
    const defaults = normalizeLibraries({ guide: [], case: [], solutions: [] })
    assert.deepEqual(
      defaults.libraries.map(lib => lib.id),
      ['lib_reviews', 'lib_gear', 'lib_contacts', 'lib_venues']
    )
    for (const lib of defaults.libraries) {
      assert.equal(validateLibrary(lib, defaults.libraries), '')
      assert.deepEqual(defaults[lib.id], [])
    }
    defaults.libraries[0].fields[0].label = '修改'
    assert.notEqual(normalizeLibraries().libraries[0].fields[0].label, '修改')
    assert.deepEqual(normalizeLibraries({ libraries: [] }), { libraries: [] })
    assert.deepEqual(normalizeLibraries([]), { libraries: [] })
  })

  it('makes legacy answers readable without changing IDs, dates, links or the input snapshot', () => {
    const row = {
      id: 'a',
      title: '项目',
      type: 'case',
      tags: ['复盘'],
      author: '甲',
      links: [{ type: 'project', id: 'x', name: '演出' }],
      createdAt: '2025-01-01',
      updatedAt: '2025-01-08',
      fields: { background: '筹备', retrospect: '总结', archivedKey: '保留' }
    }
    const old = {
      case: [row],
      solutions: [{ id: 'b', title: '准备', fields: { steps: '一二三' } }],
      tip: [{ id: 'c', title: '业务', fields: { note: '注意' } }]
    }
    const data = normalizeLibraries(old)
    const library = data.libraries.find(lib => lib.id === 'lib_history')
    assert.equal(library.name, '历史资料')
    assert.equal(validateLibrary(library, data.libraries), '')
    assert.equal(data.lib_history.length, 3)
    assert.equal(data.case, undefined)
    assert.equal(library.fields.find(def => def.key === 'retrospect').label, '复盘')
    assert.equal(library.fields.find(def => def.key === 'steps').label, '步骤')
    assert.deepEqual(
      data.lib_history.find(item => item.id === 'a'),
      { ...row, type: library.id }
    )
    assert.deepEqual(normalizeLibraries(data), data)
    data.lib_history.find(item => item.id === 'a').fields.background = '修改'
    assert.equal(row.fields.background, '筹备')
    assert.equal(row.type, 'case')
  })

  it('orders custom libraries and derives record type from the declared bucket', () => {
    const [first, second] = normalizeLibraries().libraries
    const data = normalizeLibraries({
      libraries: [second, first],
      [second.id]: [{ type: 'guide', id: 'report', title: '资料' }]
    })
    assert.deepEqual(data.libraries, [first, second])
    assert.equal(data[second.id][0].type, second.id)
    assert.deepEqual(data[first.id], [])
    assert.throws(() => normalizeLibraries({ libraries: [first, first] }), /重复/)
    assert.throws(() => normalizeLibraries({ libraries: null }), /格式/)
  })

  it('reads older plain text and rejects orphan records or colliding IDs before a write', () => {
    const legacy = { id: 0, title: '申请表', fields: '原表正文', tags: '旧版，模板' }
    const data = normalizeLibraries({ guide: [legacy] })
    assert.deepEqual(data.lib_history[0].fields, { body: '原表正文' })
    assert.deepEqual(data.lib_history[0].tags, ['旧版', '模板'])
    assert.equal(data.lib_history[0].id, 0)
    assert.throws(() => normalizeLibraries({ libraries: [], lib_missing: [legacy] }), /定义/)
    assert.throws(
      () => normalizeLibraries({ tip: [legacy], case: [{ ...legacy, id: '0' }] }),
      /重复/
    )
  })

  it('checks group-local names, stable keys, duplicate options and field limits', () => {
    const [lib] = normalizeLibraries().libraries
    const other = { ...lib, id: 'lib_copy', group: ' Team ', name: '会议A' }
    const draft = { ...lib, group: 'team', name: '会议Ａ' }
    assert.match(validateLibrary(draft, [other]), /同名/)
    assert.equal(validateLibrary({ ...draft, group: '' }, [other]), '')
    const keys = new Set(Array.from({ length: 100 }, () => makeFieldKey()))
    assert.equal(keys.size, 100)
    assert.ok([...keys].every(key => /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)))
    const option = {
      key: 'state',
      label: '状态',
      kind: 'select',
      options: ['a', 'b'],
      required: true
    }
    const check = (...fields) => validateLibrary({ ...lib, fields })
    assert.equal(check(option), '')
    assert.match(check(option, { ...option, key: 'State', label: '状态2' }), /重复/)
    assert.match(check(option, { ...option, key: 'next', label: ' 状态 ' }), /重复/)
    assert.match(check(...Array(51).fill(option)), /50/)
    for (const options of [[], [' '], ['a', 'Ａ'], 'a']) {
      assert.match(check({ ...option, options }), /选项/)
    }
  })

  it('validates new answers while retaining old choices for unrelated edits', () => {
    const lib = {
      id: 'lib_example',
      fields: [
        { key: 'state', label: '状态', kind: 'select', required: true, options: ['在用'] },
        { key: 'day', label: '日期', kind: 'date' },
        { key: 'amount', label: '数量', kind: 'number' },
        { key: 'url', label: '网站', kind: 'url' }
      ]
    }
    const item = {
      type: lib.id,
      title: '资料',
      fields: {
        state: '在用',
        day: '2024-02-29',
        amount: '0',
        url: 'https://example.org/'
      }
    }
    assert.equal(validateRecord(item, lib), '')
    assert.equal(
      validateRecord(
        { title: '临时校验', fields: { day: '2024-02-29' } },
        { fields: [lib.fields[1]] }
      ),
      ''
    )
    for (const change of [
      { amount: 'NaN' },
      { day: '2025-02-29' },
      { url: 'javascript:alert(1)' },
      { state: '   ' },
      { state: '已移除' }
    ]) {
      assert.ok(validateRecord({ ...item, fields: { ...item.fields, ...change } }, lib))
    }
    const old = { ...item, fields: { state: '已移除' } }
    assert.equal(validateRecord({ ...old, title: '改名' }, lib, old), '')
    assert.match(validateRecord({ ...item, title: ' ' }, lib), /标题/)
  })
})
