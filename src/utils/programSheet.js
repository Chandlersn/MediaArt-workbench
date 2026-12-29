import { registrationFields } from './certificateSync.js'

export const programColumns = [
  '出场号',
  '节目名称',
  '表演者',
  '艺术类别',
  '专业等级',
  '组别',
  '预计开始',
  '每位时长（分钟）',
  '选送机构',
  '指导老师',
  '舞台提示',
  '项目名称',
  '赛段',
  '场地'
]

const clean = value => (typeof value === 'string' ? value.trim() : '')

function programInfo(player, stage) {
  const { workName = '', instructor = '', groupName = '' } = registrationFields(player, stage)
  const origin = player.customFields?.registrationScope
  // Extra fields carry no stage marker. Don't borrow a later round's title or cues.
  if (
    player.stage !== stage ||
    (origin && (origin.stage !== stage || origin.projectId !== player.projectId))
  )
    return { title: workName, instructor, groupName: '', cue: '' }
  const extra = Array.isArray(player.extraFields) ? player.extraFields : []
  const get = names =>
    clean(extra.find(f => names.includes(clean(f?.name)) && clean(f?.value))?.value)
  return {
    title: workName || get(['节目名称', '节目名', '曲目', '表演曲目']),
    instructor,
    groupName,
    cue: get(['舞台提示', '舞台备注'])
  }
}

// Entries already carry the event's time and number. Filtering never reassigns a slot.
export function programRows(entries, players, run) {
  const byId = new Map(players.filter(p => p.projectId === run.projectId).map(p => [p.id, p]))
  const rows = []
  let absent = 0
  let unavailable = 0
  for (const entry of entries) {
    if (entry.attendance === 'absent') {
      absent++
      continue
    }
    const player = byId.get(entry.playerId)
    if (
      entry.changed ||
      !['pending', 'present'].includes(entry.attendance) ||
      !player ||
      (player.stage !== run.stage && !entry.advancedTo)
    ) {
      unavailable++
      continue
    }
    const { number, time, name, group, groupKey, orgName } = entry
    rows.push({
      number,
      time,
      name,
      group,
      groupKey,
      category: entry.category || '',
      level: entry.level || '',
      org: orgName || '',
      ...programInfo(player, run.stage)
    })
  }
  return { rows, absent, unavailable }
}

export function programTable(rows, run) {
  return rows.map(row => [
    row.number,
    row.title,
    row.name,
    row.category,
    row.level,
    row.groupName,
    row.time,
    run.slotMinutes,
    row.org,
    row.instructor,
    row.cue,
    run.projectName,
    run.stage,
    run.venue
  ])
}
