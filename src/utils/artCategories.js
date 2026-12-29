const defaults = ['音乐', '舞蹈', '美术', '戏剧', '其他']
const compare = new Intl.Collator('zh-CN', { numeric: true }).compare

// Keep word boundaries in names like “Hip Hop”. Use a separate comparison key
// so existing entries retain their spelling when unrelated fields are edited.
export const cleanCategory = text =>
  typeof text === 'string' ? text.trim().replace(/\s+/g, ' ') : ''
export const categoryKey = text => cleanCategory(text).normalize('NFKC').toLowerCase()

export function artCategories(values = []) {
  const predefined = new Set(defaults.map(categoryKey))
  const known = new Map()
  for (const value of values) {
    const label = cleanCategory(value)
    const key = categoryKey(label)
    if (!key || predefined.has(key)) continue
    if (!known.has(key) || label < known.get(key)) known.set(key, label)
  }
  return [...defaults, ...[...known.values()].sort(compare)]
}

export function resolveCategory(value, names, original) {
  const label = cleanCategory(value)
  if (!label) return ''
  if (value === original) return original
  const key = categoryKey(label)
  return names.find(name => categoryKey(name) === key) || label
}
