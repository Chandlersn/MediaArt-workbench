import { categories, cents, money, chargeUnitName } from './costs.js'
import { sceneFor } from './projectScenes.js'

export const chargeUnits = Object.freeze(['天', '场', '小时', '次', '件', '条', '晚', '项'])

// Historical entries have reproducible keys so disabling one also hides its history.
const keyFor = (kind, name) => `auto:${kind}:${name}`
const clean = s => (typeof s === 'string' ? s.trim() : '')
const usablePrice = n => Number.isFinite(cents(n)) && n > 0
const normalizedTitle = title => clean(title).normalize('NFKC').replace(/\s+/g, '').toLowerCase()
const rateKey = ({ title, chargeUnit }) =>
  JSON.stringify([normalizedTitle(title), chargeUnit || '天'])

export function rateError(item) {
  if (item?.kind !== '人才') return ''
  if (!chargeUnits.includes(item.chargeUnit ?? '天')) return '请选择主岗位的计费单位'
  if (!item.rates?.length) return ''
  if (!normalizedTitle(item.title)) return '有其他岗位时请先填写主岗位'
  if (item.rates.length > 30) return '最多可添加 30 个其他岗位报价'
  const seen = new Map([[rateKey(item), '主岗位']])
  for (const [index, rate] of item.rates.entries()) {
    const label = `岗位 ${index + 2}`
    if (!normalizedTitle(rate.title)) return `请填写${label}的名称`
    if (rate.title.length > 80) return `${label}的名称不能超过 80 字`
    if (rate.category?.length > 80) return `${label}的费用分类不能超过 80 字`
    if (!chargeUnits.includes(rate.chargeUnit)) return `请选择${label}的计费单位`
    const key = rateKey(rate)
    if (seen.has(key)) return `${label}与${seen.get(key)}重复，请修改岗位名称或计费单位`
    if (!usablePrice(rate.unit)) return `${label}的单价须大于零，最多两位小数`
    seen.set(key, label)
  }
  return ''
}

function collect(records) {
  const items = new Map()
  function add(kind, text, fields, id) {
    const name = clean(text)
    if (!name || name.length > 80) return
    const key = id || keyFor(kind, name)
    if (!items.has(key)) items.set(key, { id: key, kind, name })
    const item = items.get(key)
    // Only unambiguous defaults can be reused. An actual claim is never a price list.
    for (const [field, value] of Object.entries(fields)) {
      if (
        !value ||
        (typeof value === 'string' &&
          value.length > (field === 'title' ? 300 : field === 'vendor' ? 120 : 80))
      )
        continue
      if (!(field in item)) item[field] = value
      else if (item[field] !== value) item[field] = null
    }
  }
  for (const row of records) {
    if (['收入', 'income'].includes(row.type)) continue
    const d = row.costDetail || {}
    if (d.estimate) continue
    const category = clean(row.category)
    const title = clean(row.title)
    const unit = usablePrice(d.unit) ? d.unit : null
    if (d.person) {
      const fields = {}
      if (d.kind === '工资') {
        fields.title = title !== '工资' ? title : ''
        fields.category = category
        fields.chargeUnit = d.chargeUnit || '天'
        fields.unit = d.qty === 1 ? unit : null
      }
      add('人才', d.person, fields, d.personId)
    }
    if (d.kind === '工资') add('费用', category, { category })
    else {
      add('费用', category, {
        category,
        title: title !== category ? title : '',
        vendor: clean(d.vendor),
        // Generic fees have no person or charge unit. Do not leak a person's
        // quote or a per-hour/per-item estimate into a future daily estimate.
        unit: d.kind === '测算' && !d.person && chargeUnitName(d) === '次' ? unit : null
      })
      add('商户', d.vendor, { category, title })
    }
  }
  for (const item of items.values()) {
    // A conflicting unit or job makes even matching numeric rates ambiguous.
    if (item.kind === '人才') {
      if (item.chargeUnit === null || item.title === null) delete item.unit
      if (item.chargeUnit === '天') delete item.chargeUnit
    }
    if (item.kind === '费用' && item.title === null) delete item.unit
    for (const field of Object.keys(item)) if (item[field] == null) delete item[field]
  }
  return items
}

function feeKey(item) {
  return JSON.stringify([item.title || item.name, item.category || item.name])
}
function knownFees(items) {
  return new Set(items.filter(item => item.kind === '费用' && !item.learned).map(feeKey))
}
export function mergeCatalog(stored, records) {
  const history = collect(records)
  const names = new Set(stored.map(item => keyFor(item.kind, item.name)))
  const fees = knownFees(stored)
  const result = stored.map(item => {
    const prior = history.get(item.id)
    history.delete(item.id)
    return item.learned && prior && !item.archived && !item.rates?.length
      ? { ...prior, learned: true }
      : item
  })
  for (const item of history.values()) {
    if (item.kind === '费用' && fees.has(feeKey(item))) continue
    if (!names.has(keyFor(item.kind, item.name))) result.push({ ...item, historical: true })
  }
  return result
}

// Capture only new entries from the saved draft. Never persist contact details, receipts,
// payment states or free-form notes from the ledger into the directory.
export function captureCatalog(stored, rows) {
  const known = new Set(stored.flatMap(i => [i.id, keyFor(i.kind, i.name)]))
  const fees = knownFees(stored)
  const added = []
  for (const entry of collect(rows).values()) {
    if (known.has(entry.id) || known.has(keyFor(entry.kind, entry.name))) continue
    if (entry.kind === '费用' && fees.has(feeKey(entry))) continue
    added.push({ ...entry, learned: true })
  }
  return added.length ? [...stored, ...added] : stored
}

