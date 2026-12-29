import assert from 'node:assert/strict'
import { rankCosts } from '../../src/utils/costSearch.js'

describe('成本资料模糊查询', () => {
  const people = [
    { id: 'a', label: '张明', detail: '主持人 · 甲组', keywords: '晨星', priority: 20 },
    { id: 'b', label: '张明', detail: '灯光师 · 乙组', keywords: '老张', priority: 90 },
    { id: 'c', label: '张小明', detail: '甲组', priority: 100 },
    { id: 'd', label: '王明', detail: '乙组', keywords: '张明的助理', priority: 100 }
  ]
  const ids = (query, limit) => rankCosts(people, query, limit).map(row => row.id)

  it('keeps distinct people with the same name, using priority after match quality', () => {
    assert.deepEqual(ids('张明'), ['b', 'a', 'd', 'c'])
    assert.deepEqual(ids('明', 2), ['c', 'd'])
    assert.deepEqual(ids('张明 甲组'), ['a', 'c'])
    assert.deepEqual(ids('甲组   主持'), ['a'])
    assert.deepEqual(ids('晨星'), ['a'])
    assert.deepEqual(ids('乙组 晨星'), [])
    assert.equal(rankCosts(people, '灯光')[0], people[1])
  })
  it('matches pinyin initials, aliases, case, full-width forms and non-contiguous Han text', () => {
    assert.deepEqual(ids('ＺｘＭ'), ['c'])
    assert.deepEqual(ids('zM 灯光'), ['b'])
    assert.deepEqual(ids('zcr'), ['a'])
    const names = ['场地租赁费', '灯光设备', '摄影师', 'Teacher Ａ01', '张华']
    const rows = names.map((label, id) => ({ id, label }))
    assert.equal(rankCosts(rows, '场租费')[0], rows[0])
    assert.equal(rankCosts(rows, 'CdZlF')[0], rows[0])
    assert.equal(rankCosts(rows, 'dgsb')[0], rows[1])
    assert.equal(rankCosts(rows, 'syS')[0], rows[2])
    assert.equal(rankCosts(rows, 'teacher a０1')[0], rows[3])
    assert.equal(rankCosts(rows, 'zh')[0], rows[4])
  })
  it('invalidates changed entries, handles punctuation literally, and bounds suggestions', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ id: i, label: '费用' + i }))
    assert.equal(rankCosts(rows, ' ').length, 8)
    assert.equal(rankCosts(rows, '费用', Infinity).length, 20)
    assert.equal(rankCosts(rows, '费用', 0).length, 0)
    assert.deepEqual(rankCosts(rows, '.*'), [])
    rows[0].label = '服装费'
    rows[0].keywords = '租赁'
    assert.equal(rankCosts(rows, '租赁 fzf')[0], rows[0])
    rows[0].keywords = '置办'
    assert.deepEqual(rankCosts(rows, '租赁'), [])
    assert.equal(rankCosts(rows, '置办')[0], rows[0])
  })
})
