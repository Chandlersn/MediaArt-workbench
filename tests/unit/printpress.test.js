import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import bridge from '../../electron/printpress.cjs'

const { transfer, validPayload } = bridge
const fields = ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构', '艺术类别', '专业等级', '项目名称']
const batch = {
  sessionId: 'winter', title: '冬季展演',
  rows: [
    ['0001', '江晓', '', '金奖', '初赛', '晨光,"雾"', '', '青禾', '钢琴', '八级', '冬季展演'],
    ['0002', '方可', ' ', '银奖', '初赛', '海岸\n剪影', '许老师', '青禾', '舞蹈', '', '冬季展演']
  ]
}

// Record every request, including commands whose errors the bridge can recover from.
function mockPress({ failAt, message = 'CLI', templates = [] } = {}) {
  const calls = []
  const datasets = []
  const imports = []
  const run = async args => {
    calls.push(args)
    const action = args.slice(0, 2).join(' ')
    if (action === 'dataset import') {
      imports.push({ file: args[2], csv: readFileSync(args[2], 'utf8') })
    }
    if (action === failAt) throw new Error(message)
    switch (action) {
      case 'dataset list': return datasets
      case 'dataset import': {
        const item = {
          id: `ds_${datasets.length}`, name: args[4], source: { fileName: basename(args[2]) },
          columns: fields.map(key => ({ key, alias: key, printOn: false })),
          rows: batch.rows.map(row => Object.fromEntries(fields.map((label, i) => [label, row[i]])))
        }
        datasets.push(item)
        return item
      }
      case 'dataset get': return datasets.find(d => d.id === args[2])
      case 'dataset set-column-print':
        datasets.find(d => d.id === args[2]).columns.find(c => c.key === args[3]).printOn = true
        return {}
      case 'job list': return []
      case 'template list': return templates
      case 'template match': return { ok: args[2] === 'tpl_good' }
      default: throw new Error(`Unexpected command ${action}`)
    }
  }
  return { run, calls, datasets, imports }
}

