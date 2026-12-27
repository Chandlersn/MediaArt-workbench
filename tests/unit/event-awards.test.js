import { awardCounts, awardLedger, defaultTiers, displayPolicy, matchesAward, submitPolicy } from '../../src/utils/eventAwards.js'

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
    assert.equal(ledger[1][4], 0)
    assert.doesNotMatch(JSON.stringify(ledger), /private|not-for-export/)
  })
})
