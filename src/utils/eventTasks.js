export const taskTabs = { unscored: 'scores', pending: 'attendance', changed: 'plan', unscheduled: 'plan' }
const taskNames = { unscored: '已到场待记分', pending: '待确认出勤', changed: '待核对报名', unscheduled: '待编排' }

// A default project or stage picked by the event screen is never a task target.
export function eventTask(query, project, stage, tab, entries, extra) {
  const { task } = query
  if (!project || !stage || project !== query.project || stage !== query.stage || tab !== query.tab ||
      typeof task !== 'string' || !Object.hasOwn(taskTabs, task) || taskTabs[task] !== tab) return null
  // Keep changed registrations in the report totals. The event controls require
  // a separate review before these entries can be checked in or scored.
  let rows
  if (task === 'unscheduled') rows = extra
  if (task === 'changed') rows = entries.filter(row => row.changed)
  if (task === 'pending') rows = entries.filter(row => row.attendance === 'pending')
  if (task === 'unscored') rows = entries.filter(row => row.attendance === 'present' && row.score == null)
  return { id: task, name: taskNames[task], rows, review: rows.filter(row => row.changed) }
}

// Positions stay stable even after saving removes a row from the task, and can
// have gaps. Continue after the last edit, wrapping only to fill earlier gaps.
export function nextScoreIndex(rows, position, canScore) {
  const following = rows.findIndex(r => r.position > position && canScore(r))
  return following >= 0 ? following : rows.findIndex(canScore)
}
