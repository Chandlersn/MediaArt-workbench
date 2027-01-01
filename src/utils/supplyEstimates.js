import { cents } from './costs.js'
import { openSupplyList } from './supplySheet.js'

// Identity is scoped to one project list. Row order and notes may change independently.
export const supplyKey = ({ name, model, measure }) => JSON.stringify([name, model, measure])

export function supplyDrafts(record, projectId, previous = []) {
  if (!projectId || !record?.id) throw new Error('请先选择本项目已保存的物料清单')
  const { lines } = openSupplyList(record, projectId)
  const prior = new Map()
  for (const row of previous) {
    const source = row.costDetail?.estimate
    if (row.projectId !== projectId || source?.kind !== 'supply' || source.sourceId !== record.id)
      continue
    const key = supplyKey(source)
    // A second match is ambiguous. No price can be inferred from these records.
    prior.set(key, prior.has(key) ? null : row.costDetail)
  }
  const groups = new Map()
  for (const { name, model, unit: measure, qty } of lines) {
    const key = supplyKey({ name, model, measure })
    const group = groups.get(key) || { name, model, measure, hundredths: 0, count: 0 }
    group.hundredths += Math.round(Number(qty) * 100)
    group.count++
    groups.set(key, group)
  }
  return Array.from(groups, ([key, { hundredths, ...item }]) => {
    const old = prior.get(key)
    const unit = cents(old?.unit) > 0 ? old.unit : ''
    const quantity = hundredths / 100
    return {
      ...item,
      quantity,
      unit,
      selected: groups.size <= 200 && old?.estimate.quantity !== quantity,
      previousQuantity: old?.estimate.quantity
    }
  })
}

// Catalog prices are opt-in, even for an exact name match. A price has no reliable
// unit or specification in the fee directory.
export function supplyQuotes(catalog) {
  const quotes = new Map()
  for (const fee of catalog) {
    if (fee.kind !== '费用' || fee.archived || !(cents(fee.unit) > 0)) continue
    const names = new Set([fee.name?.trim(), fee.title?.trim()])
    for (const name of names) {
      if (!name) continue
      if (!quotes.has(name)) quotes.set(name, [])
      quotes.get(name).push(fee)
    }
  }
  return quotes
}