describe('批印坊本地交接', () => {
  it('保留编号、双引号和换行，核对后仅启用有内容的列，离开时清理临时目录', async () => {
    const { run, imports, calls } = mockPress()
    const result = await transfer(batch, run)
    assert.equal(result.state, 'imported')
    assert.match(result.name, /冬季展演 · 2份/)
    const [{ file, csv }] = imports
    assert.equal(csv, '\uFEFF"证书编号","姓名","组别","奖项","赛段","作品名称","指导老师","选送机构","艺术类别","专业等级","项目名称"\r\n' +
      '"0001","江晓","","金奖","初赛","晨光,""雾""","","青禾","钢琴","八级","冬季展演"\r\n' +
      '"0002","方可"," ","银奖","初赛","海岸\n剪影","许老师","青禾","舞蹈","","冬季展演"\r\n')
    assert.equal(existsSync(dirname(file)), false)
    assert.deepEqual(calls, [
      ['dataset', 'list'], ['dataset', 'import', file, '--name', result.name, '--allow-write'],
      ['dataset', 'get', 'ds_0'],
      ...fields.filter(f => f !== '组别').map(f => ['dataset', 'set-column-print', 'ds_0', f, 'on', '--allow-write']),
      ['dataset', 'get', 'ds_0'], ['template', 'list']
    ])
  })

  it('同批复用保留已改名称和列设置，模板仅只读匹配兼容字段', async () => {
    const { run, datasets, calls } = mockPress({ templates: [
      { id: 'tpl_photo', fieldCount: 8, photoCount: 1, bundleFields: fields },
      { id: 'tpl_unknown', fieldCount: 9, bundleFields: [...fields, '电话'] },
      { id: 'tpl_good', name: '横版', fieldCount: 2, bundleFields: ['姓名', '奖项'] },
      { id: 'tpl_other', name: '套打', fieldCount: 8, bundleFields: fields }
    ] })
    await transfer(batch, run)
    datasets[0].name = '已校对'
    calls.length = 0
    const reused = await transfer(batch, run)
    assert.equal(reused.state, 'reused')
    assert.equal(reused.name, '已校对')
    assert.equal(reused.template, '横版')
    assert.equal(reused.history.total, 0)
    assert.deepEqual(calls, [
      ['dataset', 'list'], ['dataset', 'get', 'ds_0'], ['job', 'list'], ['template', 'list'],
      ['template', 'match', 'tpl_good', 'ds_0']
    ])
    assert.equal((await transfer({ ...batch, sessionId: 'spring' }, run)).state, 'imported')
    assert.equal(datasets.length, 2)
  })

  it('列错位、列别名变化或缺列时拒绝复用，即使该列全空也不放行', async () => {
    const { run, datasets, imports } = mockPress()
    await transfer(batch, run)
    const saved = datasets[0].columns
    for (const columns of [
      saved.filter(col => col.key !== '组别'),
      saved.map(col => col.key === '艺术类别' ? { ...col, alias: '专业等级' } : col),
      saved.toReversed(), undefined
    ]) {
      datasets[0].columns = columns
      assert.equal((await transfer(batch, run)).state, 'conflict')
    }
    assert.equal(imports.length, 1)
  })

  it('新数据集的打印列没有实际开启时，不误报成功', async () => {
    const { run } = mockPress()
    const partial = await transfer(batch, args => args[1] === 'set-column-print' ? {} : run(args))
    assert.equal(partial.state, 'partial')
  })

  it('本地数据已更改或存在多个同源名单时停止，不覆盖也不追加', async () => {
    const { run, datasets, calls } = mockPress()
    await transfer(batch, run)
    datasets[0].rows[1].作品名称 = '已修订'
    calls.length = 0
    assert.equal((await transfer(batch, run)).state, 'conflict')
    assert.deepEqual(calls, [['dataset', 'list'], ['dataset', 'get', 'ds_0']])
    datasets.push({ ...datasets[0], id: 'ds_copy' })
    calls.length = 0
    assert.equal((await transfer(batch, run)).state, 'conflict')
    assert.deepEqual(calls, [['dataset', 'list']])
  })

  it('导入成功后启用列中断，再交接时不重复导入或改写列设置', async () => {
    const { run, calls, imports } = mockPress({ failAt: 'dataset set-column-print', message: 'BUSY' })
    assert.equal((await transfer(batch, run)).state, 'partial')
    calls.length = 0
    assert.equal((await transfer(batch, run)).state, 'reused')
    assert.equal(imports.length, 1)
    assert.deepEqual(calls, [['dataset', 'list'], ['dataset', 'get', 'ds_0'], ['job', 'list'], ['template', 'list']])
  })

  it('资料库占用、读取异常和写入状态不明分开处理，导入异常也清理文件', async () => {
    for (const [failAt, message, state] of [
      ['dataset list', 'BUSY', 'busy'], ['dataset list', 'CLI', 'failed'],
      ['dataset import', 'BUSY', 'busy'], ['dataset import', 'CLI', 'check'],
      ['dataset get', 'CLI', 'partial'], ['dataset set-column-print', 'BUSY', 'partial'],
      ['template list', 'CLI', 'imported']
    ]) {
      const { run, calls, imports } = mockPress({ failAt, message })
      assert.equal((await transfer(batch, run)).state, state, failAt)
      assert.equal(calls.at(-1).slice(0, 2).join(' '), failAt)
      assert.equal(imports.length, failAt === 'dataset list' ? 0 : 1)
      if (imports.length) assert.equal(existsSync(dirname(imports[0].file)), false)
    }
  })

  it('无效、重号、退赛及超限名单在任何命令执行前拒绝', async () => {
    const { run, calls } = mockPress()
    const [row] = batch.rows
    const long = '文'.repeat(32767)
    const large = Array.from({ length: 130 }, (_, i) => [String(i), '人', '', '', '', long, '', '', '', '', ''])
    const invalidRows = [
      [], [null], [row, row], [row.slice(1)], [[...row, '电话']], [Array(fields.length)], [row.slice(0, 8)],
      [row.with(0, ' ')], [row.with(1, '')], [row.with(3, '已退赛')], [row.with(5, 42)],
      [row.with(5, '含\0字符')], [row.with(5, `${long}数`)], Array(10001).fill(row), large
    ]
    assert.equal(validPayload(batch), true)
    for (const data of [null, { ...batch, title: 1 }, { ...batch, sessionId: ' ' },
      ...invalidRows.map(rows => ({ ...batch, rows }))]) {
      assert.equal(validPayload(data), false)
      assert.deepEqual(await transfer(data, run), { state: 'invalid' })
    }
    assert.deepEqual(calls, [])
  })
})

