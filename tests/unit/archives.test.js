import assert from 'node:assert/strict'
import {
  sortedEntries,
  bytes,
  playerIndex,
  ownerLabel,
  nextCategory,
  stripNumber,
  parentPath
} from '../../src/utils/archives.js'

describe('归档目录', () => {
  it('只在一级显示时去掉分类序号，保留真实路径和连续编号', () => {
    assert.equal(nextCategory(['09_现场', '03_机构', '手工整理'], '音视频'), '10_音视频')
    assert.equal(stripNumber('10_2026_春季'), '2026_春季')
    assert.equal(parentPath('10_2026_春季/现场/原稿.pdf'), '10_2026_春季/现场')
    assert.equal(bytes(0), '0 B')
    assert.equal(bytes(1536), '1.5 KB')
    assert.equal(bytes(undefined), '—')
  })
  it('按子目录汇总大小排序，文件夹排在文件前且不修改原有数组', () => {
    const raw = ['A', 'B', '1', '10', '2'].map((name, i) => ({
      name,
      path: name,
      type: i < 2 ? 'folder' : 'file',
      size: i < 2 ? undefined : i
    }))
    const sizes = new Map([
      ['A', { size: 50 }],
      ['B', { size: 500 }]
    ])
    const show = sort => sortedEntries(raw, sort, sizes).map(row => row.name)
    assert.deepEqual(show('size'), ['B', 'A', '2', '10', '1'])
    assert.deepEqual(show('name'), ['A', 'B', '1', '2', '10'])
    assert.deepEqual(
      raw.map(x => x.name),
      ['A', 'B', '1', '10', '2']
    )
  })
  it('同名选手以编号末位区分，无关联时不展示编码全路径', () => {
    assert.equal(
      ownerLabel({ playerName: '示例', playerId: 'entry-12345678' }, ''),
      '示例 · 12345678'
    )
    assert.equal(ownerLabel({}, playerIndex + '/id-123456789012/照片'), '选手档案 · 56789012')
  })
})
