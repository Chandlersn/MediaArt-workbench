import { get, post } from './http.js'
import { archiveRecord } from './libraryArchive.js'
import { getUserInfo } from '../utils/auth-constants.js'
import { makeRecordId, normalizeLibraries } from '../utils/businessLibraries.js'
import { fillReview, reviewFacts } from '../utils/libraryWriting.js'
import { finishedProject } from '../utils/homeGuide.js'
import {
  entrySchema,
  entryIssue,
  priorTitles,
  titleKey,
  libraryDirectory,
  validEntryTool
} from '../utils/entryTools.js'

const fail = (code, message) => ({ success: false, code, message })
const recheck = () =>
  fail('RECHECK_REQUIRED', '请在同一连接重新读取同一资料库及项目的字段，再准备资料。')
const denied = () => fail('ACCESS_DENIED', '请检查业务资料库、项目或归档权限。')
const currentTime = () => Date.now()
const knowledge = () => get('/api/data/load?sections=knowledge')
const permits = (rights, area, action) =>
  Array.isArray(rights?.[area]) && rights[area].includes(action)
const fingerprint = ({ revision, project, facts }) =>
  JSON.stringify([
    revision,
    project,
    facts?.overview,
    facts?.activity,
    facts?.outcome,
    facts?.metrics
  ])

// Never borrow a writable store snapshot: an unrelated form may have unsaved changes.
async function readScope(args) {
  const { permissions } = await get('/api/permissions/me')
  if (!permits(permissions, 'knowledge', 'view') || !permits(permissions, 'knowledge', 'edit'))
    return denied()
  const canArchive = permits(permissions, 'resources', 'edit')
  if (args.archive && !canArchive) return denied()
  if (args.projectId && !permits(permissions, 'projects', 'view')) return denied()
  const [{ data }, scope] = await Promise.all([
    knowledge(),
    args.projectId
      ? get('/api/data/project-report?' + new URLSearchParams({ projectId: args.projectId }))
      : null
  ])
  const revision = data?._revisions?.knowledge
  if (!revision || !data.knowledge) return denied()
  const snapshot = normalizeLibraries(data.knowledge)
  if (!args.libraryId) return { snapshot }
  const library = snapshot.libraries.find(lib => lib.id === args.libraryId)
  if (!library) return fail('SCOPE_CHANGED', '资料库不可用，请重新选择。')
  const project = scope?.projects?.find(p => p.id === args.projectId)
  if (args.projectId && (!project || scope.projectId !== project.id))
    return fail('SCOPE_CHANGED', '项目不可用，请重新选择。')
  if (library.id === 'lib_reviews' && !finishedProject(project?.status)) {
    return fail('PROJECT_REQUIRED', '项目复盘需指定已结项的 projectId。')
  }
  const facts =
    finishedProject(project?.status) && scope?.report ? reviewFacts(project, scope.report) : null
  return { snapshot, revision, library, project, facts, canArchive }
}

function receipt(job) {
  return {
    success: true,
    ticket: job.ticket,
    status: job.status,
    count: job.count,
    saved: job.saved,
    archived: job.archived,
    archiveRequested: job.archiveRequested
  }
}
export function entryStatus(grant, ticket) {
  const job = grant.receipts?.get(ticket)
  return job
    ? receipt(job)
    : fail('NOT_FOUND', '没有本连接的该项回执。请先在工作台核对，不要重复提交。')
}

