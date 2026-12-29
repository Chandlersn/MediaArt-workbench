export const categories = [
  '劳务费',
  '场地费',
  '设备费',
  '交通费',
  '住宿费',
  '餐饮费',
  '设计费',
  '宣传费',
  '证书奖品',
  '活动物料',
  '后勤保障',
  '其他'
]
export const today = () => {
  const now = new Date()
  return new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export const cash = row => !row.costDetail || row.costDetail.status === '已付款'
const formatter = new Intl.NumberFormat('zh-CN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})
export const money = cents => '¥' + formatter.format(cents / 100)

// Historical ledger values can include fractions of a cent. Match the
// project's per-entry ROUND_HALF_UP without rounding 1.005 to 1.00.
export function ledgerCents(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  const [mantissa, exponent = '0'] = Math.abs(n).toString().split('e')
  const rounded = Math.round(Number(mantissa + 'e' + (Number(exponent) + 2)))
  return Number.isSafeInteger(rounded) ? Math.sign(n) * rounded : 0
}
export function cents(value) {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(String(value)) || Number(value) > 9999999999) return NaN
  return Math.round(Number(value) * 100)
}
export function amount(line) {
  if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > 100000) return NaN
  const times = cents(line.times)
  if (!Number.isFinite(times) || times < 1 || times > 10000000) return NaN
  const result = Math.round((cents(line.unit) * line.qty * times) / 100) + cents(line.extra)
  return result > 0 && result <= 999999999900 ? result : NaN
}
export function blank(kind) {
  return {
    category: kind === '工资' ? '劳务费' : '',
    title: kind === '工资' ? '工资' : '',
    person: '',
    vendor: '',
    receipt: '',
    memo: '',
    stage: '',
    planId: '',
    qty: 1,
    times: 1,
    unit: '',
    extra: 0
  }
}
export function toRecord(line, kind, projectId, date, original) {
  const { category, title, ...fields } = line
  const status = kind === '测算' ? '测算' : '待核对'
  return {
    ...original,
    projectId,
    date,
    category: category.trim(),
    title: title.trim(),
    type: kind === '测算' ? '测算' : '待结算',
    amount: amount(line) / 100,
    costDetail: { ...fields, kind, status, submitted: date }
  }
}
export function settle(row, status, date) {
  const before = row.costDetail.status
  if (
    !{ 待核对: ['待付款'], 待付款: ['已付款', '待核对'], 已付款: ['待付款'] }[before]?.includes(
      status
    )
  ) {
    throw new Error('单据状态已变化，请重新核对')
  }
  if (status === '已付款' && (!date || date > today())) throw new Error('请核对付款日期')
  const submitted = before === '已付款' ? row.costDetail.submitted || row.date : row.date
  const detail = { ...row.costDetail, status, submitted }
  return {
    ...row,
    type: status === '已付款' ? '支出' : '待结算',
    date: status === '已付款' ? date : detail.submitted,
    costDetail: detail
  }
}
export function summarize(rows) {
  const empty = name => ({ name, plan: 0, due: 0, paid: 0, income: 0 })
  const total = empty('合计')
  const groups = new Map()
  for (const row of rows) {
    const name = row.category || '未分类'
    const key =
      row.type === '测算'
        ? 'plan'
        : row.type === '待结算'
          ? 'due'
          : ['收入', 'income'].includes(row.type)
            ? 'income'
            : ['支出', 'expense'].includes(row.type)
              ? 'paid'
              : null
    if (!key) continue
    if (!groups.has(name)) groups.set(name, empty(name))
    const value = ledgerCents(row.amount)
    total[key] += value
    groups.get(name)[key] += value
  }
  return { total, groups: [...groups.values()].sort((a, b) => b.due + b.paid - a.due - a.paid) }
}

export function personName(detail) {
  return detail.personLabel ? detail.person + ' · ' + detail.personLabel : detail.person
}
export function chargeUnitName(detail, kind = detail?.kind) {
  if (kind !== '工资' && kind !== '测算') return ''
  return detail?.chargeUnit || (kind === '工资' || detail?.timesBasis === '项目周期' ? '天' : '次')
}
export function personKey(detail) {
  return detail.personId || 'auto:人才:' + detail.person
}
export function byPerson(rows) {
  const people = new Map()
  for (const row of rows) {
    const d = row.costDetail
    if (!d || d.kind === '测算') continue
    const person = personName(d)
    const identity = personKey(d)
    const key = JSON.stringify([row.projectId, identity, person, d.kind])
    if (!people.has(key))
      people.set(key, {
        key,
        project: row.projectId,
        person,
        identity,
        kind: d.kind,
        review: 0,
        due: 0,
        paid: 0
      })
    const group = people.get(key)
    const field = d.status === '已付款' ? 'paid' : d.status === '待付款' ? 'due' : 'review'
    group[field] += cents(row.amount)
  }
  return [...people.values()].sort((a, b) => b.due - a.due || b.review - a.review)
}
