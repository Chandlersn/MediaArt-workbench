// Desktop only. Use the installed PrintPress CLI, never a command supplied by a page.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const runFile = promisify(execFile)
const columns = ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构']

function locate(app, shell) {
  if (process.platform !== 'win32') return null
  const candidates = []
  try {
    const shortcut = shell.readShortcutLink(path.join(app.getPath('desktop'), '批印坊.lnk'))
    candidates.push(shortcut.target)
  } catch { /* A desktop shortcut is optional. */ }
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'printpress', '批印坊.exe'))
  }
  for (const file of candidates) {
    try {
      if (!/^[a-z]:[\\/]/i.test(file)) continue
      const exe = fs.realpathSync(file)
      if (!/^[a-z]:[\\/]/i.test(exe) || path.basename(exe) !== '批印坊.exe') continue
      const archive = path.join(path.dirname(exe), 'resources', 'app.asar')
      const pkg = JSON.parse(fs.readFileSync(path.join(archive, 'package.json'), 'utf8'))
      const cli = path.join(archive, 'bin', 'pp.cjs')
      if (pkg.name === 'printpress' && fs.statSync(cli).isFile()) return { exe, cli, version: pkg.version }
    } catch { /* An older installation can still use the spreadsheet. */ }
  }
  return null
}

function validPayload(data) {
  if (!data || typeof data.sessionId !== 'string' || !data.sessionId.trim() || data.sessionId.length > 500 ||
      typeof data.title !== 'string' || data.title.length > 500 || !Array.isArray(data.rows) || !data.rows.length || data.rows.length > 10000) return false
  let size = 0
  const keys = new Set()
  for (const row of data.rows) {
    if (!Array.isArray(row) || row.length !== columns.length ||
        !Array.from(row).every(cell => typeof cell === 'string' && cell.length <= 32767 && !cell.includes('\0'))) return false
    if (!row[0].trim() || !row[1].trim() || keys.has(row[0]) || row[3].includes('退赛')) return false
    keys.add(row[0])
    for (const cell of row) size += Buffer.byteLength(cell)
    if (size > 12 * 1024 * 1024) return false
  }
  return true
}

