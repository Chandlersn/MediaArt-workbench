// Keys are stable on-disk directory names. Only presentation and destinations change.
export const archiveLinks = new Map(
  [
    ['01_项目资料', ['folder', '#3981ed', 'projects', '/projects', '项目管理']],
    ['02_选手档案', ['team', '#8963ce', 'players', '/players', '选手管理']],
    ['03_合作机构', ['building', '#268d85', 'organizations', '/organizations', '机构管理']],
    ['04_财务管理', ['finance', '#c47b19', 'finances', '/finance/costs', '成本核算']],
    ['05_知识资源', ['book', '#d36180', 'knowledge', '/libraries', '业务资料库']],
    ['06_系统备份', ['archive', '#577393', 'settings', '', '备份管理']],
    ['07_打印归档', ['print', '#3981ed', 'resources', '/print', '打印中心']]
  ].map(([name, [icon, color, permission, to, title]]) => [
    name,
    { icon, color, permission, to, title }
  ])
)

export const stripNumber = name => name.replace(/^\d+_(?=.)/, '')
export const parentPath = path => path.split('/').slice(0, -1).join('/')
export const playerIndex = '02_选手档案/.by-id'
export const playerFolder = path =>
  path.startsWith(playerIndex + '/') && parentPath(path) === playerIndex
export function ownerLabel(item, path) {
  const id = item?.playerId || path.split('/')[2].replace(/^id-/, '')
  return (item?.playerName || '选手档案') + ' · ' + id.slice(-8)
}
export const nextCategory = (names, title) => {
  let max = 0
  for (const name of names) {
    const n = Number(/^(\d{1,9})_/.exec(name)?.[1] || 0)
    max = Math.max(max, n)
  }
  return String(max + 1).padStart(2, '0') + '_' + title
}

const byName = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
export function sortedEntries(entries, sort, children) {
  const size = item => item.size ?? children?.get(item.path)?.size ?? 0
  const name = item => (item.playerName && playerFolder(item.path) ? item.playerName : item.name)
  return entries.slice().sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1
    if (sort === 'modified' && b.modified !== a.modified)
      return (b.modified || 0) - (a.modified || 0)
    if (sort === 'size' && size(b) !== size(a)) return size(b) - size(a)
    return byName.compare(name(a), name(b)) || byName.compare(a.path, b.path)
  })
}

export function bytes(n) {
  if (!Number.isFinite(n)) return '—'
  const i = Math.min(4, Math.floor(Math.log2(Math.max(1, n)) / 10))
  return Number((n / 1024 ** i).toFixed(1)) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i]
}

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
})
export const modifiedAt = t => (Number.isFinite(t) ? dateFormat.format(t * 1000) : '—')
export const fileIcon = name =>
  '/api/file-icon?ext=' + encodeURIComponent(/\.([^.]+)$/.exec(name)?.[1] || 'default')
