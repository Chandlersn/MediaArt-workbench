import { amount, blank, cents, chargeUnitName, money, personName } from './costs.js'
import { chargeUnits } from './costCatalog.js'

const normalize = text => (text || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()
const targets = ['测算', '工资']
const quantitySources = ['报名人数', '到场人次', '全项目有效证书']

export function findKit(kits, kind, name) {
  const key = normalize(name)
  return kits.find(item => item.target === kind && normalize(item.name) === key)
}

// A template is independent of its source project. Never clone the whole draft.
function reusable(line, target, index) {
  const row = {
    title: line.title?.trim(),
    category: line.category?.trim(),
    qty: line.qty,
    times: line.times,
    unit: line.unit
  }
  const prefix = '第 ' + (index + 1) + ' 项'
  if (!row.title || !row.category || [...row.title].length > 300 || [...row.category].length > 80)
    throw new Error(prefix + '的摘要或分类无效')
  if (line.person?.trim()) {
    row.person = line.person.trim()
    if (line.personId) row.personId = line.personId
    if (line.personLabel) row.personLabel = line.personLabel
    if (
      [...row.person].length > 80 ||
      [...(row.personId || '')].length > 100 ||
      [...(row.personLabel || '')].length > 120
    )
      throw new Error(prefix + '的人员信息过长')
  }
  if (line.chargeUnit) {
    if (!chargeUnits.includes(line.chargeUnit)) throw new Error(prefix + '的计费单位无效')
    row.chargeUnit = line.chargeUnit
  }
  if (line.qtyBasis) {
    if (target !== '测算' || !quantitySources.includes(line.qtyBasis))
      throw new Error(prefix + '的数量来源无效')
    row.qtyBasis = line.qtyBasis
  }
  if (line.timesBasis) {
    if (
      line.timesBasis !== '项目周期' ||
      (line.chargeUnit || '天') !== '天' ||
      !Number.isInteger(row.times)
    )
      throw new Error(prefix + '的周期天数无效')
    row.timesBasis = line.timesBasis
  }
  if (
    typeof row.times !== 'number' ||
    typeof row.unit !== 'number' ||
    !amount({ ...row, extra: 0 })
  )
    throw new Error(prefix + '请补齐数量、次数和单价，组合金额不含加班费')
  return row
}

export function makeKit(target, name, lines, previous) {
  if (!targets.includes(target) || !lines.length || lines.length > 200)
    throw new Error('每个组合可保存 1 到 200 条工资或测算明细')
  name = name.trim()
  if (!name || [...name].length > 80) throw new Error('请输入 1 到 80 个字符的组合名称')
  if (previous && (previous.archived || !findKit([previous], target, name)))
    throw new Error('组合已更改或停用，请重新选择')
  const rows = lines.map((line, i) => reusable(line, target, i))
  const id =
    previous?.id || 'kit-' + Array.from(crypto.getRandomValues(new Uint8Array(16))).join('-')
  return { id, name, kind: '组合', target, lines: rows }
}

function byKey(items, getKey) {
  const grouped = new Map()
  for (const item of items) {
    const key = getKey(item)
    if (!grouped.has(key)) grouped.set(key, [])
    grouped.get(key).push(item)
  }
  return grouped
}

// Kits retain fee descriptions, not catalog IDs. Never assume that a matching
// active fee supersedes a retired one with the same description.
const feeKey = item =>
  JSON.stringify([normalize(item.category || item.name), normalize(item.title || item.name)])

function checkFee(row, expenses) {
  const matches = expenses.get(feeKey(row)) || []
  if (matches.some(item => item.archived)) {
    const reason = matches.some(item => !item.archived) ? '存在同名已停用费用' : '费用已停用'
    return { warning: reason + '，请核对组合单价后再勾选', archivedFee: true }
  }
  if (matches.length === 1 && matches[0].unit && cents(matches[0].unit) !== cents(row.unit))
    return { warning: '费用报价已变为 ' + money(cents(matches[0].unit)) + '，沿用组合单价' }
  return { warning: '' }
}

// Cost templates keep their quoted price. Compare it with today's price only
// for the same person, role and charge unit, never for a different role.
function checkProfile(row, kind, profiles, names) {
  if (!row.person) return ''
  const matches = names.get(normalize(row.person)) || []
  const selected = row.personId ? profiles.get(row.personId) : matches[0]
  const ambiguous = !row.personId && matches.length > 1
  if (
    ambiguous ||
    selected?.archived ||
    (row.personId && !selected) ||
    (selected &&
      (selected.name !== row.person || (row.personLabel && selected.alias !== row.personLabel)))
  ) {
    const original = personName(row)
    row.person = ''
    delete row.personLabel
    delete row.personId
    return (
      '「' +
      original +
      '」' +
      (ambiguous ? '存在同名人员' : selected?.archived ? '人员已停用' : '人员资料已变更') +
      '，请重新选人'
    )
  }
  if (!selected) return ''
  const rates = [selected, ...(selected.rates || [])]
  const rate = rates.find(
    r =>
      normalize(r.title || '工资') === normalize(row.title) &&
      (r.chargeUnit || '天') === chargeUnitName(row, kind)
  )
  if (rate?.unit && cents(rate.unit) !== cents(row.unit))
    return '岗位报价已变为 ' + money(cents(rate.unit)) + '，沿用组合单价'
  if (!rate && rates.some(r => r.unit)) return '岗位或单位不匹配，请核对组合单价'
  return ''
}

function rowKey(line, names, kind) {
  const name = normalize(line.person)
  const matches = names.get(name)
  const identity = line.personId || (matches?.length === 1 ? matches[0].id : '')
  return JSON.stringify([
    identity ? ['id', identity] : ['name', name],
    normalize(line.title),
    normalize(line.category),
    line.qtyBasis || line.qty,
    line.timesBasis || line.times,
    chargeUnitName(line, kind),
    cents(line.unit)
  ])
}

export function previewKit(kit, target, catalog, draft) {
  if (
    !kit ||
    kit.archived ||
    !targets.includes(target) ||
    !targets.includes(kit.target) ||
    (kit.target === '测算' && target !== '测算')
  )
    return []
  const people = catalog.filter(item => item.kind === '人才')
  const profiles = new Map(people.map(item => [item.id, item]))
  const names = byKey(people, item => normalize(item.name))
  const expenses = byKey(
    catalog.filter(item => item.kind === '费用'),
    feeKey
  )
  const seen = new Set(draft.map(line => rowKey(line, names, target)))
  return kit.lines.map((line, i) => {
    const row = { ...blank(target), ...reusable(line, kit.target, i) }
    if (target !== kit.target) row.chargeUnit = chargeUnitName(line, kit.target)
    const review =
      kit.target === '测算' && !row.person
        ? checkFee(row, expenses)
        : { warning: checkProfile(row, target, profiles, names) }
    const key = rowKey(row, names, target)
    const duplicate = seen.has(key)
    seen.add(key)
    if (row.qtyBasis) row.qty = ''
    if (row.timesBasis) row.times = ''
    return { row, ...review, duplicate }
  })
}
