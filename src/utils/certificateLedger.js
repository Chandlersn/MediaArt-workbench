export const ROUND_ORDER = ['省级展演', '全国展演']

/**
 * 导入只建一次索引。选手可按登记的机构名或 orgId 对应的现名匹配，
 * 两者冲突时均保留原列表里最早匹配的选手，与逐行 find 的顺序一致。
 */
export function linkCertificateRows(rows, players, organizations, projectId, importId) {
  const orgsByName = new Map()
  const orgsById = new Map()
  for (const org of organizations) {
    if (!orgsByName.has(org.name)) orgsByName.set(org.name, org)
    if (!orgsById.has(org.id)) orgsById.set(org.id, org)
  }

  const playersByName = new Map()
  for (const player of players) {
    let byOrg = playersByName.get(player.name)
    if (!byOrg) {
      byOrg = new Map()
      playersByName.set(player.name, byOrg)
    }
    const currentName = orgsById.get(player.orgId)?.name
    if (!byOrg.has(player.orgName)) byOrg.set(player.orgName, player)
    if (!byOrg.has(currentName)) byOrg.set(currentName, player)
  }

  return rows.map(row => {
    const org = orgsByName.get(row.orgName)
    const player = playersByName.get(row.playerName)?.get(row.orgName)
    return { ...row, projectId, orgId: org ? org.id : '', playerId: player ? player.id : '', importId }
  })
}
