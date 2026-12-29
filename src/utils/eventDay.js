export const attendanceNames = { pending: '待签到', present: '已签到', absent: '缺席' }
export const groupNames = { categoryLevel: '类别和级别', category: '类别', all: '不分组' }
const byName = new Intl.Collator('zh-CN', { numeric: true })

function groupFor(player, mode) {
  const parts = mode === 'all' ? [] : [player.category || '']
  if (mode === 'categoryLevel') parts.push(player.level || '')
  const labels = parts.map((part, i) => part || (i === 0 ? '未填类别' : '未填级别'))
  return { groupKey: JSON.stringify(parts), group: labels.join(' · ') || '全场' }
}

function distribute(players) {
  // Largest organizations occupy alternate slots first. More than half the
  // roster from a single organization can make adjacent appearances unavoidable.
  const orgs = new Map()
  for (const p of players) {
    const key = p.orgId || p
    if (!orgs.has(key)) orgs.set(key, [])
    orgs.get(key).push(p)
  }
  const result = []
  let index = 0
  for (const org of [...orgs.values()].sort((a, b) => b.length - a.length)) {
    for (const p of org) {
      if (index >= players.length) index = 1
      result[index] = p
      index += 2
    }
  }
  return result
}

export function arrange(players, grouping, mode, random = Math.random) {
  const buckets = new Map()
  for (const player of players) {
    const { groupKey: key } = groupFor(player, grouping)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(player)
  }
  const keys = [...buckets.keys()].sort(byName.compare)
  return keys.flatMap(key => {
    const bucket = buckets.get(key)
    bucket.sort((a, b) => byName.compare(a.name, b.name) || byName.compare(a.playerId, b.playerId))
    if (mode === 'spread') return distribute(bucket)
    if (mode === 'draw') {
      for (let i = bucket.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        const previous = bucket[j]
        bucket[j] = bucket[i]
        bucket[i] = previous
      }
    }
    return bucket
  })
}

export function slotTime(plan, completed) {
  if (!plan.startsAt || !plan.slotMinutes) return ''
  // Treat wall-clock times as a local calendar, without timezone conversion.
  const base = Date.parse(plan.startsAt + 'Z')
  const rests = plan.breakEvery ? Math.floor(completed / plan.breakEvery) : 0
  const value = new Date(base + (plan.slotMinutes * completed + rests * (plan.breakMinutes || 0)) * 60000)
  return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 16).replace('T', ' ') : ''
}

export function finishTime(plan, count) {
  if (!count) return ''
  const last = slotTime(plan, count - 1)
  return last ? slotTime({ ...plan, startsAt: last.replace(' ', 'T'), breakEvery: 0 }, 1) : ''
}

function scheduledSlot(player, plan, position) {
  return { ...player, ...groupFor(player, plan.groupMode), position,
    number: String(position).padStart(3, '0'), time: slotTime(plan, position - 1) }
}

export function timetable(players, plan, offset = 0) {
  return players.map((player, i) => scheduledSlot(player, plan, i + 1 + offset))
}

// The server returns entries in saved position order. Historical numbers may have gaps.
export function savedTimetable(entries, run) {
  return entries.map(entry => scheduledSlot(entry, run, entry.position))
}

export function rankings(rows) {
  const groups = new Map()
  for (const row of rows) {
    if (!groups.has(row.groupKey)) groups.set(row.groupKey, [])
    groups.get(row.groupKey).push(row)
  }
  return [...groups.values()].flatMap(group => {
    group.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.position - b.position)
    let rank = null
    return group.map((r, i) => {
      if (r.score == null) rank = null
      else if (!i || r.score !== group[i - 1].score) rank = i + 1
      return { ...r, rank }
    })
  })
}

export function eligible(r) {
  return !r.changed && !r.advancedTo && r.attendance === 'present' && r.score != null
}

export function leaders(rows, limit) {
  if (!Number.isInteger(limit) || limit < 1) return []
  return rows.filter(r => eligible(r) && r.rank && r.rank <= limit).map(r => r.id)
}

export function scoreText(value) {
  return value == null ? '' : (value / 100).toFixed(2)
}

