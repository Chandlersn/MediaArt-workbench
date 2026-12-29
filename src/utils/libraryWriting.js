// Keep the built-in form useful for existing installations without rewriting any library.
export const reviewSources = {
  manual: '自己填写',
  overview: '项目概况',
  activity: '现场执行',
  outcome: '成绩、制证与交付'
}
const defaults = {
  background: ['背景与目标', 'overview'],
  process: ['执行过程', 'activity'],
  result: ['实际结果', 'outcome']
}
export function reviewSource(libraryId, field) {
  if (field.kind !== 'textarea') return 'manual'
  if (Object.hasOwn(reviewSources, field.reviewSource)) return field.reviewSource
  const match = defaults[field.key]
  return libraryId === 'lib_reviews' && match?.[0] === field.label ? match[1] : 'manual'
}

export function writingOptions(libraryId, field) {
  const notes =
    libraryId === 'lib_reviews' && field.key === 'retrospect' && field.label === '经验与改进'
  return {
    hint: field.hint ?? (notes ? '写一两条最值得留下的经验，也可以直接粘贴会议纪要。' : ''),
    outline:
      field.outline ?? (notes ? '值得保留的做法\n\n遇到的问题及原因\n\n下次行动、负责人和时间' : '')
  }
}

// Project facts are deliberately limited to the same aggregate counts as the project brief.
// Missing permissions or absent activity are not evidence of zero attendance.
export function reviewFacts(project, report) {
  const date = [project.startDate, project.endDate].filter(Boolean)
  const overview = [project.name, ...new Set(date), project.status].filter(Boolean).join(' · ')
  const metrics = []
  const activity = []
  const outcome = []
  const p = report.participation
  if (p) {
    metrics.push(
      ['报名', p.registered, '人'],
      ['到场', p.scheduled ? p.present : '—', p.scheduled ? '人次' : '']
    )
    if (p.registered || p.scheduled) activity.push('报名 ' + p.registered + ' 人。')
    if (p.scheduled) {
      activity.push(
        '累计编排 ' +
          p.scheduled +
          ' 人次，到场 ' +
          p.present +
          ' 人次，缺席 ' +
          p.absent +
          ' 人次，待确认 ' +
          p.pending +
          ' 人次。'
      )
      for (const stage of p.stages || []) {
        if (!stage.scheduled) continue
        activity.push(
          [
            stage.name || '未填阶段',
            '到场 ' + stage.present + ' / 编排 ' + stage.scheduled + ' 人次'
          ].join(' · ')
        )
      }
    }
    if (p.scored || p.advanced)
      outcome.push('已记分 ' + p.scored + ' 人次，晋级 ' + p.advanced + ' 人次。')
  }
  const c = report.certificates
  if (c) {
    metrics.push(['有效证书', c.active, '份'], ['已签收', c.received, '份'])
    if (c.active) {
      outcome.push('有效证书 ' + c.active + ' 份，已签收 ' + c.received + ' 份。')
      const outstanding = [
        ['待签收', c.sent],
        ['待交付', c.ready],
        ['待打包', c.unpacked]
      ]
        .filter(([, value]) => value > 0)
        .map(([key, value]) => key + ' ' + value + ' 份')
      if (outstanding.length) outcome.push(outstanding.join('，') + '。')
    }
    if (c.withdrawn) outcome.push('另有退赛记录 ' + c.withdrawn + ' 份。')
  }
  const time = report.generatedAt?.slice(0, 16).replace('T', ' ')
  return { metrics, time, overview, activity: activity.join('\n'), outcome: outcome.join('\n') }
}

// Only fill currently empty fields. Keep a copy of the exact suggestions to undo safely.
export function fillReview(library, values, facts) {
  const changes = {}
  for (const field of library.fields) {
    const text = facts[reviewSource(library.id, field)]
    if (text && !values[field.key]) changes[field.key] = text
  }
  return changes
}
