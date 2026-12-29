// A player can move between projects. An old certificate remains with the
// original project, even when the new project uses the same stage name.
export function indexCertificates(rows, round) {
  const byPlayer = new Map()
  rows.forEach((row, index) => {
    if (!row.playerId || (row.certRound && row.certRound !== round)) return
    if (!byPlayer.has(row.playerId)) byPlayer.set(row.playerId, [])
    byPlayer.get(row.playerId).push(index)
  })
  return player => {
    if (!player.id) return { reason: '选手缺少编号' }
    const candidates = (byPlayer.get(player.id) || []).filter(index => {
      const row = rows[index]
      return !player.projectId || !row.projectId || row.projectId === player.projectId
    })
    if (!candidates.length) return {}
    if (candidates.length > 1) return { reason: '有多份可能匹配的证书' }
    const index = candidates[0]
    if (!player.projectId || !rows[index].projectId) return { reason: '缺少项目归属' }
    if (!rows[index].certRound) return { reason: '历史证书缺少阶段' }
    return { index }
  }
}

// Use the saved registration scope just as event_awards._registration_defaults
// does. Older entries have only their current project and stage to compare.
export function registrationFields(player, round, existing = {}) {
  const fields = player.customFields
  if (!fields || !player.projectId) return {}
  // Awards prefill these at review time, when reviewers can intentionally clear them.
  if (existing.importId?.startsWith('event:')) return {}
  const scope = fields.registrationScope
  const matches =
    scope == null
      ? player.stage === round
      : scope.projectId === player.projectId && scope.stage === round
  if (!matches) return {}
  const patch = {}
  for (const name of ['workName', 'instructor']) {
    if (existing[name]?.trim() || typeof fields[name] !== 'string') continue
    const value = fields[name].trim()
    if (value && Array.from(value).length <= 200) patch[name] = value
  }
  if (patch.workName) patch.missingWorkName = 0
  return patch
}
