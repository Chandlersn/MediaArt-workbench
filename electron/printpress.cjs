// Desktop only. Use the installed PrintPress CLI, never a command supplied by a page.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const runFile = promisify(execFile)
const { columns, idOk, sameRows, reviewTemplates, summarizeJobs } = require('./printpress-review.cjs')

const sheetKinds = new Map([['program', '节目单'], ['supplies', '物料清单']])
const validColumn = label => typeof label === 'string' && label.length <= 64 &&
  /^[\p{L}\p{N}][\p{L}\p{N} _/（）()·%.\-、]*$/u.test(label) &&
  !Object.hasOwn(Object.prototype, label) && label !== 'prototype' && label.trim() === label

function validPayload(data) {
  if (!data || typeof data.sessionId !== 'string' || !data.sessionId.trim() || data.sessionId.length > 500 ||
      typeof data.title !== 'string' || data.title.length > 500 || !Array.isArray(data.rows) || !data.rows.length || data.rows.length > 10000) return false
  const sheet = sheetKinds.has(data.kind)
  if (sheet) {
    if (!Array.isArray(data.columns) || !data.columns.length || data.columns.length > 32 ||
        !Array.from(data.columns).every(validColumn) || new Set(data.columns).size !== data.columns.length) return false
  } else if (data.kind !== undefined || data.columns !== undefined) return false
  const width = sheet ? data.columns.length : columns.length
  let size = 0
  const keys = new Set()
  for (const row of data.rows) {
    if (!Array.isArray(row) || row.length !== width ||
        !Array.from(row).every(cell => typeof cell === 'string' && cell.length <= (sheet ? 30000 : 32767) && !cell.includes('\0'))) return false
    if (sheet) {
      if (!row.some(cell => cell.trim())) return false
    } else {
      if (!row[0].trim() || !row[1].trim() || keys.has(row[0]) || row[3].includes('退赛')) return false
      keys.add(row[0])
    }
    for (const cell of row) size += Buffer.byteLength(cell)
    if (size > 12 * 1024 * 1024) return false
  }
  return true
}

function cliRunner(tool, probe = false) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  delete env.NODE_OPTIONS
  delete env.NODE_PATH
  delete env.PRINTPRESS_DATA_DIR
  delete env.PRINTPRESS_DATA_DIR_CUSTOM
  return async args => {
    let result
    try {
      result = await runFile(tool.exe, [tool.cli, ...args], {
        cwd: path.dirname(tool.exe), windowsHide: true, shell: false, timeout: probe ? 8000 : 60000,
        maxBuffer: probe ? 65536 : 48 * 1024 * 1024, encoding: 'utf8', env
      })
    } catch (e) {
      if (e.code === 4) throw new Error('BUSY')
      throw new Error('CLI')
    }
    const response = JSON.parse(result.stdout)
    if (!response.ok) throw new Error('CLI')
    return response.data
  }
}

const asCsv = (rows, headers) => '\uFEFF' + [headers, ...rows].map(row =>
  row.map(v => '"' + v.replaceAll('"', '""') + '"').join(',')).join('\r\n') + '\r\n'

function fingerprint({ sessionId, rows, kind, columns: headers }) {
  // The ordered header is part of the identity, including when new fields are blank.
  const scope = kind ? [kind, sessionId, headers, rows] : [sessionId, columns, rows]
  const digest = createHash('sha256').update(JSON.stringify(scope)).digest('hex').slice(0, 24)
  return { digest, fileName: 'MediaArt-' + digest + '.csv' }
}

async function lookupDataset(run, fileName, rows, headers = columns) {
  const list = await run(['dataset', 'list'])
  if (!Array.isArray(list)) throw new Error('CLI')
  const matches = list.filter(d => d?.source?.fileName === fileName)
  if (!matches.length) return { state: 'absent' }
  if (matches.length !== 1 || !idOk(matches[0].id)) return { state: 'conflict' }
  return verifyDataset(run, matches[0], rows, headers)
}

