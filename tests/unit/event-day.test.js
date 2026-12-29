import {
  arrange, timetable, finishTime, rankings, parseScore, scoreText, pastedScores, leaders, matchesEntry, exportSheets
} from '../../src/utils/eventDay.js'

const plan = { projectName: '展演', startsAt: '2026-12-31T23:51', slotMinutes: 3, breakEvery: 2,
  breakMinutes: 5, groupMode: 'categoryLevel', venue: '小剧场', stage: '初赛' }
const players = ['a', 'a', 'a', 'b', 'c', 'c'].map((orgId, i) => ({
  playerId: 'p' + i, id: 'entry' + i, name: '选手' + i, orgId, orgName: '机构' + orgId,
  category: '音乐', level: '少年组', attendance: 'present', phone: '13800000000', idCard: 'private'
}))

describe('赛事现场', () => {
  it('spaces organizations and supports reproducible preview input without changing the original', () => {
    const spread = arrange(players, 'categoryLevel', 'spread')
    assert.equal(new Set(spread).size, 6)
    assert.ok(spread.every((p, i) => !i || p.orgId !== spread[i - 1].orgId))
    const drawn = arrange(players, 'all', 'draw', () => 0)
    assert.deepEqual(drawn.map(p => p.id), ['entry1', 'entry2', 'entry3', 'entry4', 'entry5', 'entry0'])
    assert.equal(players[0].id, 'entry0')
  })
  it('carries breaks across midnight, counts appended positions, omits trailing rest', () => {
    const rows = timetable(players, plan)
    assert.equal(rows[0].time, '2026-12-31 23:51')
    assert.equal(rows[2].time, '2027-01-01 00:02')
    assert.equal(rows[2].number, '003')
    assert.equal(timetable(players.slice(2), plan, 2)[0].time, rows[2].time)
    assert.equal(finishTime(plan, 2), '2026-12-31 23:57')
    assert.equal(finishTime(plan, 6), '2027-01-01 00:19')
  })
  it('rejects bad or rounded scores and preserves 0 as distinct from a cleared mark', () => {
    assert.equal(parseScore('０'), 0)
    assert.equal(parseScore('100.00'), 10000)
    assert.equal(parseScore('0.09'), 9)
    assert.equal(parseScore(' 99.6 '), 9960)
    assert.equal(parseScore(''), null)
    assert.equal(scoreText(0), '0.00')
    assert.equal(scoreText(null), '')
    for (const text of ['NaN', '1e2', '-0', '3.444', '100.01', '35.']) assert.equal(parseScore(text), undefined)
  })
  it('orders scores within groups and includes boundary ties without reselecting promoted entries', () => {
    const input = players.map((p, i) => ({ ...p, level: i > 3 ? '青年组' : '少年组',
      score: [9683, 9683, 8000, null, 0, 9525][i], advancedTo: i === 5 ? '决赛' : '' }))
    const ranked = rankings(timetable(input, plan))
    assert.deepEqual(ranked.map(r => r.rank), [1, 1, 3, null, 1, 2])
    assert.deepEqual(leaders(ranked, 1), ['entry0', 'entry1'])
    assert.deepEqual(leaders(ranked, 2), ['entry0', 'entry1', 'entry4'])
    assert.deepEqual(leaders(ranked, -1), [])
    assert.equal(rankings(timetable(input, { ...plan, groupMode: 'all' }))[2].id, 'entry5')
  })
  it('checks the entire pasted range against the current schedule and does not turn blanks into zero', () => {
    const rows = timetable(players.map((p, i) => i === 4 ? { ...p, attendance: 'absent' } : p), plan)
    const ok = pastedScores('出场号\t姓名\t成绩\r\n001\t选手0\t96.7\r\n002\t选手1\t0', rows)
    assert.deepEqual(ok.items.map(p => p.score), [9670, 0])
    assert.deepEqual(ok.errors, [])
    const bad = pastedScores('1\t90\n001\t91\n2\t错误姓名\t83\n3\t\n4\t100.01\n005\t91\n009\t62', rows)
    assert.equal(bad.errors.length, 6)
    assert.match(bad.errors[0], /重复/)
    assert.match(bad.errors[1], /姓名/)
  })
  it('matches exact numbers and does not export source contact data or scores on check-in sheets', () => {
    const rows = timetable(players.map(p => ({ ...p, score: 9999 })), plan)
    assert.equal(rows.filter(r => matchesEntry(r, '＃００１')).length, 1)
    assert.equal(rows.filter(r => matchesEntry(r, '机构a')).length, 3)
    assert.equal(rows.filter(r => matchesEntry(r, '选手')).length, 6)
    const publicSheets = exportSheets(plan, rows, false)
    assert.deepEqual(publicSheets.map(s => s.title), ['出场表', '签到表'])
    assert.doesNotMatch(JSON.stringify(publicSheets), /13800000000|private|99\.99|entry0/)
    const data = exportSheets(plan, rows, true)[0].data
    assert.equal(data[2][data[1].indexOf('分数')], 99.99)
    assert.deepEqual(data[1].slice(2, 4), ['艺术类别', '专业等级'])
    assert.deepEqual(data[2].slice(2, 4), [rows[0].category || '', rows[0].level || ''])
  })
})
