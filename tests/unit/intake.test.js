import { readFile } from 'node:fs/promises'
import { previewRegistration, readSheet, readRegistrations } from '../../src/utils/registration.js'
import { groupReminders, guessType, nameMatcher, reminderText } from '../../src/utils/intake.js'

const context = {
  organizations: [{ id: 'o1', name: '艺术团' }, { id: 'o2', name: '青禾' }],
  projects: [{ id: 'p', name: '展演' }],
  players: [{ name: '王明', orgId: 'o1', projectId: 'p' }]
}

describe('智能报名表', () => {
  it('keeps project defaults local while respecting explicit rows and inferred organizations', () => {
    const both = { ...context, projects: [...context.projects, { id: 'p2', name: '夏季赛' }] }
    const data = readSheet([['姓名', '项目', '机构', '赛段'],
      ['甲'], ['乙', '展演'], ['丙', '夏季赛'], ['丁', '夏季赛', '青禾', '省赛'],
      ['戊', '夏季赛', '', '复赛']], '名单.csv')
    const defaults = { org: 'o1', stage: '决赛' }
    const scoped = previewRegistration(data.rows, both, { ...defaults, project: 'p' })
    assert.deepEqual(scoped.map(r => [r.player.project_id, r.player.org_id, r.player.stage, r.review, r.checked]), [
      ['p', 'o1', '决赛', false, true], ['p', 'o1', '决赛', false, true],
      ['p2', '', '初赛', true, false], ['p2', 'o2', '省赛', true, false], ['p2', '', '复赛', true, false]
    ])
    assert.ok(scoped.every(r => !r.error))
    const [inferred] = previewRegistration([{ ...data.rows[4], sheet: '青禾' }], both, { ...defaults, project: 'p' })
    assert.equal(inferred.player.org_id, 'o2')
    assert.equal(inferred.review, true)
    assert.equal(inferred.checked, false)
    const mixed = previewRegistration(data.rows, both, defaults)
    assert.ok(mixed.every(r => !r.review && r.checked))
    assert.equal(mixed[2].player.org_id, 'o1')
    assert.equal(mixed[2].player.stage, '决赛')
  })

  it('requires a replacement for an unavailable round only on rows that need it', () => {
    const data = readSheet([['姓名', '赛段'], ['甲'], ['乙', '省赛']], '名单.csv')
    const [blank, explicit] = previewRegistration(data.rows, context, { project: 'p', stage: '' })
    assert.equal(blank.player.stage, '')
    assert.match(blank.error, /请选择默认赛段/)
    assert.equal(blank.checked, false)
    assert.equal(explicit.player.stage, '省赛')
    assert.equal(explicit.checked, true)
  })

  it('recognizes both work and instructor headers and keeps old registrations unchanged', () => {
    for (const headers of [['作品名称', '指导老师'], ['作品名', '指导教师']]) {
      const data = readSheet([['姓名', ...headers], ['张一', ' 晨光 ', ' 陈老师 '],
        ['张二', '', '陆老师'], ['张三', '', '']], '报名.xlsx')
      assert.deepEqual(data.ignored, [])
      const rows = previewRegistration(data.rows, context)
      assert.deepEqual(rows[0].player.customFields, { workName: '晨光', instructor: '陈老师' })
      assert.deepEqual(rows[1].player.customFields, { instructor: '陆老师' })
      const legacy = readSheet([['姓名'], ['张三']], '旧表.csv')
      assert.deepEqual(rows[2].player, previewRegistration(legacy.rows, context)[0].player)
      assert.ok(!('customFields' in rows[2].player))
    }
  })

  it('rejects ambiguous or overlong certificate fields before import', () => {
    assert.throws(() => readSheet([['姓名', '作品名称', '作品名']], '表.xlsx'), /同义列/)
    const data = readSheet([['姓名', '作品名', '指导教师'], ['选手', '曲'.repeat(201)],
      ['选手', '', '师'.repeat(201)], ['选手', '曲'.repeat(200), '𠮷'.repeat(200)]], '表.csv')
    const rows = previewRegistration(data.rows, context)
    assert.ok(rows.slice(0, 2).every(r => !r.checked && r.error.includes('200')))
    assert.equal(rows[2].checked, true)
  })

  it('keeps category, level and group distinct when checking the README sample for duplicates', async () => {
    const data = await readFile(new URL('../../docs/examples/registration.csv', import.meta.url))
    const file = { name: 'registration.csv', size: data.length, arrayBuffer: async () => Uint8Array.from(data).buffer }
    const { entries, warnings } = await readRegistrations([file])
    assert.deepEqual(warnings, [])
    const rows = previewRegistration(entries, { ...context, players: [] }, { project: 'p', org: 'o2' })
    assert.deepEqual(rows.map(r => [r.player.name, r.checked, r.duplicate]), [
      ['李青', true, false], ['李青', false, true], ['陈云', true, false]
    ])
    assert.ok(rows.every(r => !r.error && r.player.project_id === 'p' && r.player.org_id === 'o2' && r.player.stage === '初赛'))
    for (const { player, extras } of rows) {
      assert.equal(player.category, '钢琴')
      assert.equal(player.level, '八级')
      assert.deepEqual(extras, [['参赛组别', '少年组']])
    }
    assert.deepEqual(rows[0].player.customFields, { workName: '晨光', instructor: '王老师' })
    assert.deepEqual(rows[2].player.customFields, { workName: '春雨', instructor: '刘老师' })
  })

  it('finds headers and source lines and separates conflicting and invalid rows', () => {
    const data = readSheet([
      ['名单'], [], ['参赛者姓名', '所属机构', '所属项目', '联系电话', '其他'],
      ['王明', '', '展演'], ['钱立'], ['钱立', '艺术团'], ['王明', '青禾'],
      ['李青', '未建机构'], ['李佳', '', '', '123'], ['合计 6 人']
    ], '报名.xlsx', '艺术团')
    assert.deepEqual(data.ignored, ['其他'])
    const rows = previewRegistration(data.rows, context, { project: 'p', org: 'o2' })
    assert.equal(rows.length, 6)
    assert.deepEqual(rows.map(r => r.checked), [false, true, false, true, false, false])
    assert.equal(rows[0].source, '报名.xlsx / 艺术团 · 第 4 行')
    assert.equal(rows[1].player.org_id, 'o1')
    assert.equal(rows[3].player.org_id, 'o2')
    assert.match(rows[4].error, /机构/)
    assert.match(rows[5].error, /电话/)
  })
  it('refuses ambiguous headers and ambiguous organizations', () => {
    assert.throws(() => readSheet([['姓名', '学员姓名']], '表.xlsx'), /同义列/)
    const source = readSheet([['姓名'], ['小王']], '青禾.xlsx', '艺术团')
    assert.equal(previewRegistration(source.rows, context)[0].checked, false)
    const data = readSheet([['姓名', '机构'], ['小王', '青禾']], '表.xls')
    const ambiguous = { ...context, organizations: [...context.organizations, { id: 'o3', name: '青禾' }] }
    assert.match(previewRegistration(data.rows, ambiguous)[0].error, /重名/)
  })
  it('parses quoted multiline CSV, includes sheet errors and does not select bad ID numbers', async () => {
    const csv = (name, text) => ({ name, arrayBuffer: async () => new TextEncoder().encode(text).buffer })
    const result = await readRegistrations([
      csv('bad.csv', '姓名\n"未闭合'), csv('艺术团.csv', '\uFEFF名字,备注,身份证号\n王明,"a,\nb",1234')
    ])
    assert.equal(result.warnings.length, 1)
    assert.equal(result.entries[0].values.note, 'a,\nb')
    assert.equal(previewRegistration(result.entries, context)[0].checked, false)
  })
})

