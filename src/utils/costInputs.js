import { cents, chargeUnitName } from './costs.js'

function dayNumber(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return NaN
  const stamp = Date.parse(value)
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0, 10) === value
    ? stamp / 86400000
    : NaN
}

export function projectDays(project) {
  const days = dayNumber(project?.endDate) - dayNumber(project?.startDate) + 1
  return days > 0 && days <= 100000 ? days : null
}

// Check-ins count attendances. A participant can attend more than one stage.
// Certificates belong to the project, never to an inferred stage.
export function projectCounts(report, stage = '') {
  const data = report?.participation
  const scope = stage ? data?.stages?.find(s => s.name === stage) : data
  const result = {}
  for (const [name, value] of [
    ['报名人数', scope?.registered],
    ['到场人次', scope?.present],
    ['全项目有效证书', report?.certificates?.active]
  ]) {
    if (Number.isInteger(value) && value > 0 && value <= 100000) result[name] = value
  }
  return result
}

function unique(map, key, value) {
  if (!key || value == null || value === '') return
  map.set(key, map.has(key) && map.get(key) !== value ? null : value)
}

const normalized = text => (text || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()

export function costHistory(rows, project, catalog = []) {
  const people = new Set(),
    vendors = new Set(),
    categories = new Map(),
    rates = new Map()
  const talent = new Map()
  const byId = new Map()
  const sources = new Map()
  for (const item of catalog) {
    if (item.kind !== '人才') continue
    byId.set(item.id, item)
    const name = normalized(item.name)
    // A typed name cannot disambiguate an archived payee, a namesake or a
    // second quote. Leave these to explicit identity and job selection.
    talent.set(name, item.archived || item.rates?.length || talent.has(name) ? null : item)
  }
  for (const r of rows) {
    if (!project || r.projectId !== project || !r.costDetail) continue
    const d = r.costDetail
    if (d.person) people.add(d.person)
    if (d.vendor) vendors.add(d.vendor)
    unique(categories, r.title, r.category)
    if (d.kind !== '工资' || d.qty !== 1 || !d.person || !Number.isFinite(cents(d.unit))) continue
    const name = normalized(d.person)
    const personId = d.personId || `auto:人才:${d.person}`
    const item = talent.get(name)
    const title = normalized(r.title)
    const chargeUnit = chargeUnitName(d)
    const source = sources.get(d.person)
    const mismatch =
      item === null ||
      (byId.has(personId) && byId.get(personId) !== item) ||
      (item &&
        (item.id !== personId ||
          (item.title && normalized(item.title) !== title) ||
          (item.unit && item.unit !== d.unit) ||
          (item.chargeUnit || '天') !== chargeUnit)) ||
      (source &&
        (source.personId !== personId ||
          source.title !== title ||
          source.chargeUnit !== chargeUnit))
    if (mismatch) {
      rates.set(d.person, null)
      continue
    }
    if (!source) sources.set(d.person, { personId, title, chargeUnit })
    unique(rates, d.person, d.unit)
  }
  function rateFor(line) {
    const rate = rates.get(line.person)
    if (!(rate > 0) || line.qty !== 1) return
    const source = sources.get(line.person)
    if (line.personId && line.personId !== source.personId) return
    if (line.title && line.title !== '工资' && normalized(line.title) !== source.title) return
    if (chargeUnitName(line, '工资') !== source.chargeUnit) return
    if (line.timesBasis && source.chargeUnit !== '天') return
    return rate
  }
  return { people: [...people], vendors: [...vendors], categories, rates, rateFor }
}

// The same resolved values drive the preview, validation and payload.
// A numeric value alongside a basis is a saved snapshot. An empty value requests a fresh calculation.
export function resolveCost(
  line,
  { stage, report, days, categories, person, personId, personLabel, unit, category, kind }
) {
  const fields = { ...line, stage: line.stage || stage || '' }
  if (!fields.person && person) {
    fields.person = person
    if (personId) {
      fields.personId = personId
      fields.personLabel = personLabel || ''
    }
  }
  if (fields.unit === '' && unit !== '') fields.unit = unit ?? ''
  if (!fields.category)
    fields.category =
      category ||
      (kind === '工资' ? '劳务费' : categories?.get(line.title) || (line.title ? '其他' : ''))
  if (!fields.title) fields.title = fields.category
  if (fields.qtyBasis && fields.qty === '')
    fields.qty = projectCounts(report, fields.stage)[fields.qtyBasis] ?? ''
  if (fields.timesBasis && fields.times === '') fields.times = days ?? ''
  return fields
}
