import assert from 'node:assert/strict'
import {
  fillReview,
  reviewFacts,
  reviewSource,
  writingOptions
} from '../../src/utils/libraryWriting.js'
import { normalizeLibraries, validateLibrary } from '../../src/utils/businessLibraries.js'

const lib = normalizeLibraries({}).libraries.find(item => item.id === 'lib_reviews')
const project = {
  name: '冬季活动',
  status: '已结束',
  startDate: '2026-12-10',
  endDate: '2026-12-12'
}
describe('资料库多行内容', () => {
  it('只带入看板汇总，区分人数与人次，保留手填和未知列', () => {
    const result = reviewFacts(project, {
      generatedAt: '2026-12-29T17:10:00',
      finance: { net: 1234567 },
      participation: {
        registered: 10,
        scheduled: 14,
        present: 12,
        absent: 1,
        pending: 1,
        advanced: 2,
        scored: 7,
        organizations: [{ name: '机构隐私' }],
        stages: [{ name: '初赛', present: 9, scheduled: 10, venue: '地址隐私' }]
      },
      certificates: {
        active: 5,
        received: 2,
        ready: 3,
        withdrawn: 1,
        batches: [{ name: '批次隐私' }]
      }
    })
    assert.doesNotMatch(JSON.stringify(result), /隐私|1234567/)
    const changes = fillReview(lib, { background: '自己写的目标', extra: '保留' }, result)
    assert.deepEqual(Object.keys(changes), ['process', 'result'])
    assert.match(changes.process, /报名 10 人。/)
    assert.match(changes.process, /到场 12 人次/)
    assert.match(changes.result, /已签收 2 份/)
    assert.match(changes.result, /待交付 3 份/)
    assert.equal(result.time, '2026-12-29 17:10')
    assert.deepEqual(fillReview(lib, { ...changes, background: '目标' }, result), {})
  })
  it('没有现场权限时不补零，没有记录的段落留空', () => {
    const facts = reviewFacts(project, { certificates: { active: 0, received: 0 } })
    assert.equal(facts.activity, '')
    assert.equal(facts.outcome, '')
    assert.equal(facts.metrics.length, 2)
    assert.deepEqual(Object.keys(fillReview(lib, {}, facts)), ['background'])
  })
  it('只识别原库原始字段或明确指定的内容来源，支持关闭预置提纲', () => {
    const background = lib.fields[0]
    assert.equal(reviewSource(lib.id, { ...background, label: '换用途' }), 'manual')
    assert.equal(reviewSource('lib_my', background), 'manual')
    assert.equal(reviewSource(lib.id, { ...background, reviewSource: 'manual' }), 'manual')
    const custom = { ...background, reviewSource: 'outcome', hint: '填进度', outline: '第一部分' }
    assert.equal(reviewSource('lib_my', custom), 'outcome')
    assert.equal(validateLibrary({ ...lib, fields: [custom] }), '')
    assert.match(
      validateLibrary({ ...lib, fields: [{ ...custom, reviewSource: 'finance' }] }),
      /来源/
    )
    assert.match(
      validateLibrary({ ...lib, fields: [{ ...custom, outline: '长'.repeat(4001) }] }),
      /过长/
    )
    assert.equal(writingOptions(lib.id, { ...lib.fields[3], outline: '' }).outline, '')
  })
})
