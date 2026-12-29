export const ROUND_ORDER = ['省级展演', '全国展演']

// Keep the original twelve columns (including 序号) in place for older workbooks.
export const DETAIL_COLUMNS = [
  ['certRound', '赛事阶段'],
  ['certNumber', '证书编号'],
  ['playerName', '选手姓名'],
  ['groupName', '组别'],
  ['award', '奖项'],
  ['workName', '作品名称'],
  ['instructor', '指导老师'],
  ['orgName', '选送机构（校区）'],
  ['language', '语种'],
  ['promotion', '晋级情况'],
  ['packed', '打包核对'],
  ['category', '艺术类别'],
  ['level', '专业等级'],
  ['projectName', '项目名称']
]

/**
 * 导入只建一次索引。选手可按登记的机构名或 orgId 对应的现名匹配，
 * 优先匹配指定项目，其次兼容没有项目的旧档案。同一范围内保留最早匹配。
 */
export function linkCertificateRows(rows, players, organizations, projectId, importId, projects = []) {
  const projectName = projectId ? projects.find(p => p.id === projectId)?.name || '' : ''
  const orgsByName = new Map()
  const orgsById = new Map()
  for (const org of organizations) {
    if (!orgsByName.has(org.name)) orgsByName.set(org.name, org)
    if (!orgsById.has(org.id)) orgsById.set(org.id, org)
  }

  const playersByName = new Map()
  for (const player of players) {
    if (projectId && player.projectId && player.projectId !== projectId) continue
    let byOrg = playersByName.get(player.name)
    if (!byOrg) {
      byOrg = new Map()
      playersByName.set(player.name, byOrg)
    }
    const currentName = orgsById.get(player.orgId)?.name
    for (const name of [player.orgName, currentName]) {
      const prior = byOrg.get(name)
      if (!prior || (projectId && !prior.projectId && player.projectId)) byOrg.set(name, player)
    }
  }

  return rows.map(row => {
    const org = orgsByName.get(row.orgName)
    const player = playersByName.get(row.playerName)?.get(row.orgName)
    return {
      ...row,
      projectId,
      projectName: row.projectName || projectName,
      orgId: org ? org.id : '',
      playerId: player ? player.id : '',
      importId
    }
  })
}
