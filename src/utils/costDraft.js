import { amount, blank, cents, chargeUnitName, toRecord } from './costs.js'

// Never copy payment, source or receipt identifiers into an unrelated new line.
export function copyLine(record, kind, converting = false, prior) {
  const d = record.costDetail
  const line = {
    ...blank(kind),
    title: record.title,
    category: record.category,
    person: d.person,
    ...(d.personId ? { personId: d.personId, personLabel: d.personLabel || '' } : {}),
    stage: d.stage || '',
    vendor: d.vendor || '',
    qty: d.qty,
    times: d.times,
    unit: d.unit,
    extra: d.extra,
    memo: d.memo || ''
  }
  if (converting) line.planId = record.id
  if (kind !== '报销') {
    // Copy the visible basis even when a day count becomes a fixed snapshot
    // or an estimate (default 次) becomes a wage (default 天).
    const basis = chargeUnitName(d, d.kind || (converting ? '测算' : kind))
    if (basis && (d.chargeUnit || basis !== chargeUnitName(line, kind))) line.chargeUnit = basis
  }
  if (kind === '报销') Object.assign(line, { qty: 1, times: 1, unit: record.amount, extra: 0 })
  if (converting && prior) {
    const remaining = cents(record.amount) - prior.sum
    // Preserve the quoted price only when the remaining work can be expressed
    // exactly at the original rate. A lump-sum balance has no quoted basis.
    if (kind === '工资' && d.chargeUnit && remaining > 0 && line.unit > 0 && !line.extra) {
      const hundredths = (remaining * 100) / cents(line.unit)
      const fewerPeople = { ...line, qty: Math.round(hundredths / cents(line.times)) }
      if (amount(fewerPeople) === remaining) return fewerPeople
      const fewerPeriods = { ...line, times: Math.round(hundredths / line.qty) / 100 }
      if (amount(fewerPeriods) === remaining) return fewerPeriods
    }
    delete line.chargeUnit
    Object.assign(line, { qty: 1, times: 1, unit: remaining > 0 ? remaining / 100 : '', extra: 0 })
  }
  return line
}

export function allocations(records) {
  const grouped = new Map()
  for (const row of records) {
    const id = row.costDetail?.planId
    if (!id) continue
    if (!grouped.has(id)) grouped.set(id, { count: 0, sum: 0, last: 0 })
    const item = grouped.get(id)
    item.count++
    item.sum += cents(row.amount)
    item.last = Math.max(item.last, row.costDetail.part || 1)
  }
  return grouped
}

// Only include sources that still have draft rows. A saving on one source
// must not hide an overrun on a different source.
export function conversionTotals(lines, sources, allocated) {
  const balances = new Map()
  let planned = 0,
    previously = 0
  for (const row of lines) {
    const id = row.planId
    if (!sources.has(id)) continue
    if (!balances.has(id)) {
      const plan = cents(sources.get(id).amount)
      const used = allocated.get(id)?.sum || 0
      planned += plan
      previously += used
      balances.set(id, plan - used)
    }
    balances.set(id, balances.get(id) - (amount(row) || 0))
  }
  const overruns = [...balances.values()].filter(value => value < 0).length
  return { planned, previously, balances, overruns }
}

export function splitLine(line, count) {
  const total = amount(line)
  if (!Number.isInteger(count) || count < 2 || count > 100 || !total || total < count)
    throw new Error('请填好金额，拆成 2 到 100 份，每份至少 0.01 元')
  const base = Math.floor(total / count)
  return Array.from({ length: count }, (_, i) => ({
    ...line,
    unit: (base + (i < total % count ? 1 : 0)) / 100
  }))
}

export function draftRecords(lines, { kind, project, date, stage, original, allocated }) {
  const last = new Map()
  return lines.map((line, index) => {
    const target = index === 0 ? original : null
    const fields = { ...line, stage: stage ?? line.stage }
    delete fields.key
    delete fields.fromFilter
    delete fields.rateSource
    delete fields.supplied
    if (kind === '报销') delete fields.chargeUnit
    if (!target) delete fields.part
    if (!target && fields.planId) {
      const previous = last.get(fields.planId) ?? allocated.get(fields.planId)?.last ?? 0
      fields.part = previous + 1
      last.set(fields.planId, fields.part)
    }
    return toRecord(fields, kind, project, date, target)
  })
}
