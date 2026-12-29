import {
  awardCounts, awardFields, awardLedger, awardOverrides, defaultTiers, displayPolicy,
  matchesAward, removeAwardTier, submitPolicy, switchAwardMode
} from '../../src/utils/eventAwards.js'

describe('赛事评奖', () => {
  it('keeps exact hundredths across editing and previews', () => {
    const policy = { mode: 'score', round: '省级展演', tiers: [
      { name: '优秀', limit: 9999 }, { name: '参与', limit: 0 }
    ] }
    const shown = displayPolicy(policy)
    assert.deepEqual(shown.tiers.map(t => t.limit), ['99.99', '0.00'])
    assert.deepEqual(submitPolicy(shown), policy)
    assert.deepEqual(submitPolicy({ mode: 'rank', tiers: defaultTiers('rank') }).tiers.map(t => t.limit), [1, 3, 6])
  })
  it('does not accept ambiguous thresholds or duplicate award names', () => {
    const tiers = defaultTiers('score')
    assert.throws(() => submitPolicy({ mode: 'score', tiers: [...tiers].reverse() }), /从高到低/)
    assert.throws(() => submitPolicy({ mode: 'rank', tiers: [{ name: '金', limit: '2.5' }] }), /名次/)
    assert.throws(() => submitPolicy({ mode: 'rank', tiers: [{ name: '金', limit: '1e3' }] }), /名次/)
    assert.throws(() => submitPolicy({ mode: 'rank', tiers: [{ name: '金', limit: '1000001' }] }), /名次/)
    assert.throws(() => submitPolicy({ mode: 'score', tiers: [tiers[0], tiers[0]] }), /不重复/)
    assert.throws(() => submitPolicy({ mode: 'score', tiers: [{ name: '银', limit: '0.009' }] }), /小数/)
  })
  it('distinguishes outstanding checks, skipped records, missing titles and issued certificates', () => {
    const rows = [{ state: 'ready', score: 0, name: '林同学', phone: 'private', playerId: 'not-for-export' },
      { state: 'skip' }, { state: 'existing' }, { state: 'ambiguous' }, { state: 'changed' },
      { state: 'issued', review: true, certNumber: 'ZS-0015' }, { state: 'pending' }, { state: 'unscored' }]
    assert.deepEqual(awardCounts(rows), { ready: 1, issued: 1, existing: 1, missing: 1, skip: 1, check: 3, incomplete: 2 })
    assert.equal(rows.filter(r => matchesAward(r, 'check', 'zs-0015')).length, 1)
    assert.equal(rows.filter(r => matchesAward(r, 'missing', '林')).length, 1)
    const ledger = awardLedger(rows)
    assert.equal(ledger[1][ledger[0].indexOf('分数')], 0)
    assert.doesNotMatch(JSON.stringify(ledger), /private|not-for-export/)
  })
  it('keeps certificate fields separate from the ranking group and uses each issued round', () => {
    const first = { number: '007', group: '钢琴 · 五级', rankCategory: '钢琴', rankLevel: '五级',
      score: 9610, rank: 1, suggested: '金奖',
      state: 'ready', name: '周林', groupName: '少年组', award: '银奖', certNumber: 'YS-001',
      workName: '晨光', instructor: '李老师', orgName: '青禾艺术', category: '键盘', level: '六级',
      projectName: '冬季艺术展演', certRound: '过期的阶段', phone: 'secret' }
    const old = { ...first, sessionId: 'previous', state: 'issued', certRound: '初赛', groupName: '',
      playerName: '周霖', certOrgName: '' }
    const [headers, draft, original] = awardLedger([first, old], { round: '省级展演' })
    assert.deepEqual(headers.slice(8), ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称',
      '指导老师', '选送机构', '艺术类别', '专业等级', '项目名称'])
    assert.deepEqual(draft, ['007', '钢琴', '五级', 96.1, 1, '金奖', '待生成', '', 'YS-001',
      '周林', '少年组', '银奖', '省级展演', '晨光', '李老师', '青禾艺术', '键盘', '六级', '冬季艺术展演'])
    assert.equal(original[headers.indexOf('姓名')], '周霖')
    assert.equal(original[headers.indexOf('选送机构')], '')
    assert.ok(matchesAward(old, '', '周霖'))
    assert.equal(original[headers.indexOf('赛段')], '初赛')
    assert.equal(original[headers.indexOf('组别')], '')
    assert.deepEqual(awardFields.map(f => f.label), ['组别', '艺术类别', '专业等级', '作品名称', '指导老师'])
    for (const text of ['六级', '少年组', '晨光', '李老师', '键盘', '银奖']) assert.ok(matchesAward(first, '', text))
  })
  it('sends only typed fields, preserves explicit clears, and distinguishes automatic awards from holds', () => {
    const policy = submitPolicy({ mode: 'rank', tiers: defaultTiers('rank') })
    const edits = new Map([
      ['one', { award: '0', groupName: ' 新组 ', workName: '', category: '', level: '', instructor: ' 陈老师 ', group: '私有数据' }],
      ['two', { award: 'skip', level: '一级' }], ['three', { award: 'auto' }], ['four', { groupName: '' }]
    ])
    const first = awardOverrides(edits, policy)
    assert.deepEqual(first, {
      one: { award: '金奖', workName: '', instructor: '陈老师', category: '', level: '', groupName: '新组' },
      two: { award: '', level: '一级' }, three: { award: null }, four: { groupName: '' }
    })
    edits.get('one').groupName = ''
    assert.equal(first.one.groupName, '新组')
    assert.equal(awardOverrides(edits, policy).one.groupName, '')
    assert.throws(() => awardOverrides(new Map([['one', { award: '9' }]]), policy), /已移除/)
  })
  it('keeps custom awards across mode changes and holds affected entries when deleting a tier', () => {
    const form = { mode: 'rank', tiers: defaultTiers('rank') }
    form.tiers[0].name = '优胜奖'
    form.tiers[1].limit = '4'
    const limits = {}
    const edits = new Map([
      ['a', { award: '0' }], ['b', { award: '1' }], ['c', { award: '2' }],
      ['d', { award: 'auto' }], ['e', { award: 'skip' }], ['f', { level: '五级' }]
    ])
    switchAwardMode(form, 'score', limits)
    form.tiers[0].limit = '99.25'
    assert.equal(awardOverrides(edits, submitPolicy(form)).a.award, '优胜奖')
    switchAwardMode(form, 'rank', limits)
    assert.deepEqual(form.tiers.map(t => t.limit), ['1', '4', '6'])
    assert.equal(removeAwardTier(form, 1, limits, edits), 1)
    switchAwardMode(form, 'score', limits)
    assert.deepEqual(form.tiers.map(t => t.limit), ['99.25', '70'])
    assert.deepEqual(awardOverrides(edits, submitPolicy(form)), {
      a: { award: '优胜奖' }, b: { award: '' }, c: { award: '铜奖' }, d: { award: null },
      e: { award: '' }, f: { level: '五级' }
    })
  })
})