describe('文件整理与催收', () => {
  it('keeps every ambiguous hit and only infers one compatible type', () => {
    const match = nameMatcher([{ name: '李安' }, { name: '李安安' }, { name: '李安安' }, { name: '杨林' }])
    assert.equal(match('李安安证件照.jpg').length, 3)
    assert.equal(match('杨_林-演出.mp4').length, 1)
    assert.equal(match('照片.png').length, 0)
    assert.equal(guessType('杨林.mp4', ['伴奏', '视频']), '视频')
    assert.equal(guessType('李安.jpg', ['照片', '证件照']), '')
    assert.equal(guessType('李安_报名表.pdf', ['报名表', '证件照']), '报名表')
  })
  it('keeps unverified, complete and out-of-scope players out of reminder text', () => {
    const p = { orgId: 'o1', projectId: 'p', stage: '初赛', scanState: 'scanned', missingTypes: ['报名表'] }
    const orgs = new Map([['o1', '一校'], ['o2', '二校']])
    const [first, second] = groupReminders([
      { ...p, name: '陈云', phone: '111' }, { ...p, name: '已齐', missingTypes: [] },
      { ...p, name: '失败', scanState: 'failed' }, { ...p, name: '未知', scanState: 'unconfigured' },
      { ...p, name: '重名', scanState: 'ambiguous' }, { ...p, name: '复赛', stage: '复赛' },
      { ...p, name: '他校', orgId: 'o2' }, { ...p, name: '外部', projectId: 'x' }
    ], orgs, 'p', '初赛')
    assert.deepEqual([first.ready, first.total, first.count, first.unknown.length, second.total], [1, 5, 1, 3, 1])
    const message = reminderText(first, '王老师', new Map([['p', '展演']]), '2027-01-01')
    assert.match(message, /陈云（展演 · 初赛） 缺 报名表/)
    assert.doesNotMatch(message, /他校|111|复赛|外部|失败|已齐|未知|重名/)
  })
})