describe('批印坊历史核对', () => {
  it('按匹配的名单和任务编号去重，分清试打、部分和未知记录，只读且不回传明细', async () => {
    const { run, calls, datasets } = mockPress()
    assert.equal((await bridge.history(batch, run)).state, 'absent')
    await transfer(batch, run)
    calls.length = 0
    const job = { datasetId: datasets[0].id, id: 'job_a', mode: 'print', status: 'ok', trial: true,
      createdAt: '2026-12-28T12:00:00Z', recordCount: 1, totalRows: 2, partial: true, detail: '私密姓名' }
    const read = args => args[0] === 'job'
      ? [job, job, { ...job, datasetId: 'other' }, { ...job, id: 'unknown', status: 'unverified' },
        { ...job, id: 'job_b', status: 'failed', mode: 'pdf', trial: false, createdAt: '2026-12-29T01:00:00Z' }]
      : run(args)
    const result = await bridge.history(batch, read)
    assert.equal(result.total, 2)
    assert.equal(result.unknown, 1)
    assert.equal(result.recent[0].status, 'failed')
    assert.ok(result.recent[1].trial && result.recent[1].partial)
    assert.ok(!JSON.stringify(result).includes('私密姓名'))
    assert.deepEqual(calls, [['dataset', 'list'], ['dataset', 'get', job.datasetId]])
    assert.equal((await bridge.history({ ...batch, sessionId: '另一场' }, read)).state, 'absent')
    datasets[0].rows[0].姓名 = '已更新'
    assert.equal((await bridge.history(batch, read)).state, 'conflict')
    datasets.push(datasets[0])
    assert.equal((await bridge.history(batch, read)).state, 'conflict')
  })

  it('占用和格式错误都不能推断历史为空', async () => {
    assert.equal((await bridge.history({}, null)).state, 'invalid')
    assert.equal((await bridge.history(batch, mockPress({ failAt: 'dataset list', message: 'BUSY' }).run)).state, 'busy')
    assert.equal((await bridge.history(batch, async () => null)).state, 'failed')
  })
})