export function catalogOptions(items, records, project, kind, projectType) {
  const people = [],
    identities = [],
    vendors = [],
    fees = [],
    titles = []
  const categoriesInUse = new Set(),
    hidden = new Set(),
    unavailable = new Set(),
    labels = new Set()
  const hits = new Map(),
    seenTitles = new Map()
  const hiddenVendors = new Set(items.filter(i => i.kind === '商户' && i.archived).map(i => i.name))
  const managedFees = knownFees(items)
  const seenPeople = new Set()
  const sameNames = new Set()
  const localRoles = new Set()
  for (const item of items) {
    if (item.kind !== '人才') continue
    if (seenPeople.has(item.name)) sameNames.add(item.name)
    seenPeople.add(item.name)
  }
  function hit(key, row) {
    if (!key) return
    const score = hits.get(key) || { count: 0, local: false }
    score.count++
    if (project && row.projectId === project) score.local = true
    hits.set(key, score)
  }
  for (const row of records) {
    if (['收入', 'income'].includes(row.type)) continue
    const d = row.costDetail || {}
    if (d.person && (d.personId || !sameNames.has(d.person))) {
      const id = d.personId || keyFor('人才', d.person)
      hit(id, row)
      if (project && row.projectId === project && d.kind !== '报销') {
        localRoles.add(
          JSON.stringify([id, rateKey({ title: row.title, chargeUnit: d.chargeUnit })])
        )
      }
    }
    if (d.vendor) hit(keyFor('商户', d.vendor), row)
    if (row.category) hit(keyFor('费用', row.category), row)
    const title = clean(row.title)
    if (
      !title ||
      title.length > 300 ||
      !row.category ||
      row.category.length > 80 ||
      d.kind === '工资'
    )
      continue
    const key = JSON.stringify([title, row.category])
    if (!seenTitles.has(key))
      seenTitles.set(key, {
        id: `title:${key}`,
        name: title,
        title,
        category: row.category,
        historical: true
      })
    hit(`title:${key}`, row)
  }
  function option(item, label, description) {
    const h =
      hits.get(item.id) ||
      (item.kind === '费用' && hits.get(`title:${feeKey(item)}`)) ||
      hits.get(keyFor(item.kind, item.name))
    const managed = !item.historical && !item.learned
    const local = !!h?.local
    const priority = (local ? 50 : 0) + (managed ? 20 : 0) + Math.min(h?.count || 0, 15)
    const keywords = [item.name, item.alias, item.title, item.category, item.vendor]
      .filter(Boolean)
      .join(' ')
    return {
      id: item.id,
      label,
      keywords,
      item,
      priority,
      detail: [
        ...new Set(
          [item.alias, ...description, local ? '本项目' : managed ? '资料库' : '历史'].filter(
            v => v && v !== label
          )
        )
      ].join(' · ')
    }
  }
  for (const raw of items) {
    const item = hiddenVendors.has(raw.vendor) ? { ...raw, vendor: '' } : raw
    const { name, category, title, unit, vendor } = item
    if (item.archived) {
      if (item.kind === '费用') {
        hidden.add(name)
        if (category) unavailable.add(category)
        labels.add(feeKey(item))
      }
      continue
    }
    if (item.kind === '费用' && item.learned && managedFees.has(feeKey(item))) continue
    if (item.kind === '人才') {
      const otherRates = item.rates || []
      const identity = option(item, name, [
        title,
        category,
        ...otherRates.slice(0, 2).map(r => r.title),
        otherRates.length > 2 ? '等' : ''
      ])
      if (otherRates.length)
        identity.keywords += ` ${otherRates.map(r => [r.title, r.category, r.chargeUnit].join(' ')).join(' ')}`
      identities.push(identity)
      if (kind === '报销') {
        people.push(identity)
        continue
      }
      // Each selectable price has a unique menu key but belongs to the original person.
      const choices = [
        item,
        ...otherRates.map(rate => ({ ...item, ...rate, category: rate.category || category }))
      ]
      for (const role of choices) {
        const basis = role.chargeUnit || '天'
        const price = usablePrice(role.unit)
          ? `${money(cents(role.unit))} / ${basis}`
          : role.title
            ? `按${basis}`
            : ''
        const choice = option(role, name, [role.title, role.category, price])
        choice.id = JSON.stringify([item.id, rateKey(role)])
        if (localRoles.has(choice.id)) choice.priority += 10
        people.push(choice)
      }
      continue
    }
    const price = usablePrice(unit) && kind === '测算' ? money(cents(unit)) : ''
    if (item.kind === '商户') vendors.push(option(item, name, [category, title]))
    if (item.kind !== '费用') continue
    const value = category || name
    // A managed fee called “讲师费” may already file under a different category.
    if (value !== name) unavailable.add(name)
    categoriesInUse.add(value)
    fees.push(option(item, value, [name, title, vendor, price]))
    const summary = title || name
    titles.push(option(item, summary, [name, value, vendor, price]))
    labels.add(JSON.stringify([summary, value]))
  }
  const scene = sceneFor(projectType)
  const suggestions = kind === '工资' ? scene?.wages : scene?.fees
  const sceneFees = (suggestions || []).filter(name => !hidden.has(name) && !unavailable.has(name))
  // Equal-priority suggestions keep source order, following the user's own entries.
  for (const name of [...sceneFees, ...categories]) {
    if (categoriesInUse.has(name) || hidden.has(name)) continue
    categoriesInUse.add(name)
    fees.push({
      id: `base:${name}`,
      label: name,
      keywords: name,
      detail: sceneFees.includes(name) ? projectType + '常用' : '常用分类',
      priority: 0
    })
  }
  for (const [key, item] of seenTitles) {
    if (!labels.has(key) && !hidden.has(item.category))
      titles.push(option(item, item.title, [item.category]))
  }
  return { people, identities, fees, vendors, titles, sceneFees }
}