async function verifyDataset(run, candidate, rows, headers) {
  if (!idOk(candidate?.id)) return { state: 'check' }
  const dataset = await run(['dataset', 'get', candidate.id])
  if (dataset?.id !== candidate.id) return { state: 'conflict' }
  // PrintPress retains punctuation in the display alias, but strips it from internal keys.
  // Require the exact ordered labels before comparing data or enabling any columns.
  const fields = dataset.columns
  if (!Array.isArray(fields) || fields.length !== headers.length ||
      headers.some((label, i) => (fields[i]?.alias || fields[i]?.key) !== label ||
        !validColumn(fields[i].key) || (headers === columns && fields[i].key !== label))) {
    return { state: 'conflict' }
  }
  const keys = fields.map(field => field.key)
  if (new Set(keys).size !== keys.length) return { state: 'conflict' }
  if (!sameRows(dataset, rows, keys)) return { state: 'conflict' }
  return { state: 'verified', dataset, keys }
}

async function readJobs(run, dataset) {
  try {
    return summarizeJobs(await run(['job', 'list']), dataset.id, dataset.rows.length)
  } catch (error) {
    return { state: error.message === 'BUSY' ? 'busy' : 'failed' }
  }
}

// Dataset history describes recorded operations, never physical output or delivery.
async function history(data, run) {
  if (!validPayload(data) || data.kind) return { state: 'invalid' }
  try {
    const found = await lookupDataset(run, fingerprint(data).fileName, data.rows)
    if (found.state !== 'verified') return found
    return await readJobs(run, found.dataset)
  } catch (e) {
    return { state: e.message === 'BUSY' ? 'busy' : 'failed' }
  }
}

async function transfer(data, run) {
  if (!validPayload(data)) return { state: 'invalid' }
  const { rows, columns: headers = columns, kind } = data
  const { fileName, digest } = fingerprint(data)
  const title = data.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 48) || '证书'
  const label = sheetKinds.get(kind)
  const name = (label || '展演') + ' · ' + title + ' · ' + rows.length + (label ? '行 · ' : '份 · ') + digest.slice(0, 6)
  let imported = false
  let attempted = false
  try {
    let found = await lookupDataset(run, fileName, rows, headers)
    if (found.state === 'absent') {
      const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mediaart-press-'))
      const file = path.join(tmp, fileName)
      try {
        await fs.promises.writeFile(file, asCsv(rows, headers), { flag: 'wx', mode: 0o600 })
        attempted = true
        const created = await run(['dataset', 'import', file, '--name', name, '--allow-write'])
        imported = true
        found = await verifyDataset(run, created, rows, headers)
      } finally {
        await fs.promises.rm(file, { force: true })
        await fs.promises.rmdir(tmp)
      }
    }
    if (found.state !== 'verified') return { state: found.state, name }
    let { dataset } = found
    if (imported) {
      // Enable populated fields only on a new list. Preserve all edits on a reused list.
      for (const [index, key] of found.keys.entries()) {
        if (rows.some(row => row[index].trim())) {
          await run(['dataset', 'set-column-print', dataset.id, key, 'on', '--allow-write'])
        }
      }
    }
    if (imported && !kind) {
      // Inspect the actual print switches after writes. Never infer them from the old response.
      const checked = await verifyDataset(run, dataset, rows, headers)
      if (checked.state !== 'verified') return { state: 'partial', name }
      dataset = checked.dataset
      if (dataset.columns.some((col, i) => !col.printOn && rows.some(row => row[i].trim())))
        return { state: 'partial', name }
    }
    const result = { state: imported ? 'imported' : 'reused', name: dataset.name || name }
    if (kind) return result
    // Reusing a list may mean reprinting an old batch. Include its history
    // before opening PrintPress, which may then hold an exclusive lock.
    if (!imported) result.history = await readJobs(run, dataset)
    result.templateCheck = await reviewTemplates(run, dataset)
    result.template = result.templateCheck.name || ''
    return result
  } catch (e) {
    // A failure after import is never a reason to append a second copy.
    if (imported) return { state: 'partial', name }
    if (e.message === 'BUSY') return { state: 'busy' }
    return attempted ? { state: 'check', name } : { state: 'failed' }
  }
}