describe('批印坊跨任务复核', () => {
  const makeJob = (n, changes = {}) => ({
    id: 'job_' + n, datasetId: 'ds_0', mode: 'print', status: 'ok', trial: false,
    createdAt: new Date(2026, 0, n).toISOString(), recordCount: 2, totalRows: 2, partial: false,
    ...changes
  })

  it('复用时自动汇总全部任务，较早的整批提交不被五条新记录盖住，取消与失败单列', async () => {
    const { run, imports, datasets } = mockPress()
    await transfer(batch, run)
    datasets[0].name = '已改名'
    const full = makeJob(1, { detail: '私密路径', templateName: '私密模板' })
    const jobs = [full, full, makeJob(2), makeJob(3, { partial: true, recordCount: 1, selection: [1] }),
      makeJob(4, { trial: true }), makeJob(5, { status: 'canceled', recordCount: 0 }),
      makeJob(6, { status: 'failed' }), makeJob(7, { mode: 'images' }), makeJob(8, { mode: 'pdf' }),
      makeJob(9, { datasetId: 'other' }), makeJob(10, { totalRows: 3 }), makeJob(10, { totalRows: 3 })]
    const result = await transfer(batch, args => args[0] === 'job' ? jobs : run(args))
    assert.equal(imports.length, 1)
    assert.equal(result.name, '已改名')
    assert.deepEqual(result.history.counts, { fullPrints: 2, partialPrints: 1, trials: 1, exports: 2, failed: 1, canceled: 1 })
    assert.equal(result.history.unknown, 1)
    assert.equal(result.history.total, 8)
    assert.equal(result.history.recent.length, 5)
    assert.equal(result.history.recent[0].mode, 'pdf')
    assert.ok(!JSON.stringify(result).includes('私密'))
  })

  it('同号任务对应不同范围时停止，无法识别的范围不计入整批', async () => {
    const { run } = mockPress()
    await transfer(batch, run)
    const read = jobs => bridge.history(batch, args => args[0] === 'job' ? jobs : run(args))
    const part = makeJob(1, { partial: true, recordCount: 1, selection: [0] })
    assert.equal((await read([part, { ...part, selection: [1] }])).state, 'conflict')
    assert.equal((await read([part, { ...part, templateId: 'new' }])).state, 'conflict')
    assert.equal((await read([part, { ...part, status: 'failed' }])).state, 'conflict')
    const result = await read([makeJob(1, { selection: [0, 0] }), makeJob(2, { selection: [0, 2] }),
      makeJob(3, { trial: true, mode: 'pdf' }), makeJob(4, { selectionIds: ['same', 'same'] }),
      makeJob(5, { recordCount: 1 }), makeJob(6, { recordCount: 0 })])
    assert.equal(result.unknown, 5)
    assert.equal(result.counts.fullPrints, 0)
    assert.equal(result.counts.partialPrints, 1)
  })

  it('模板优先使用本名单可用列，拒绝串批回执，仅报告已知缺列', async () => {
    const { run, datasets } = mockPress({ templates: [
      { id: 'tpl_other', name: '其他', fieldCount: 3, bundleFields: ['姓名', '奖项', '组别'] },
      { id: 'tpl_bound', name: '本批', datasetId: 'ds_0', fieldCount: 2, bundleFields: ['姓名', '奖项'] }
    ] })
    await transfer(batch, run)
    for (const col of datasets[0].columns) col.printOn = ['姓名', '奖项'].includes(col.key)
    const checked = []
    const match = callback => transfer(batch, args => {
      if (args[1] !== 'match') return run(args)
      checked.push(args[2])
      return callback(args[2])
    })
    const result = await match(templateId => ({ ok: true, templateId, datasetId: 'ds_0' }))
    assert.deepEqual(result.templateCheck, { state: 'matched', name: '本批', bound: true })
    assert.deepEqual(checked, ['tpl_bound'])
    const wrong = await match(() => ({ ok: true, datasetId: 'other' }))
    assert.equal(wrong.templateCheck.state, 'unavailable')
    assert.equal(wrong.template, '')
    const missing = await match(() => ({ ok: false, missing: [{ key: '组别' }, { key: '私密列' }] }))
    assert.deepEqual(missing.templateCheck, { state: 'columns', missing: ['组别'] })
  })

  it('名单编号不符时拒绝复用，查询历史中断不会触发再次导入', async () => {
    const { run, imports } = mockPress()
    await transfer(batch, run)
    const wrong = async args => args[1] === 'get' ? { ...await run(args), id: 'other' } : run(args)
    assert.equal((await transfer(batch, wrong)).state, 'conflict')
    const result = await transfer(batch, args => {
      if (args[0] === 'job') throw new Error('BUSY')
      return run(args)
    })
    assert.equal(result.state, 'reused')
    assert.equal(result.history.state, 'busy')
    assert.equal(imports.length, 1)
  })
})