export async function prepareTool(name, args, grant, valid, show) {
  if (!validEntryTool(name, args)) return fail('INVALID_ARGUMENTS', '请按资料工具定义填写参数。')
  if (name === 'mediaart_entry_status') return entryStatus(grant, args.ticket)
  const preparing = name === 'mediaart_prepare_entries'
  const proof = grant.structure
  if (name === 'mediaart_library_schema' || preparing) grant.structure = null
  if (
    preparing &&
    (!proof ||
      proof.libraryId !== args.libraryId ||
      proof.projectId !== args.projectId ||
      proof.expires <= currentTime())
  )
    return recheck()
  const context = await readScope(args)
  if (!valid() || context.success === false) return valid() ? context : denied()
  if (name === 'mediaart_list_libraries') return libraryDirectory(context.snapshot.libraries, args)
  const stamp = fingerprint(context)
  if (name === 'mediaart_library_schema') {
    const result = entrySchema(context)
    grant.structure = {
      libraryId: args.libraryId,
      projectId: args.projectId,
      stamp,
      expires: currentTime() + 300000
    }
    return result
  }
  if (!preparing || stamp !== proof.stamp || proof.expires <= currentTime()) return recheck()
  const { library, project, facts, snapshot, canArchive } = context
  const keys = new Set(library.fields.map(f => f.key))
  if (args.entries.some(item => Object.keys(item.fields).some(k => !keys.has(k)))) {
    return fail('INVALID_ARGUMENTS', '提案有未知字段，请核对字段 key。')
  }
  const titles = priorTitles(snapshot[library.id], project)
  const seen = new Set(titles)
  const rows = args.entries.map(item => {
    const fields = { ...item.fields }
    const added = facts ? fillReview(library, fields, facts) : {}
    Object.assign(fields, added)
    const key = titleKey(item.title)
    const selected = !seen.has(key)
    seen.add(key)
    return {
      selected,
      title: item.title.trim(),
      fields,
      description: item.description || '',
      tagText: (item.tags || []).join('，'),
      added: Object.keys(added)
    }
  })
  const job = {
    ticket: crypto.randomUUID(),
    status: 'pending',
    saved: false,
    count: rows.length,
    archived: 0,
    archiveRequested: !!args.archive,
    expires: Math.min(grant.expires, currentTime() + 600000)
  }
  if (!show({ job, rows, project, library, titles, canArchive, stamp, valid })) {
    return fail('BUSY', '工作台有待核对的内容，请处理后重新读取字段。')
  }
  grant.receipts ??= new Map()
  if (grant.receipts.size >= 20) grant.receipts.delete(grant.receipts.keys().next().value)
  grant.receipts.set(job.ticket, job)
  return receipt(job)
}

export function proposalItem(row) {
  const tags = [
    ...new Set(
      row.tagText
        .split(/[，,、]/)
        .map(t => t.trim())
        .filter(Boolean)
    )
  ]
  return { title: row.title.trim(), fields: { ...row.fields }, description: row.description, tags }
}

export function checkProposal(rows, library, titles) {
  const seen = new Set(titles)
  return rows.map(row => {
    const key = titleKey(row.title)
    const duplicate = seen.has(key)
    if (row.selected) seen.add(key)
    return { duplicate, issue: entryIssue(proposalItem(row), library) }
  })
}

// A click in the local dialog is the only call site. Use one versioned write for the
// entire selection, then file immutable copies separately so IO errors can be retried.
export async function saveProposal(proposal, items, archive) {
  const { job, valid, library, project, stamp } = proposal
  if (
    job.status !== 'pending' ||
    !valid() ||
    currentTime() >= job.expires ||
    !items.length ||
    items.length > 20 ||
    items.some(item => entryIssue(item, library))
  )
    throw new Error('请重新核对资料。')
  job.status = 'saving'
  job.count = items.length
  job.archiveRequested = archive
  const context = await readScope({ libraryId: library.id, projectId: project?.id, archive })
  if (
    !valid() ||
    currentTime() >= job.expires ||
    context.success === false ||
    fingerprint(context) !== stamp
  ) {
    job.status = 'expired'
    throw new Error('资料库、项目数据或访问权限已变化，未写入。请重新读取并核对。')
  }
  const now = new Date().toISOString()
  const user = getUserInfo()
  const records = items.map(item => ({
    ...item,
    id: makeRecordId(),
    type: library.id,
    author: user?.realName || user?.real_name || user?.username || '',
    links: project ? [{ type: 'project', id: project.id, name: project.name }] : [],
    createdAt: now,
    updatedAt: now
  }))
  const { snapshot, revision } = context
  snapshot[library.id].push(...records)
  const result = await post('/api/data/save', {
    _snapshot: true,
    _revisions: { knowledge: revision },
    knowledge: snapshot
  })
  if (!result?.success) throw new Error('收录未完成。')
  job.saved = true
  window.dispatchEvent(
    new CustomEvent('workbench:entries-saved', { detail: { libraryId: library.id } })
  )
  if (valid())
    await post('/api/audit-logs', {
      action: 'create_library_records',
      actionType: 'create',
      target: '业务资料库',
      description: '确认外部助手提案 · ' + library.name + ' · ' + records.length + ' 条',
      userName: user?.username || '系统'
    }).catch(() => {})
  return archive ? archiveCopies(proposal, records) : finish(job)
}

function finish(job, failed = []) {
  job.status = failed.length ? 'partial' : 'saved'
  return failed
}

export async function archiveCopies({ job, valid }, records) {
  const failed = []
  job.status = 'saving'
  for (const item of records) {
    if (!valid()) {
      failed.push(item)
      continue
    }
    try {
      await archiveRecord(item)
      job.archived++
    } catch {
      failed.push(item)
    }
  }
  return finish(job, failed)
}
