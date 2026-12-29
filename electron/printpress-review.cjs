// Interpret PrintPress CLI results locally. Only aggregate counts and safe display
// fields cross IPC. A recorded submission never confirms output or delivery.
const columns = ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构', '艺术类别', '专业等级', '项目名称']
const idOk = value => typeof value === 'string' && /^[a-zA-Z0-9][\w.-]{0,159}$/.test(value)

function sameRows(dataset, rows, headers = columns) {
  return Array.isArray(dataset?.rows) && dataset.rows.length === rows.length &&
    rows.every((row, i) => headers.every((key, j) => String(dataset.rows[i]?.[key] ?? '') === row[j]))
}

const templateLimit = 3
async function reviewTemplates(run, dataset) {
  // Favor the current binding, then templates using the most populated columns.
  // Column aliases are display labels. The CLI makes the final decision.
  try {
    const templates = await run(['template', 'list'])
    if (!Array.isArray(templates)) return { state: 'unavailable' }
    const enabled = new Set(dataset.columns?.filter(c => c.printOn === true).flatMap(c => [c.key, c.alias]))
    const bound = item => item.datasetId === dataset.id
    const candidates = templates.filter(item =>
      idOk(item?.id) && typeof item.name === 'string' && item.name.trim() &&
      Number.isSafeInteger(item.fieldCount) && item.fieldCount > 0 && !item.photoCount &&
      Array.isArray(item.bundleFields) && item.bundleFields.length &&
      (bound(item) || item.bundleFields.every(label => columns.includes(label) || enabled.has(label)))
    )
    const active = item => item.bundleFields.every(label => enabled.has(label))
    candidates.sort((a, b) => Number(active(b)) - Number(active(a)) ||
      Number(bound(b)) - Number(bound(a)) || b.fieldCount - a.fieldCount)

    const missing = new Set()
    let unavailable = false
    for (const item of candidates.slice(0, templateLimit)) {
      let match
      try { match = await run(['template', 'match', item.id, dataset.id]) } catch (error) {
        if (error.message === 'BUSY') return { state: 'busy' }
        unavailable = true
        continue
      }
      if (!match || typeof match.ok !== 'boolean' ||
          (match.datasetId != null && match.datasetId !== dataset.id) ||
          (match.templateId != null && match.templateId !== item.id)) {
        unavailable = true
        continue
      }
      if (match.ok && !match.missing?.length && (match.fieldCount ?? item.fieldCount) > 0) {
        return { state: 'matched', name: item.name.trim().slice(0, 100), bound: bound(item) }
      }
      for (const field of match.missing || []) {
        if (columns.includes(field.key)) missing.add(field.key)
      }
    }
    if (unavailable) return { state: 'unavailable' }
    if (missing.size) return { state: 'columns', missing: [...missing] }
    return { state: candidates.length > templateLimit ? 'limited' : 'noMatch' }
  } catch (error) {
    return { state: error.message === 'BUSY' ? 'busy' : 'unavailable' }
  }
}

function jobSummary(job, size) {
  if (!idOk(job.id) || !['print', 'pdf', 'images'].includes(job.mode) ||
      !['ok', 'failed', 'canceled'].includes(job.status) || typeof job.createdAt !== 'string' ||
      !Number.isFinite(Date.parse(job.createdAt)) || !Number.isSafeInteger(job.recordCount) ||
      job.recordCount < 0 || job.recordCount > size || job.totalRows !== size ||
      typeof job.partial !== 'boolean' || (job.trial != null && typeof job.trial !== 'boolean') ||
      (job.trial && job.mode !== 'print') || (job.status === 'ok' && !job.recordCount)) return null
  // Older versions may omit selection metadata. Never infer a row's status from
  // a job count, and reject contradictory ranges instead of counting a full run.
  for (const key of ['selection', 'selectionIds']) {
    const selection = job[key]
    if (selection == null) continue
    if (!Array.isArray(selection) || selection.length !== job.recordCount ||
        new Set(selection).size !== selection.length) return null
    if (key === 'selection' && selection.some(i => !Number.isInteger(i) || i < 0 || i >= size)) return null
    if (key === 'selectionIds' && selection.some(id => typeof id !== 'string' || !id)) return null
  }
  const { mode, status, recordCount } = job
  return { mode, status, recordCount, createdAt: new Date(job.createdAt).toISOString(),
    trial: job.trial === true, partial: job.partial || recordCount !== size }
}

function category(job) {
  if (job.status !== 'ok') return job.status
  if (job.mode !== 'print') return 'exports'
  if (job.trial) return 'trials'
  return job.partial ? 'partialPrints' : 'fullPrints'
}

function summarizeJobs(list, datasetId, size) {
  if (!Array.isArray(list)) return { state: 'failed' }
  const jobs = new Map()
  const signatures = new Map()
  let unknown = 0
  for (const job of list) {
    if (job?.datasetId !== datasetId) continue
    const summary = jobSummary(job, size)
    if (idOk(job.id)) {
      const signature = JSON.stringify([summary, job.templateId, job.selection, job.selectionIds, job.scopeDigest])
      if (signatures.has(job.id)) {
        if (signatures.get(job.id) !== signature) return { state: 'conflict' }
        continue
      }
      signatures.set(job.id, signature)
    }
    if (summary) jobs.set(job.id, summary)
    else unknown++
  }
  const counts = { fullPrints: 0, partialPrints: 0, trials: 0, exports: 0, failed: 0, canceled: 0 }
  const recent = []
  for (const job of jobs.values()) {
    counts[category(job)]++
    // Bound the displayed history, including when the first full print is older.
    const position = recent.findIndex(other => other.createdAt < job.createdAt)
    if (position >= 0) recent.splice(position, 0, job)
    else recent.push(job)
    if (recent.length > 5) recent.pop()
  }
  return { state: 'history', recent, counts, total: jobs.size, unknown }
}

module.exports = { columns, idOk, sameRows, reviewTemplates, summarizeJobs }
