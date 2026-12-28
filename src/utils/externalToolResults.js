// Rebuild every externally visible response from allowed scalars only.
import { projectTasks } from './projectDesk.js'

export function record(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === null || proto === Object.prototype
}

export function validText(value, max = 500) {
  return typeof value === 'string' && value.length <= max * 2 && value.trim() !== '' &&
    !/[\p{Cc}\p{Cs}]/u.test(value) && Array.from(value).length <= max
}

export const isOffset = n => Number.isInteger(n) && n >= 0 && n <= 2147483647

const attendance = ['registered', 'unscheduled', 'scheduled', 'pending', 'present', 'absent',
  'scored', 'unscored', 'advanced', 'changed']
const delivery = ['active', 'withdrawn', 'missingWork', 'missingOrg', 'unpacked', 'ready', 'sent', 'received']
const checks = ['total', 'withdrawn', 'eligible', 'missingName', 'missingWork', 'missingInstructor', 'missingOrg']

export function ensure(condition) {
  // Error messages can reach a third-party client. Never include the response body.
  if (!condition) throw new Error('工作台返回的数据格式异常，请重新核对。')
}

function counts(data, keys) {
  ensure(record(data))
  const result = {}
  for (const key of keys) {
    ensure(Number.isSafeInteger(data[key]) && data[key] >= 0)
    result[key] = data[key]
  }
  return result
}

function label(value) {
  ensure(validText(value))
  return value
}

function project({ projectId, name }) {
  return { projectId: label(projectId), name: label(name) }
}

function batch(data) {
  const { sessionId, name, stage, rounds, awards } = data
  ensure(Array.isArray(rounds) && Array.isArray(awards))
  return {
    sessionId: label(sessionId), name: label(name), stage: stage === '' ? '' : label(stage),
    rounds: Array.from(rounds, label), awards: Array.from(awards, label), ...counts(data, ['total'])
  }
}

function page(data, key, select) {
  const { offset } = data
  const { total } = counts(data, ['total'])
  const list = data[key]
  ensure(isOffset(offset) && Array.isArray(list) && list.length === Math.min(30, Math.max(0, total - offset)))
  const end = offset + list.length
  const rows = Array.from(list, item => {
    ensure(record(item))
    return select(item)
  })
  return { success: true, [key]: rows, total, offset, nextOffset: end < total ? end : null }
}

export function progress({ projectId, report }) {
  ensure(record(report))
  const certificates = counts(report.certificates, delivery)
  // The server omits participation for users without access. Do not turn that into zero attendance.
  const p = report.participation
  let participation = null
  if (p !== undefined) {
    ensure(record(p) && Array.isArray(p.stages))
    const stages = Array.from(p.stages, stage => {
      const totals = counts(stage, attendance)
      return { name: stage.name === '' ? '' : label(stage.name), ...totals }
    })
    participation = { ...counts(p, attendance), stages }
  }
  return { success: true, projectId: label(projectId), participationAvailable: !!participation, participation, certificates }
}

export function queue(data) {
  const { projectId, participationAvailable, participation } = progress(data)
  const rows = data.report.certificates.batches
  ensure(Array.isArray(rows))
  const batches = Array.from(rows, row => ({ ...counts(row, delivery), name: label(row.name), id: label(row.id) }))
  const unassigned = participationAvailable ? counts(data.report, ['unassigned']).unassigned : 0
  const tasks = projectTasks(projectId, { participation, unassigned, certificates: { batches } })
    .map(({ type, scope, name, value, unit, label }) => ({ type, scope, name, value, unit, action: label }))
  return { success: true, projectId, participationAvailable, materialsChecked: false, tasks }
}

const materialKeys = ['registered', 'ready', 'missingPeople', 'missingItems', 'unconfigured', 'failed', 'ambiguous']
export function materials(data) {
  const stage = data.stage === '' ? '' : label(data.stage)
  ensure(Array.isArray(data.stages))
  const names = new Set()
  const stages = Array.from(data.stages, row => {
    const c = counts(row, materialKeys)
    const name = row.name === '' ? '' : label(row.name)
    ensure(!names.has(name) && (!stage || name === stage))
    names.add(name)
    ensure(c.registered === c.ready + c.missingPeople + c.unconfigured + c.failed + c.ambiguous)
    ensure(c.missingItems >= c.missingPeople && (c.missingPeople > 0 || c.missingItems === 0))
    return { name, ...c }
  })
  const totals = counts(data, materialKeys)
  ensure(materialKeys.every(k => totals[k] === stages.reduce((sum, row) => sum + row[k], 0)))
  return { success: true, projectId: label(data.projectId), stage, ...totals, stages }
}

export const projects = data => page(data, 'projects', project)
export const batches = data => page(data, 'batches', batch)

export function certificates(data) {
  const summary = counts(data, checks)
  const { total, eligible, withdrawn, missingName } = summary
  ensure(eligible + withdrawn === total && checks.slice(3).every(key => summary[key] <= eligible))
  ensure(typeof data.canReview === 'boolean')
  if (data.canReview) ensure(eligible > 0 && total <= 10000 && missingName === 0)
  return { success: true, ...summary, canReview: data.canReview }
}

const eventCounts = ['scheduled', 'present', 'unscored', 'advanced', 'promotionConflicts']
export function risks(data) {
  const registrations = counts(data, ['registered', 'duplicateCardGroups', 'sameNameGroups'])
  const { registered, duplicateCardGroups, sameNameGroups } = registrations
  ensure(duplicateCardGroups * 2 <= registered && sameNameGroups * 2 <= registered)
  ensure(Array.isArray(data.stages))
  const names = new Set()
  const stages = Array.from(data.stages, row => {
    const c = counts(row, eventCounts)
    const name = label(row.name)
    ensure(!names.has(name) && c.scheduled >= c.present && c.present >= c.unscored + c.advanced &&
      c.advanced >= c.promotionConflicts)
    names.add(name)
    return { name, ...c }
  })
  const totals = counts(data, eventCounts)
  ensure(eventCounts.every(key => totals[key] === stages.reduce((sum, row) => sum + row[key], 0)))
  return { success: true, projectId: label(data.projectId), ...registrations, ...totals, stages }
}
