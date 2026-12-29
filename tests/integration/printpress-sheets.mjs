// Optional local adapter check. Pass an installed, trusted PrintPress executable.
// No default desktop profile, renderer, print job, template change or real record.
import { strict as assert } from 'node:assert'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { programColumns } from '../../src/utils/programSheet.js'
import { supplyColumns } from '../../src/utils/supplySheet.js'
import { handoffSheet, readSheet } from '../../src/utils/activitySheets.js'
import bridge from '../../electron/printpress.cjs'

const exe = await realpath(process.argv[2])
assert.equal(path.basename(exe), '批印坊.exe')
const root = await mkdtemp(path.join(os.tmpdir(), 'workbench-sheet-check-'))
try {
  const db = path.join(root, 'profile')
  Object.assign(process.env, {
    APPDATA: root,
    LOCALAPPDATA: root,
    USERPROFILE: root,
    HOME: root,
    TMP: root,
    TEMP: root
  })
  const cli = bridge.cliRunner({
    exe,
    cli: path.join(path.dirname(exe), 'resources', 'app.asar', 'bin', 'pp.cjs')
  })
  const run = args => cli([...args, '--data-dir', db])
  assert.equal(path.relative((await run(['env'])).dataDir, db), '')
  assert.deepEqual(await run(['dataset', 'list']), [])
  const examples = [
    {
      kind: 'supplies',
      title: '物料测试',
      projectId: 'demo',
      columns: supplyColumns,
      rows: [
        [1, '转接线', '001', '条', 3, '测试，含"引号"\n多行'],
        [2, '聚光灯', 'LED', '台', 2, '']
      ]
    },
    {
      kind: 'program',
      title: '节目单测试',
      projectId: 'demo',
      columns: programColumns,
      rows: [
        [
          '002',
          '春晓',
          '虚拟示例',
          '钢琴',
          '八级',
          '甲',
          '2026-12-29 09:00',
          3,
          '示例团队',
          '示例老师',
          '立麦',
          '示例展演',
          '初赛',
          '大剧场'
        ]
      ]
    }
  ]
  for (const [sample, option] of [
    [examples[0], 0],
    [examples[0], 1],
    [examples[0], 2],
    [examples[1], 0],
    [examples[1], 1],
    [examples[1], 2],
    [examples[1], 3]
  ]) {
    const packet = handoffSheet(readSheet(sample, option))
    const first = await bridge.transfer(packet, run)
    console.log(sample.kind, option, first.state)
    const list = await run(['dataset', 'list'])
    const current = list.find(row => row.name === first.name)
    const saved = current && (await run(['dataset', 'get', current.id]))
    if (first.state !== 'imported') console.log(saved?.columns, saved?.rows?.[0])
    assert.equal(first.state, 'imported')
    assert.equal(saved.rows.length, packet.rows.length)
    for (const [index, col] of saved.columns.entries()) {
      if (packet.rows.some(row => row[index].trim())) assert.ok(col.printOn)
    }
    assert.equal((await bridge.transfer(packet, run)).state, 'reused')
  }
  const certificates = {
    sessionId: 'sample',
    title: '证书测试',
    rows: [
      [
        '00001',
        '模拟选手',
        '演示组',
        '示例奖',
        '第一场',
        '演示作品',
        '示例指导老师',
        '演示机构',
        '钢琴',
        '八级',
        '青少年展演'
      ],
      ['00002', '模拟选手', '', '银奖', '第二场', '风 · 雨，晴', '', '另一机构', '独舞', '', '青少年展演']
    ]
  }
  const created = await bridge.transfer(certificates, run)
  assert.equal(created.state, 'imported')
  const stored = (await run(['dataset', 'list'])).find(item => item.name === created.name)
  const dataset = await run(['dataset', 'get', stored.id])
  assert.deepEqual(
    dataset.columns.map(col => col.key),
    bridge.columns
  )
  assert.deepEqual(
    dataset.rows.map(row => bridge.columns.map(key => row[key] ?? '')),
    certificates.rows
  )
  assert.ok(dataset.columns.every(col => col.printOn))
  assert.equal((await bridge.transfer(certificates, run)).state, 'reused')
  assert.equal((await run(['dataset', 'list'])).length, 8)
  assert.deepEqual(await run(['job', 'list']), [])
  console.log('Verified 8 isolated datasets. No print jobs.')
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
