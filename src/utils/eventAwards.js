import { parseScore, scoreText } from './eventDay.js'
import { certificateColumns, certificateKeys, certificateWidths, excelLiteral } from './certificateFields.js'

export const awardFields = ['groupName', 'category', 'level', 'workName', 'instructor'].map(key => ({
  key, label: certificateColumns[certificateKeys.indexOf(key)]
}))

export const canIssue = row => row.state === 'ready' || row.state === 'skip'

export function certificateRound(row, policy) {
  return row.sessionId ? (row.certRound ?? '') : policy.round
}

export const awardStates = {
  ready: '待生成', issued: '本场已生成', existing: '已有证书', ambiguous: '同名待核对',
  changed: '名单有变化', skip: '暂不发证', unscored: '待记分', pending: '待签到', absent: '缺席'
}

export function defaultTiers(mode) {
  const limits = mode === 'rank' ? [1, 3, 6] : [90, 80, 70]
  return ['金奖', '银奖', '铜奖'].map((name, i) => ({ name, limit: String(limits[i]) }))
}

// Switching between scores and ranks changes thresholds only. A manual choice
// follows the same named tier, including custom names and additional tiers.
export function switchAwardMode(form, mode, limits) {
  limits[form.mode] = form.tiers.map(t => t.limit)
  const defaults = defaultTiers(mode)
  form.tiers.forEach((t, index) => {
    t.limit = limits[mode]?.[index] ?? defaults[index]?.limit ?? ''
  })
  form.mode = mode
}

export function removeAwardTier(form, index, limits, edits) {
  form.tiers.splice(index, 1)
  for (const values of Object.values(limits)) values.splice(index, 1)
  let affected = 0
  for (const item of edits.values()) {
    const chosen = Number(item.award)
    if (chosen === index) {
      item.award = 'skip'
      affected++
    } else if (chosen > index) item.award = String(chosen - 1)
  }
  return affected
}

// An absent key retains the registered value, an explicit empty string clears
// it. Only an explicit null award releases a hold from an earlier batch.
export function awardOverrides(edits, policy) {
  const overrides = {}
  for (const [id, edit] of edits) {
    const row = {}
    for (const { key } of awardFields) {
      if (Object.hasOwn(edit, key)) row[key] = edit[key].trim()
    }
    if (edit.award === 'auto') row.award = null
    else if (edit.award === 'skip') row.award = ''
    else if (edit.award != null) {
      const tier = policy.tiers[Number(edit.award)]
      if (!tier) throw new Error('手动指定的奖项已移除，请重新核对')
      row.award = tier.name
    }
    overrides[id] = row
  }
  return overrides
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
    const text = String(tier.limit).normalize('NFKC').trim()
    const limit = form.mode === 'score' ? parseScore(text) : Number(text)
    if (form.mode === 'rank' && (!/^\d+$/.test(text) || limit > 1000000 || limit <= previous)) {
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
  return !key || [row.name, row.number, row.rankCategory, row.rankLevel, row.orgName, row.certNumber, row.groupName,
    row.playerName, row.certOrgName, row.category, row.level, row.workName, row.instructor, row.award, row.projectName]
    .some(s => s?.toLowerCase().includes(key))
}

export function awardLedger(rows, policy = {}) {
  return [
    ['出场号', '现场艺术类别', '现场专业等级', '分数', '组内名次', '建议奖项', '状态', '复核', ...certificateColumns],
    ...rows.map(r => [
      r.number, r.rankCategory, r.rankLevel, r.score == null ? '' : r.score / 100, r.rank ?? '', r.suggested,
      awardStates[r.state], r.review ? '生成后有变化' : '',
      ...certificateKeys.map(key => key === 'playerName' ? (r.playerName ?? r.name)
        : key === 'orgName' ? (r.certOrgName ?? r.orgName ?? '')
        : key === 'certRound' ? certificateRound(r, policy) : r[key] ?? '')
    ])
  ]
}

export async function exportAwards(run, report) {
  const { utils, writeFile } = await import('xlsx')
  const book = utils.book_new()
  const ledger = awardLedger(report.rows, report.policy)
  const sheet = utils.aoa_to_sheet(ledger.map(row => row.map(excelLiteral)))
  sheet['!cols'] = [...[10, 18, 18, 10, 12, 18, 18, 20].map(wch => ({ wch })), ...certificateWidths]
  sheet['!autofilter'] = { ref: sheet['!ref'] }
  utils.book_append_sheet(book, sheet, '评奖核对表')
  const policy = report.policy
  const tiers = [['项目', run.projectName], ['赛段', run.stage], ['证书阶段', policy.round],
    ['奖项', policy.mode === 'rank' ? '组内截止名次' : '最低分'],
    ...policy.tiers.map(t => [t.name, policy.mode === 'rank' ? t.limit : t.limit / 100])]
  const ruleSheet = utils.aoa_to_sheet(tiers.map(row => row.map(excelLiteral)))
  ruleSheet['!cols'] = [{ wch: 20 }, { wch: 32 }]
  utils.book_append_sheet(book, ruleSheet, '评奖规则')
  const file = (`${run.projectName}-${run.stage}`).replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)
  writeFile(book, `${file}-评奖核对表.xlsx`)
}