function cliRunner(tool) {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  delete env.NODE_OPTIONS
  delete env.NODE_PATH
  delete env.PRINTPRESS_DATA_DIR
  delete env.PRINTPRESS_DATA_DIR_CUSTOM
  return async args => {
    let result
    try {
      result = await runFile(tool.exe, [tool.cli, ...args], {
        cwd: path.dirname(tool.exe), windowsHide: true, shell: false, timeout: 60000,
        maxBuffer: 48 * 1024 * 1024, encoding: 'utf8', env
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

const idOk = value => typeof value === 'string' && /^[a-zA-Z0-9][\w.-]{0,159}$/.test(value)
const asCsv = rows => '\uFEFF' + [columns, ...rows].map(row =>
  row.map(v => '"' + v.replaceAll('"', '""') + '"').join(',')).join('\r\n') + '\r\n'

function sameRows(dataset, rows) {
  return dataset?.rows?.length === rows.length &&
    rows.every((row, i) => columns.every((key, j) => String(dataset.rows[i]?.[key] ?? '') === row[j]))
}

async function suggestTemplate(run, datasetId) {
  // Suggest an existing compatible template without changing its dataset binding.
  const templates = await run(['template', 'list'])
  const candidates = templates.filter(t => idOk(t.id) && t.fieldCount && !t.photoCount &&
    t.bundleFields?.every(label => columns.includes(label)))
    .sort((a, b) => b.fieldCount - a.fieldCount)
  for (const item of candidates.slice(0, 3)) {
    const match = await run(['template', 'match', item.id, datasetId])
    if (match.ok) return String(item.name || '').slice(0, 100)
  }
  return ''
}

function fingerprint({ sessionId, rows }) {
  const digest = createHash('sha256').update(JSON.stringify([sessionId, columns, rows])).digest('hex').slice(0, 24)
  return { digest, fileName: 'MediaArt-' + digest + '.csv' }
}

function jobSummary(job, size) {
  if (!idOk(job.id) || !['print', 'pdf', 'images'].includes(job.mode) ||
      !['ok', 'failed', 'canceled'].includes(job.status) || typeof job.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(job.createdAt)) || !Number.isSafeInteger(job.recordCount) ||
      job.recordCount < 0 || job.recordCount > size || job.totalRows !== size ||
      typeof job.partial !== 'boolean' || (job.trial != null && typeof job.trial !== 'boolean')) return null
  const { mode, status, recordCount } = job
  return { mode, status, recordCount, createdAt: new Date(job.createdAt).toISOString(),
    trial: job.trial === true, partial: job.partial || recordCount !== size }
}

// Dataset history describes recorded operations, never physical output or delivery.
async function history(data, run) {
  if (!validPayload(data)) return { state: 'invalid' }
  try {
    const { fileName } = fingerprint(data)
    const list = (await run(['dataset', 'list'])).filter(d => d.source?.fileName === fileName)
    if (!list.length) return { state: 'absent' }
    if (list.length !== 1 || !idOk(list[0].id)) return { state: 'conflict' }
    const id = list[0].id
    const dataset = await run(['dataset', 'get', id])
    if (dataset?.id !== id || !sameRows(dataset, data.rows)) return { state: 'conflict' }
    const jobs = new Map()
    let unknown = 0
    for (const job of await run(['job', 'list'])) {
      if (job.datasetId !== id) continue
      const summary = jobSummary(job, data.rows.length)
      if (!summary) { unknown++; continue }
      if (jobs.has(job.id) && JSON.stringify(jobs.get(job.id)) !== JSON.stringify(summary)) {
        return { state: 'conflict' }
      }
      jobs.set(job.id, summary)
    }
    const recent = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5)
    return { state: 'history', recent, total: jobs.size, unknown }
  } catch (e) {
    return { state: e.message === 'BUSY' ? 'busy' : 'failed' }
  }
}

async function transfer(data, run) {
  if (!validPayload(data)) return { state: 'invalid' }
  const { rows } = data
  const { fileName, digest } = fingerprint(data)
  const title = data.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 48) || '证书'
  const name = '展演 · ' + title + ' · ' + rows.length + '份 · ' + digest.slice(0, 6)
  let imported = false
  let attempted = false
  try {
    const list = await run(['dataset', 'list'])
    const existing = list.filter(d => d.source?.fileName === fileName)
    if (existing.length > 1) return { state: 'conflict', name }
    let dataset = existing[0]
    if (!dataset) {
      const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mediaart-press-'))
      const file = path.join(tmp, fileName)
      try {
        await fs.promises.writeFile(file, asCsv(rows), { flag: 'wx', mode: 0o600 })
        attempted = true
        dataset = await run(['dataset', 'import', file, '--name', name, '--allow-write'])
        imported = true
      } finally {
        await fs.promises.rm(file, { force: true })
        await fs.promises.rmdir(tmp)
      }
    }
    if (!idOk(dataset?.id)) return { state: 'check', name }
    const verified = await run(['dataset', 'get', dataset.id])
    if (!sameRows(verified, rows)) return { state: 'conflict', name: dataset.name }
    if (imported) {
      // Enable populated fields only on a new list. Preserve all edits on a reused list.
      for (const [index, key] of columns.entries()) {
        if (rows.some(row => row[index].trim())) {
          await run(['dataset', 'set-column-print', dataset.id, key, 'on', '--allow-write'])
        }
      }
    }
    const template = await suggestTemplate(run, dataset.id).catch(() => '')
    return { state: imported ? 'imported' : 'reused', name: dataset.name, template }
  } catch (e) {
    // A failure after import is never a reason to append a second copy.
    if (imported) return { state: 'partial', name }
    if (e.message === 'BUSY') return { state: 'busy' }
    return attempted ? { state: 'check', name } : { state: 'failed' }
  }
}

let pending = false
async function handoff({ app, shell, dialog, parent }, data, readOnly = false) {
  if (pending) return { state: 'pending' }
  const tool = locate(app, shell)
  if (!tool) return { state: 'unavailable' }
  if (!validPayload(data)) return { state: 'invalid' }
  pending = true
  try {
    const { response } = await dialog.showMessageBox(parent, readOnly ? {
      type: 'question', buttons: ['只读核对', '取消'], defaultId: 0, cancelId: 1, noLink: true,
      message: '核对批印坊中这 ' + data.rows.length + ' 份证书的任务记录？',
      detail: '仅查询匹配名单的操作历史。不会导入、打印或登记交付。\n\n' + tool.exe
    } : {
      type: 'question', buttons: ['交接并打开批印坊', '取消'], defaultId: 0, cancelId: 1, noLink: true,
      message: '将 ' + data.rows.length + ' 份证书交给本机批印坊？',
      detail: '将核对并导入名单，启用有内容的打印列。相同名单会复用，已有模板保持原样。请在批印坊中预览后再打印。\n\n' + tool.exe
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

module.exports = { locate, handoff, transfer, history, cliRunner, columns, validPayload }
