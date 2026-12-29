/* global describe, it */
import assert from 'node:assert/strict'
import { savedTimetable } from '../../src/utils/eventDay.js'
import { programColumns, programRows, programTable } from '../../src/utils/programSheet.js'

const scope = { projectId: 'festival', stage: '复核' }
const run = {
  ...scope,
  projectName: '冬季展演',
  groupMode: 'categoryLevel',
  venue: '音乐厅',
  startsAt: '2026-12-28T23:55',
  slotMinutes: 3,
  breakEvery: 2,
  breakMinutes: 5
}
const player = (id, fields = {}) => ({
  ...scope,
  id,
  name: '同名',
  orgId: 'org',
  category: '钢琴',
  level: '青年组',
  ...fields
})
const entry = (playerId, position, fields = {}) => ({
  playerId,
  position,
  name: '同名',
  orgId: 'org',
  orgName: '星光',
  category: '钢琴',
  level: '青年组',
  attendance: 'pending',
  ...fields
})
const schedule = (entries, players) => programRows(savedTimetable(entries, run), players, run)

describe('现场节目单', () => {
  it('沿用现场出场号、分组和休息间隔，保留缺号与跨日时间，不重新排号', () => {
    const entries = [
      entry('a', 2),
      entry('b', 4, { attendance: 'absent' }),
      entry('c', 5, { attendance: 'present', category: '声乐' })
    ]
    const players = [player('c', { category: '声乐' }), player('a'), player('b')]
    const saved = savedTimetable(entries, run)
    assert.deepEqual(
      saved.map(r => [r.number, r.time, r.group, r.groupKey]),
      [
        ['002', '2026-12-28 23:58', '钢琴 · 青年组', '["钢琴","青年组"]'],
        ['004', '2026-12-29 00:09', '钢琴 · 青年组', '["钢琴","青年组"]'],
        ['005', '2026-12-29 00:17', '声乐 · 青年组', '["声乐","青年组"]']
      ]
    )
    const result = programRows(saved, players, run)
    assert.equal(result.absent, 1)
    assert.equal(result.unavailable, 0)
    assert.deepEqual(
      result.rows.map(r => [r.number, r.time, r.groupKey]),
      [
        ['002', '2026-12-28 23:58', '["钢琴","青年组"]'],
        ['005', '2026-12-29 00:17', '["声乐","青年组"]']
      ]
    )
  })

  it('按项目和选手编号匹配同名选手，跳过资料变更、跨项目与找不到的记录', () => {
    const entries = [
      entry('a', 1),
      entry('changed', 2, { changed: true }),
      entry('missing', 3),
      entry('other', 4, { advancedTo: '决选' }),
      entry('b', 5, { attendance: 'present' })
    ]
    const players = [
      player('b', { customFields: { workName: '秋日' } }),
      player('a', { customFields: { workName: '春水' } }),
      player('changed', { customFields: { workName: '已变更' } }),
      player('other', { projectId: 'other', customFields: { workName: '跨项目' } }),
      player('unscheduled', { customFields: { workName: '未编排' } })
    ]
    const result = schedule(entries, players)
    assert.equal(result.absent, 0)
    assert.equal(result.unavailable, 3)
    assert.deepEqual(
      result.rows.map(r => [r.number, r.title]),
      [
        ['001', '春水'],
        ['005', '秋日']
      ]
    )
    assert.deepEqual(schedule([], players), { rows: [], absent: 0, unavailable: 0 })
  })

  it('不把未知签到状态、未晋级但赛段变化的选手当作待签到，缺席单独统计', () => {
    const entries = [
      entry('a', 1, { attendance: 'unknown' }),
      entry('b', 2),
      entry('c', 3, { attendance: 'absent', changed: true })
    ]
    const players = [player('a'), player('b', { stage: '决选' })]
    assert.deepEqual(schedule(entries, players), { rows: [], absent: 1, unavailable: 2 })
  })

  it('晋级后沿用原场姓名、机构和分组，只取归属原赛段的作品和老师', () => {
    const entries = [
      entry('a', 1, { advancedTo: '决选', attendance: 'present' }),
      entry('b', 2, { advancedTo: '决选', attendance: 'present' })
    ]
    const players = [scope, { ...scope, stage: '决选' }].map((registrationScope, i) =>
      player(i ? 'b' : 'a', {
        name: '现用名',
        orgId: 'new',
        category: '声乐',
        level: '其他组',
        stage: '决选',
        customFields: {
          registrationScope,
          workName: i ? '决选作品' : '春水',
          instructor: i ? '决选老师' : '张老师'
        },
        extraFields: [
          { name: '舞台提示', value: '决选话筒' },
          { name: '曲目', value: '新节目' }
        ]
      })
    )
    const result = schedule(entries, players)
    assert.equal(result.unavailable, 0)
    assert.deepEqual(
      result.rows.map(r => [r.name, r.org, r.group, r.title, r.instructor, r.cue]),
      [
        ['同名', '星光', '钢琴 · 青年组', '春水', '张老师', ''],
        ['同名', '星光', '钢琴 · 青年组', '', '', '']
      ]
    )
  })

  it('仅同一赛段且报名归属不冲突时读取节目名与舞台提示，作品名优先', () => {
    const aliases = ['节目名称', '节目名', '曲目', '表演曲目']
    const players = aliases.map((name, i) =>
      player(String(i), {
        extraFields: [
          { name, value: ' 春水 ' },
          { name: i % 2 ? '舞台备注' : '舞台提示', value: ' 立麦 ' }
        ]
      })
    )
    players.push(
      {
        ...players[0],
        id: 'registered',
        customFields: { registrationScope: scope, workName: '正式节目' }
      },
      {
        ...players[1],
        id: 'wrongStage',
        customFields: { registrationScope: { ...scope, stage: '初选' }, workName: '旧节目' }
      },
      {
        ...players[2],
        id: 'wrongProject',
        customFields: {
          registrationScope: { ...scope, projectId: 'other' },
          instructor: '其他项目老师'
        }
      }
    )
    const result = schedule(
      players.map((p, i) => entry(p.id, i + 1)),
      players
    )
    assert.deepEqual(
      result.rows.map(r => [r.title, r.cue, r.instructor]),
      [
        ...aliases.map(() => ['春水', '立麦', '']),
        ['正式节目', '立麦', ''],
        ['', '', ''],
        ['', '', '']
      ]
    )
  })

  it('完整导出沿用场次每位时长，排除个人信息，编辑节目不修改选手和现场记录', () => {
    const entries = [entry('a', 4, { attendance: 'present', score: 9876 })]
    const players = [
      player('a', {
        phone: '13300000000',
        customFields: { registrationScope: scope, workName: '春水', instructor: '张老师' },
        extraFields: [
          { name: '舞台备注', value: '立麦' },
          { name: '节目时长', value: '8:30' },
          { name: '住址', value: '私人住址' }
        ]
      })
    ]
    const original = JSON.stringify({ entries, players, run })
    const { rows } = schedule(entries, players)
    assert.doesNotMatch(JSON.stringify(rows), /私人住址|13300000000|9876|8:30/)
    assert.deepEqual(programColumns, [
      '出场号',
      '节目名称',
      '表演者',
      '艺术类别',
      '专业等级',
      '组别',
      '预计开始',
      '每位时长（分钟）',
      '选送机构',
      '指导老师',
      '舞台提示',
      '项目名称',
      '赛段',
      '场地'
    ])
    assert.deepEqual(programTable(rows, run), [
      [
        '004',
        '春水',
        '同名',
        '钢琴',
        '青年组',
        '',
        '2026-12-29 00:09',
        3,
        '星光',
        '张老师',
        '立麦',
        '冬季展演',
        '复核',
        '音乐厅'
      ]
    ])
    assert.deepEqual(programTable([], run), [])
    rows[0].title = '新曲目'
    assert.equal(JSON.stringify({ entries, players, run }), original)
  })
})
