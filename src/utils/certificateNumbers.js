// Ledger sync, the rule editor and server/resources/event_awards.py share this numbering contract.
const sequence = /\{seq(?::([0-9]+))?\}/g
const token = /\{(province|code|year)\}|\{seq(?::[0-9]+)?\}/g

export const numberScope = round => (/国赛|全国展演/.test(round || '') ? 'national' : 'province')

export function numberRule(settings, scope) {
  return {
    start: 1,
    step: 1,
    ...settings.defaults,
    ...settings.numbering?.[scope],
    template: settings.templates[scope]
  }
}

export function validateRule(rule) {
  const { template, start, step } = rule
  if (typeof template !== 'string' || !template.match(sequence)) {
    throw new Error('请添加流水号，让每份证书的编号都不同')
  }
  if (template.length > 240 || template.trim() !== template) {
    throw new Error('编号格式最多 240 字，开头和结尾不能有空格')
  }
  if (/[{}]/.test(template.replace(token, '')))
    throw new Error('格式中有无法识别的内容，请用下方按钮重新插入')
  for (const match of template.matchAll(sequence)) {
    const width = Number(match[1] ?? 1)
    if (width < 1 || width > 20) throw new Error('流水号位数请填写 1 到 20 的整数')
  }
  if (!Number.isSafeInteger(start) || start < 0) throw new Error('起始号码请填写 0 或更大的整数')
  if (!Number.isSafeInteger(step) || step < 1) throw new Error('每次增加的数请填写正整数')
  for (const [field, name] of [
    ['code', '编号开头'],
    ['province', '地区'],
    ['year', '年份']
  ]) {
    if (!template.includes('{' + field + '}')) continue
    const value = String(rule[field] ?? '')
    if (!value.trim() || value.trim() !== value || /[{}]/.test(value))
      throw new Error('请填写有效的' + name)
    if (field === 'year' && !/^[0-9]{4}$/.test(value)) throw new Error('年份请填写 4 位数字')
  }
}

function compile(rule) {
  validateRule(rule)
  // Split before substituting the text fields. Digits in a year or suffix are not part of the sequence.
  const parts = rule.template
    .split(/(\{seq(?::[0-9]+)?\})/g)
    .map((part, i) =>
      i % 2
        ? Number(part.slice(5, -1)) || 1
        : part.replace(/\{(province|code|year)\}/g, (_, key) => String(rule[key]))
    )
  const render = n =>
    parts.map(p => (typeof p === 'number' ? String(n).padStart(p, '0') : p)).join('')
  return { parts, render }
}

export function formatNumber(rule, n) {
  return compile(rule).render(n)
}

export function sequenceFromLedger(rule, used) {
  const { parts, render } = compile(rule)
  let next = rule.start
  let last = ''
  // Repeated tokens share one value. Total length determines the width of
  // its first occurrence even when adjacent tokens use different padding.
  const [prefix, width] = parts
  const firstWidths = new Map()
  for (let digits = 1; digits <= 20; digits++) {
    const length = parts.reduce(
      (size, part) => size + (typeof part === 'number' ? Math.max(part, digits) : part.length),
      0
    )
    firstWidths.set(length, Math.max(width, digits))
  }
  for (const number of used) {
    const size = firstWidths.get(number?.length)
    if (!size || !number.startsWith(prefix) || !number.endsWith(parts.at(-1))) continue
    const raw = number.slice(prefix.length, prefix.length + size)
    if (!/^[0-9]+$/.test(raw)) continue
    const value = raw.replace(/^0+(?=[0-9])/, '')
    if (render(value) !== number) continue
    const n = Number(value)
    if (!Number.isSafeInteger(n)) throw new Error('已有流水号过大，请更换编号开头')
    if (n + rule.step > next) {
      last = number
      next = n + rule.step
    }
  }
  const take = () => {
    let value
    do {
      if (!Number.isSafeInteger(next)) throw new Error('流水号过大，请更换编号开头或减小起始号码')
      value = render(next)
      if (Array.from(value).length > 256) throw new Error('生成的编号超过 256 字，请缩短格式')
      next += rule.step
    } while (used.has(value))
    return value
  }
  return { take, last }
}

export function sampleNumbers(rule, used, count = 3) {
  try {
    const { take, last } = sequenceFromLedger(rule, used)
    return { samples: Array.from({ length: count }, take), last }
  } catch (error) {
    return { error: error.message, samples: [] }
  }
}