let pending = false
async function testConnection(tool, run = cliRunner(tool, true)) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mediaart-press-test-'))
  try {
    const info = await run(['env', '--data-dir', dir])
    if (typeof info?.dataDir !== 'string' || path.relative(dir, info.dataDir)) return false
    return Array.isArray(await run(['dataset', 'list', '--data-dir', dir]))
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 2 })
  }
}

async function manage({ discovery, dialog, parent }, action) {
  if (pending) return { error: 'busy' }
  pending = true
  try {
    let result = {}
    if (action === 'choose') {
      const pick = await dialog.showOpenDialog(parent, {
        title: '选择已安装的批印坊.exe', properties: ['openFile'],
        filters: [{ name: '批印坊', extensions: ['exe'] }]
      })
      if (pick.canceled || parent.isDestroyed()) return { cancelled: true }
      result = await discovery.change('manual', pick.filePaths[0])
    } else if (action === 'test') {
      const tool = await discovery.resolve({ fresh: true })
      if (tool.available) {
        const { response } = await dialog.showMessageBox(parent, {
          type: 'question', buttons: ['测试连接', '取消'], defaultId: 1, cancelId: 1, noLink: true,
          message: '确认此程序来自可信的批印坊安装？',
          detail: tool.exe + '\n\n将运行本机命令行，在临时目录读取测试环境和空名单。不会发送证书或调用打印机。'
        })
        if (response !== 0 || parent.isDestroyed()) return { cancelled: true }
        result.tested = await testConnection(tool).catch(() => false)
      }
    } else if (action === 'rescan') {
      return { status: await discovery.status({ rescan: true }) }
    } else if (action === 'auto' || action === 'disabled') {
      result = await discovery.change(action)
    } else return { error: 'invalid' }
    return { ...result, status: await discovery.status() }
  } finally {
    pending = false
  }
}

async function handoff({ discovery, shell, dialog, parent }, data, readOnly = false) {
  if (pending) return { state: 'pending' }
  if (!validPayload(data) || (readOnly && data.kind)) return { state: 'invalid' }
  pending = true
  try {
    const tool = await discovery.resolve({ fresh: true })
    if (!tool.available || parent.isDestroyed()) return { state: 'unavailable' }
    const { response } = await dialog.showMessageBox(parent, data.kind ? {
      type: 'question', buttons: ['交接并打开批印坊', '取消'], defaultId: 0, cancelId: 1, noLink: true,
      message: '将' + sheetKinds.get(data.kind) + '的 ' + data.rows.length + ' 行交给本机批印坊？',
      detail: '仅移交当前表格中的数据。相同表格会复用，排版和打印在批印坊完成。\n\n' + data.columns.join('、') + '\n\n' + tool.exe
    } : readOnly ? {
      type: 'question', buttons: ['只读核对', '取消'], defaultId: 0, cancelId: 1, noLink: true,
      message: '核对批印坊中这 ' + data.rows.length + ' 份证书的任务记录？',
      detail: '仅查询匹配名单的操作历史。不会导入、打印或登记交付。\n\n' + tool.exe
    } : {
      type: 'question', buttons: ['交接并打开批印坊', '取消'], defaultId: 0, cancelId: 1, noLink: true,
      message: '将 ' + data.rows.length + ' 份证书交给本机批印坊？',
      detail: '按以下独立字段交接。请按列名核对模板，预览后再打印。\n\n' + columns.join('、') + '\n\n相同名单会复用。已有名单和模板保持原样。\n\n' + tool.exe
    })
    if (response !== 0 || parent.isDestroyed()) return { state: 'cancelled' }
    if (readOnly) return await history(data, cliRunner(tool))
    const result = await transfer(data, cliRunner(tool))
    if (['imported', 'reused', 'partial'].includes(result.state)) {
      result.opened = await shell.openPath(tool.exe).then(message => !message, () => false)
    }
    return result
  } finally {
    pending = false
  }
}

module.exports = { manage, testConnection, handoff, transfer, history, cliRunner, columns, validPayload }
