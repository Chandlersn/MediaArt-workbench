import { parseScore, scoreText } from './eventDay.js'

export const awardStates = {
  ready: '待生成', issued: '本场已生成', existing: '已有证书', ambiguous: '同名待核对',
  changed: '名单有变化', skip: '暂不发证', unscored: '待记分', pending: '待签到', absent: '缺席'
}

export function defaultTiers(mode) {
  const limits = mode === 'rank' ? [1, 3, 6] : [90, 80, 70]
  return ['金奖', '银奖', '铜奖'].map((name, i) => ({ name, limit: String(limits[i]) }))
}

export function displayPolicy(policy) {
  return { mode: policy.mode, round: policy.round, tiers: policy.tiers.map(t => ({
    name: t.name, limit: policy.mode === 'score' ? scoreText(t.limit) : String(t.limit)
  })) }
}

export function submitPolicy(form) {
  const names = new Set()
  let previous = form.mode === 'score' ? 10001 : 0
  const tiers = form.tiers.map(tier => {
    const name = tier.name.trim()
    if (!name || name === '退赛' || names.has(name)) throw new Error('请填写不重复的奖项名称，退赛不能作为奖项')
    names.add(name)
    const limit = form.mode === 'score' ? parseScore(tier.limit) : Number(tier.limit)
    if (form.mode === 'rank' && (!Number.isSafeInteger(limit) || limit <= previous)) {
      throw new Error('请按从小到大的顺序填写各奖项的截止名次')
    }
    if (form.mode === 'score' && (limit == null || limit >= previous)) {
      throw new Error('最低分需从高到低排列，请输入 0 至 100 分，最多两位小数')
    }
    previous = limit
    return { name, limit }
  })
  return { mode: form.mode, round: form.round, tiers }
}

export function awardCounts(rows) {
  const counts = { ready: 0, issued: 0, existing: 0, check: 0, missing: 0, incomplete: 0, skip: 0 }
  for (const r of rows) {
    if (r.state === 'ready') {
      counts.ready++
      if (!r.workName) counts.missing++
    } else if (r.state === 'issued') counts.issued++
    else if (r.state === 'existing') counts.existing++
    else if (r.state === 'skip') counts.skip++
    if (['pending', 'unscored'].includes(r.state)) counts.incomplete++
    if (r.review || ['ambiguous', 'changed'].includes(r.state)) counts.check++
  }
  return counts
}

export function matchesAward(row, filter, query) {
  if (filter === 'check') {
    if (!row.review && !['ambiguous', 'changed'].includes(row.state)) return false
  } else if (filter === 'missing') {
    if (row.state !== 'ready' || row.workName) return false
  } else if (filter && row.state !== filter) return false
  const key = query.trim().toLowerCase()
  return !key || [row.name, row.number, row.group, row.orgName, row.certNumber].some(s => s?.toLowerCase().includes(key))
}

export function awardLedger(rows) {
  return [
    ['出场号', '选手', '机构', '组别', '分数', '组内名次', '建议奖项', '证书奖项', '状态', '证书编号', '作品', '指导老师', '复核'],
    ...rows.map(r => [
      r.number, r.name, r.orgName, r.group, r.score == null ? '' : r.score / 100, r.rank ?? '', r.suggested,
      r.award, awardStates[r.state], r.certNumber, r.workName, r.instructor, r.review ? '生成后有变化' : ''
    ])
  ]
}

export async function exportAwards(run, report) {
  const { utils, writeFile } = await import('xlsx')
  const book = utils.book_new()
  const sheet = utils.aoa_to_sheet(awardLedger(report.rows))
  sheet['!cols'] = [10, 16, 22, 22, 10, 12, 15, 15, 16, 32, 25, 18, 20].map(wch => ({ wch }))
  sheet['!autofilter'] = { ref: sheet['!ref'] }
  utils.book_append_sheet(book, sheet, '评奖核对表')
  const policy = report.policy
  const tiers = [['项目', run.projectName], ['赛段', run.stage], ['证书阶段', policy.round],
    ['奖项', policy.mode === 'rank' ? '组内截止名次' : '最低分'],
    ...policy.tiers.map(t => [t.name, policy.mode === 'rank' ? t.limit : t.limit / 100])]
  const ruleSheet = utils.aoa_to_sheet(tiers)
  ruleSheet['!cols'] = [{ wch: 20 }, { wch: 32 }]
  utils.book_append_sheet(book, ruleSheet, '评奖规则')
  const file = (run.projectName + '-' + run.stage).replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)
  writeFile(book, file + '-评奖核对表.xlsx')
}
