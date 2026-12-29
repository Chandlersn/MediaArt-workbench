import { blank, cents } from './costs.js'

const feeField = field => field === 'category' || field === 'title'

export function clearPerson(line) {
  delete line.personId
  delete line.personLabel
}

// Linked defaults belong only to this draft. Editing a supplied field detaches
// that field so a later selection can never erase the user's replacement.
export function releasePick(line, field) {
  if (field === 'person') {
    clearPerson(line)
    if (line.rateSource) line.unit = ''
    delete line.rateSource
  }
  const links = line.supplied
  if (!links) return
  delete links[field]
  for (const [key, link] of Object.entries(links)) {
    // Both fee lookups identify the same quote, even when the other box supplied it.
    const changedBasis =
      key === 'unit' &&
      ((feeField(field) && feeField(link.source)) ||
        (['title', 'chargeUnit'].includes(field) && link.source === 'person'))
    if (link.source !== field && !changedBasis) continue
    if (line[key] === link.value) {
      if (link.before === undefined) delete line[key]
      else line[key] = link.before
    }
    delete links[key]
  }
  if (!Object.keys(links).length) delete line.supplied
}

export function pickCost(line, field, option, kind, shared = {}) {
  releasePick(line, field)
  line[field] = option.label
  const item = option.item
  if (!item) return
  const defaults = blank(kind)
  if (kind === '测算' && item.kind === '费用' && feeField(field)) {
    // Another catalog pick can replace a previous selection, never a typed label.
    const other = field === 'category' ? 'title' : 'category'
    const picked = line.supplied?.[other]
    if (picked?.source === other && line[other] === picked.value) {
      line[other] = defaults[other]
      delete line.supplied[other]
    }
    line.supplied ??= {}
    line.supplied[field] = { source: field, value: option.label }
  }
  function supply(key, value) {
    if (key === field || !value || shared[key] || shared[key] === 0 || line[key] === value) return
    const current = line[key]
    if (current !== '' && current !== defaults[key] && current != null) return
    line.supplied ??= {}
    line.supplied[key] = { source: field, before: current, value }
    line[key] = value
  }
  if (field === 'person') {
    line.personId = item.id
    line.personLabel = item.alias || ''
    if (kind === '报销') return
    // Never attach a day rate to a manually entered job, period or total.
    if (item.title && line.title && line.title !== defaults.title && line.title !== item.title)
      return
  }
  if (kind === '工资' && field !== 'person') return
  supply('category', item.category || (item.kind === '费用' ? item.name : ''))
  supply('title', item.title || (item.kind === '费用' ? item.name : ''))
  if (kind === '报销') supply('vendor', item.vendor)
  if (field === 'person') {
    const basis = item.chargeUnit || '天'
    if (
      (line.timesBasis && basis !== '天') ||
      (line.chargeUnit && basis !== line.chargeUnit) ||
      (line.unit !== '' && line.unit != null) ||
      (shared.unit !== '' && shared.unit != null)
    )
      return
    if (item.chargeUnit || item.unit) supply('chargeUnit', basis)
  }
  // Never use a catalog price as money already spent.
  if (
    kind !== '报销' &&
    (kind !== '工资' || line.qty === 1) &&
    Number.isFinite(cents(item.unit)) &&
    item.unit > 0
  )
    supply('unit', item.unit)
}

export function pickSharedPerson(shared, option) {
  shared.person = option.label
  shared.personId = option.item.id
  shared.personLabel = option.item.alias || ''
}