export function parseScore(text) {
  const normalized = String(text).normalize('NFKC').trim()
  if (!normalized) return null
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(normalized)) return undefined
  const [whole, part = ''] = normalized.split('.')
  const value = Number(whole) * 100 + Number(part.padEnd(2, '0'))
  return value <= 10000 ? value : undefined
}

// Only the current schedule number can select a participant. An optional
// name column provides an extra check, and a blank never clears a score.
export function pastedScores(text, rows) {
  const positions = new Map(rows.map(r => [r.position, r]))
  const errors = []
  const items = []
  const seen = new Set()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let first = true
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].trim()) continue
    const cells = lines[i].split('\t').map(cell => cell.trim())
    const number = cells[0].normalize('NFKC')
    if (first && ['出场号', '序号', '编号'].includes(number)) { first = false; continue }
    first = false
    const row = /^\d+$/.test(number) && positions.get(Number(number))
    const score = parseScore(cells[cells.length - 1])
    let reason = ''
    if (![2, 3].includes(cells.length)) reason = '需要两列或三列，请直接复制 Excel 单元格'
    else if (!row) reason = '出场号不在本场'
    else if (seen.has(row.id)) reason = '出场号重复'
    else if (cells.length === 3 && cells[1] !== row.name) reason = '姓名和出场号不匹配'
    else if (row.changed || row.advancedTo || row.attendance !== 'present') reason = '该选手暂不可记分'
    else if (score == null) reason = '分数为空或格式有误'
    if (reason) errors.push('第 ' + (i + 1) + ' 行 · ' + reason)
    else {
      seen.add(row.id)
      items.push({ id: row.id, number: row.number, name: row.name, score })
    }
  }
  return { items, errors }
}

export function matchesEntry(row, text) {
  const key = text.trim().normalize('NFKC').toLowerCase()
  if (!key) return true
  if (/^#?\d+$/.test(key)) return Number(key.replace('#', '')) === row.position
  return [row.name, row.orgName, row.category, row.level].some(value => value?.toLowerCase().includes(key))
}

export function exportSheets(run, rows, scores) {
  const heading = [run.projectName, run.stage, run.venue, run.startsAt.replace('T', ' ')]
  const columns = ['出场号', '预计时间', '艺术类别', '专业等级', '姓名', '选送机构']
  const cells = r => [r.number, r.time, r.category || '', r.level || '', r.name, r.orgName]
  if (scores) {
    return [{ title: '成绩与晋级', data: [heading, [...columns, '签到', '分数', '组内名次', '晋级赛段', '名单核对'],
      ...rankings(rows).map(r => [...cells(r), attendanceNames[r.attendance], r.score == null ? '' : r.score / 100,
        r.rank ?? '', r.advancedTo, r.changed ? '报名信息有变化' : ''])] }]
  }
  return [
    { title: '出场表', data: [heading, columns, ...rows.map(cells)] },
    { title: '签到表', data: [heading, [...columns, '状态', '签到时间', '本人签字'],
      ...rows.map(r => [...cells(r), attendanceNames[r.attendance], r.checkedAt?.replace('T', ' ') || '', ''])] }
  ]
}

export async function exportEvent(run, rows, scores) {
  const { utils, writeFile } = await import('xlsx')
  const book = utils.book_new()
  for (const { title, data } of exportSheets(run, rows, scores)) {
    const sheet = utils.aoa_to_sheet(data)
    sheet['!cols'] = [22, 22, 18, 18, 20, 26, 14, 14, 16, 22, 22].map(wch => ({ wch }))
    sheet['!rows'] = data.map((_, i) => ({ hpt: i < 2 ? 24 : 21 }))
    sheet['!autofilter'] = { ref: 'A2:' + utils.encode_col(data[1].length - 1) + data.length }
    if (scores) {
      const scoreColumn = utils.encode_col(data[1].indexOf('分数'))
      for (let i = 3; i <= data.length; i++) if (sheet[scoreColumn + i]?.t === 'n') sheet[scoreColumn + i].z = '0.00'
    }
    utils.book_append_sheet(book, sheet, title)
  }
  const title = (run.projectName + '-' + run.stage).replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)
  writeFile(book, title + (scores ? '-成绩与晋级' : '-出场与签到') + '.xlsx')
}
