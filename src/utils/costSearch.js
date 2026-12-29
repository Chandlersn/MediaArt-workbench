// Index only the current option objects. Discarded projects and sessions can be collected.
const indexed = new WeakMap()
const normalize = value =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()

// A local pinyin collation gives approximate initials, not a pronunciation dictionary.
// Explicit aliases also cover names with a non-standard pronunciation.
const letters = 'abcdefghjklmnopqrstwxyz'
const starts = '吖八嚓咑妸发旮哈丌咔垃妈拏喔妑七呥仨他屲夕丫帀'
const compare = new Intl.Collator('zh-Hans-CN-u-co-pinyin').compare
const initials = new Map()
function initial(char) {
  if (!initials.has(char)) {
    let lo = 0
    let hi = letters.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (compare(char, starts[mid]) < 0) hi = mid
      else lo = mid
    }
    initials.set(char, letters[lo])
  }
  return initials.get(char)
}

function indexOfOption(option) {
  const { label, keywords, detail } = option
  let index = indexed.get(option)
  if (!index || index.label !== label || index.keywords !== keywords || index.detail !== detail) {
    index = {
      label,
      keywords,
      detail,
      name: normalize(label),
      other: normalize([keywords, detail].filter(Boolean).join(' '))
    }
    indexed.set(option, index)
  }
  return index
}

function inOrder(text, token) {
  let start = 0
  for (const char of token) {
    const pos = text.indexOf(char, start)
    if (pos === -1) return false
    start = pos + char.length
  }
  return true
}

function score(index, term) {
  const { name, other } = index
  if (name === term) return 9
  if (name.startsWith(term)) return 8
  if (name.includes(term)) return 7
  if (other.includes(term)) return 6
  if (/^[a-z0-9]+$/.test(term)) {
    index.short ??= name.replace(/[\u4e00-\u9fff]/g, initial).replace(/\s+/g, '')
    if (index.short === term) return 5
    if (index.short.includes(term)) return 4
    if (term.length >= 2) {
      index.more ??= other.replace(/[\u4e00-\u9fff]/g, initial)
      if (index.more.includes(term)) return 3
      if (inOrder(index.short, term)) return 2
    }
  }
  return term.length >= 2 && (inOrder(name, term) || inOrder(other, term)) ? 1 : 0
}

// Higher priority breaks ties within the same match quality. Keep source order for ties
// and retain distinct entries with the same label.
export function rankCosts(options, query, limit = 8) {
  if (!(limit > 0)) return []
  const terms = normalize(query).split(/\s+/).filter(Boolean)
  const hits = []
  for (const option of options) {
    if (!option?.label) continue
    let quality = 0
    if (terms.length) {
      const index = indexOfOption(option)
      for (const term of terms) {
        const points = score(index, term)
        if (!points) {
          quality = 0
          break
        }
        quality += points
      }
      if (!quality) continue
    }
    const priority = Math.max(0, Math.min(100, option.priority || 0))
    hits.push({ option, rank: quality * 101 + priority })
  }
  hits.sort((a, b) => b.rank - a.rank)
  return hits.slice(0, limit).map(hit => hit.option)
}
