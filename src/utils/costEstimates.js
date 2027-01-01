import { amount, blank, cents, chargeUnitName, money, today, toRecord } from './costs.js'
import { resolveMeal } from './mealEstimates.js'
import { supplyDrafts, supplyKey } from './supplyEstimates.js'

export const estimateTypes = { meal: '工作餐', certificate: '证书费', supply: '活动物料' }
export const difference = value => (value > 0 ? '+' : value < 0 ? '−' : '') + money(Math.abs(value))

export function estimateFormula(e, unit) {
  const price = money(cents(unit))
  if (e.kind === 'meal') return e.staff + ' 人 × ' + e.days + ' 天 × ' + e.meals + ' 餐 × ' + price
  if (e.kind === 'certificate')
    return '（' + e.active + ' 份有效 + ' + e.reprints + ' 份补印）× ' + price
  return e.quantity + ' ' + (e.measure || '单位未填') + ' × ' + price
}

export function estimateSource(e) {
  if (e.kind === 'meal')
    return (
      (e.staffBasis === 'payroll' ? '工资人员去重' : '手填人数') +
      ' · ' +
      (e.daysBasis === 'project' ? '项目周期' : '手填天数')
    )
  if (e.kind === 'certificate') return '全部批次 · 已排除退赛 ' + e.withdrawn + ' 份'
  return '项目清单 · ' + e.sourceTitle
}

export const estimateColumns = [
  '测算来源',
  '测算公式',
  '首次测算（元）',
  '较首次差额（元）',
  '取数时间'
]
// Fractional supply quantities occupy the decimal times field in the finance ledger.
export function exportFactors(detail) {
  if (detail.estimate?.kind === 'supply')
    return { qty: detail.estimate.quantity, times: 1, label: detail.estimate.measure }
  return { qty: detail.qty, times: detail.times, label: chargeUnitName(detail) }
}

export function estimateCells(record) {
  const e = record.costDetail?.estimate
  if (!e) return estimateColumns.map(() => '')
  return [
    estimateSource(e),
    estimateFormula(e, record.costDetail.unit),
    e.initialCents / 100,
    (cents(record.amount) - e.initialCents) / 100,
    e.capturedAt
  ]
}

export function estimateHistory(records, projectId) {
  const plans = []
  const locked = new Set()
  for (const r of records) {
    if (r.projectId !== projectId) continue
    const d = r.costDetail
    if (d?.planId) locked.add(d.planId)
    if (d?.kind === '测算' && d.estimate) plans.push(r)
  }
  const find = kind => plans.find(r => r.costDetail.estimate.kind === kind)
  return {
    meal: find('meal'),
    certificate: find('certificate'),
    supplies: plans.filter(r => r.costDetail.estimate.kind === 'supply'),
    locked
  }
}

export function mealLine(draft, records, project, history) {
  const { staff, days, meals, unit, error } = resolveMeal(draft, records, project)
  const basis = {
    kind: 'meal',
    staffBasis: draft.staffBasis,
    daysBasis: draft.daysBasis,
    staff,
    days,
    meals
  }
  return {
    title: '工作餐',
    category: '餐饮费',
    qty: staff,
    times: days * meals,
    unit,
    error,
    basis,
    previous: history.meal,
    locked: history.locked.has(history.meal?.id)
  }
}

export function certificateLine(draft, certificates, history) {
  const { active, withdrawn } = certificates
  const { unit, reprints } = draft
  const qty = active + reprints
  let error = ''
  if (![active, withdrawn].every(n => Number.isInteger(n) && n >= 0))
    error = '证书统计不可用，请重新取数。'
  else if (!Number.isInteger(reprints) || reprints < 0) error = '补印份数须为非负整数。'
  else if (!qty) error = '当前没有可测算的证书，原测算将保留。'
  else if (qty > 100000) error = '证书总数超过单笔 10 万份上限。'
  else if (!(cents(unit) > 0)) error = '请填写大于零的证书单价，最多两位小数。'
  return {
    title: '证书费',
    category: '证书奖品',
    qty,
    times: 1,
    unit,
    error,
    basis: { kind: 'certificate', active, withdrawn, reprints },
    previous: history.certificate,
    locked: history.locked.has(history.certificate?.id)
  }
}

export function supplyLines(list, project, history) {
  const previous = history.supplies.filter(r => r.costDetail.estimate.sourceId === list.id)
  const byKey = new Map(previous.map(r => [supplyKey(r.costDetail.estimate), r]))
  const lines = supplyDrafts(list, project, previous).map(draft => {
    const key = supplyKey(draft)
    const old = byKey.get(key)
    byKey.delete(key)
    const locked = history.locked.has(old?.id)
    const { name, model, measure, quantity } = draft
    return {
      ...draft,
      selected: !locked && draft.selected,
      previous: old,
      locked,
      priorCents: old ? cents(old.amount) : null,
      title: [name, model].filter(Boolean).join(' · ').slice(0, 300),
      category: '活动物料',
      qty: 1,
      times: quantity,
      basis: {
        kind: 'supply',
        sourceId: list.id,
        sourceTitle: list.title,
        name,
        model,
        measure,
        quantity
      },
      get cents() {
        return amount({ qty: 1, times: this.quantity, unit: this.unit, extra: 0 })
      },
      get error() {
        if (quantity > 100000) return '合并数量超过 10 万，请拆分清单。'
        if (!(cents(this.unit) > 0)) return '请填写有效单价，最多两位小数。'
        return this.cents ? '' : '金额不足一分或超出单笔上限。'
      }
    }
  })
  return { lines, removed: [...byKey.values()] }
}

// Compare the actual factors, never the fetch time or a change in an unrelated list.
export function estimatePreview(lines) {
  const changes = []
  let prior = 0,
    next = 0,
    unchanged = 0
  for (const line of lines) {
    if (line.locked || line.selected === false) continue
    const { previous, basis, unit, qty, times } = line
    const value = amount({ qty, times, unit, extra: 0 })
    if (line.error || !value) return { error: line.error || '金额不足一分或超出单笔上限。' }
    const old = previous?.costDetail
    const before = previous ? cents(previous.amount) : 0
    prior += before
    next += value
    if (
      old &&
      old.unit === unit &&
      value === before &&
      Object.keys(basis).every(key => old.estimate[key] === basis[key])
    ) {
      unchanged++
      continue
    }
    changes.push({ ...line, value, before, delta: value - before })
  }
  return { changes, prior, next, delta: next - prior, unchanged }
}

export function estimateRecords(preview, sources) {
  if (!preview.changes?.length) throw new Error('没有可保存的变化')
  const date = today()
  return preview.changes.map(({ category, title, previous, unit, qty, times, value, basis }) => {
    const estimate = {
      ...basis,
      initialCents: previous?.costDetail.estimate.initialCents ?? value,
      capturedAt: sources.generatedAt,
      sourceVersion: sources.sourceVersion
    }
    return toRecord(
      {
        ...blank('测算'),
        category,
        title,
        qty,
        times,
        unit,
        estimate,
        chargeUnit: basis.kind === 'meal' ? '次' : '件'
      },
      '测算',
      sources.projectId,
      date,
      previous
    )
  })
}
