const categories = [
  [/^(jpe?g|png|webp|bmp|heic|tiff?)$/, /照片|证件照|头像|形象照|生活照/],
  [/^(mp3|m4a|wav|flac|aac|ogg)$/, /伴奏|音频|录音|音乐/],
  [/^(mp4|mov|avi|mkv|webm|wmv|m4v)$/, /视频|录像/]
]
export const accepted = '.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.jpg,.jpeg,.png,.gif,.webp,.heic,.bmp,.tif,.tiff,.mp3,.wav,.m4a,.flac,.aac,.ogg,.mp4,.mov,.avi,.mkv,.webm,.wmv,.m4v'
const compact = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s._\-—（）()[\]【】]/gu, '')

// Prefix tree keeps file matching independent of roster size. Every hit is retained,
// including substrings and namesakes, so ambiguous files always require review.
export function nameMatcher(players) {
  const root = new Map()
  for (const player of players) {
    const letters = compact(player.name)
    if (!letters) continue
    let branch = root
    for (const c of letters) {
      if (!branch.has(c)) branch.set(c, new Map())
      branch = branch.get(c)
    }
    if (!branch.has(null)) branch.set(null, [])
    branch.get(null).push(player)
  }
  return filename => {
    const letters = [...compact(filename.replace(/\.[^.]+$/, ''))]
    const hits = new Set()
    for (let start = 0; start < letters.length; start++) {
      let branch = root
      for (let i = start; i < letters.length; i++) {
        branch = branch.get(letters[i])
        if (!branch) break
        for (const player of branch.get(null) || []) hits.add(player)
      }
    }
    return [...hits]
  }
}

export function guessType(filename, types) {
  const ext = filename.split('.').pop().toLowerCase()
  const base = compact(filename.replace(/\.[^.]+$/, ''))
  const matches = types.filter(t => compact(t) && base.includes(compact(t)))
  if (matches.length) return matches.length === 1 ? matches[0] : ''
  const hint = categories.find(([pattern]) => pattern.test(ext))?.[1]
  const guesses = hint ? types.filter(t => hint.test(t)) : []
  return guesses.length === 1 ? guesses[0] : ''
}

export function groupReminders(players, orgNames, project = '', stage = '') {
  const groups = new Map()
  for (const p of players) {
    if ((project && p.projectId !== project) || (stage && p.stage !== stage)) continue
    const id = orgNames.has(p.orgId) ? p.orgId : ''
    if (!groups.has(id)) groups.set(id, {
      id, name: orgNames.get(id) || '待分配机构', total: 0, ready: 0, missing: [], unknown: [], count: 0
    })
    const g = groups.get(id)
    g.total++
    if (p.scanState !== 'scanned') g.unknown.push(p)
    else if (p.missingTypes.length) {
      g.missing.push(p)
      g.count += p.missingTypes.length
    } else g.ready++
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || b.unknown.length - a.unknown.length || a.name.localeCompare(b.name, 'zh'))
}

export function reminderText(group, contact, projectNames, deadline) {
  if (!group?.id || !group.missing.length) return ''
  const lines = group.missing.map(p => {
    const scope = [projectNames.get(p.projectId), p.stage].filter(Boolean).join(' · ')
    return p.name + (scope ? '（' + scope + '）' : '') + ' 缺 ' + p.missingTypes.join('、')
  })
  return [
    (contact || group.name + '的老师') + '，您好！',
    group.name + '还有 ' + lines.length + ' 位选手需补交 ' + group.count + ' 项资料。',
    ...lines,
    '请协助' + (deadline ? '在 ' + deadline + ' 前' : '尽快') + '补齐。如已提交，请告知我们核对。谢谢！'
  ].join('\n')
}
