import { certificateKeys, certificateColumns, excelLiteral } from './certificateFields.js'

export const deliveryStates = { sent: '待签收', received: '已签收', cancelled: '已作废' }
export const packStates = { waiting: '待打包', ready: '已打包', delivered: '已交付', missing: '缺收件机构', withdrawn: '退赛' }

export function packState(row) {
  if (row.deliveryId) return 'delivered'
  if (row.withdrawn) return 'withdrawn'
  if (!row.receivingOrg) return 'missing'
  return row.packed ? 'ready' : 'waiting'
}

const counts = () => ({ waiting: 0, ready: 0, delivered: 0, missing: 0, withdrawn: 0 })

// 索引只在切换批次和刷新时重建，扫码后只更新当前行和两组计数。
export function packingBoard(rows) {
  const groups = new Map()
  const byNumber = new Map()
  const total = counts()
  for (const row of rows) {
    const name = row.receivingOrg
    if (!groups.has(name)) groups.set(name, { name, rows: [], ...counts() })
    const group = groups.get(name)
    const state = packState(row)
    group.rows.push(row)
    group[state]++
    total[state]++
    byNumber.set(row.certNumber, byNumber.has(row.certNumber) ? null : row)
  }
  return { groups, byNumber, total }
}

// A project task must never silently fall back to the latest batch or all projects.
export function packingTask({ task, projectId, sessionId, pending }) {
  if (pending === '1' || !['waiting', 'ready'].includes(task)) return ''
  if (![projectId, sessionId].every(id => typeof id === 'string' && id.trim())) {
    throw new Error('交付待办缺少项目或批次，请返回项目待办重新选择。')
  }
  return task
}

export function packingGroups(board) {
  return [...board.groups.values()].sort((a, b) =>
    Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, 'zh-CN'))
}

// Walk the stable order even when the current organization just left the filtered list.
export function nextPackingOrg(groups, task, current) {
  if (!task) return (groups.find(g => g.waiting || g.ready) || groups[0])?.name
  const start = groups.findIndex(g => g.name === current)
  for (let i = 1; i <= groups.length; i++) {
    const group = groups[(start + i) % groups.length]
    if (group.name !== current && group[task] > 0) return group.name
  }
}

export function scanCertificate(board, org, number) {
  const row = board.byNumber.get(number.trim())
  if (!row) throw new Error('当前批次找不到唯一匹配的证书号')
  if (row.deliveryId) throw new Error('已有交付记录，请勿重复装入')
  if (row.withdrawn) throw new Error('选手已退赛，请单独存放')
  if (!row.receivingOrg) throw new Error('请先在证书管理中补充收件机构')
  if (row.receivingOrg !== org) throw new Error('机构不符，应放入「' + row.receivingOrg + '」')
  if (row.packed) throw new Error('本证书已打包，请勿重复装入')
  return row
}

export function applyPacked(board, row, saved) {
  const before = packState(row)
  const after = packState(saved)
  if (row.certNumber !== saved.certNumber || row.receivingOrg !== saved.receivingOrg ||
      !['waiting', 'ready'].includes(before) || !['waiting', 'ready'].includes(after)) {
    throw new Error('证书信息有变化，请刷新核对')
  }
  for (const target of [board.total, board.groups.get(row.receivingOrg)]) {
    target[before]--
    target[after]++
  }
  Object.assign(row, saved)
  if (!saved.resultReview) delete row.resultReview
}

function scanIssue(row, original, org) {
  if (!original || !row) return '批次内找不到唯一匹配的证书号'
  if (row.withdrawn) return '已退赛'
  if (row.deliveryId) return '已有交付记录'
  if (row.receivingOrg !== org || original.receivingOrg !== org) return '收件机构不符'
  if (row.resultReview !== original.resultReview) return '制证后的现场记录有变化'
  if (certificateKeys.some(key => row[key] !== original[key])) return '证书内容有变化'
  return ''
}

// After a lost response, compare the batch again before offering to replay pending scans.
export function reconcileScans(board, interrupted) {
  const done = [], retry = [], issues = [...(interrupted.issues || [])]
  const seen = new Set()
  for (const item of interrupted.items) {
    const { code, packed, original } = item
    const row = board.byNumber.get(code)
    const reason = seen.has(code) ? '重复扫码' : scanIssue(row, original, interrupted.org)
    if (reason) {
      issues.push({ code, reason })
    } else if (row.packed === packed) {
      done.push(code)
    } else if (row.version && row.version === original.version) {
      retry.push(item)
    } else {
      issues.push({ code, reason: '台账版本有变化' })
    }
    seen.add(code)
  }
  return { done, retry, check: issues.map(i => i.code), issues }
}

export function matchesDelivery(record, status, query) {
  if (status === 'changed' ? !record.manifest.some(c => c.changed) : status && record.status !== status) return false
  const key = query.trim().toLowerCase()
  const matches = text => text?.toLowerCase().includes(key)
  return !key || [record.receivingOrg, record.carrier, record.tracking, record.contact].some(matches) ||
    record.manifest.some(c => matches(c.certNumber) || matches(c.playerName))
}

export function localTime(value) {
  return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : ''
}

const labels = new Map(certificateKeys.map((key, i) => [key, certificateColumns[i]]))
labels.set('receivingOrg', '收件机构')
export const fieldLabel = key => labels.get(key) || key
export const unrecordedFields = row => certificateKeys.filter(key => !Object.hasOwn(row, key))

export function deliveryDifferences(row, org) {
  const lines = [...(row.issues || [])]
  for (const [key, current] of Object.entries(row.differences || {})) {
    if (!labels.has(key)) continue
    const original = key === 'receivingOrg' ? org : row[key]
    lines.push(fieldLabel(key) + '　' + (original || '空白') + ' → ' + (current || '空白'))
  }
  return lines
}

const extra = ['groupName', 'category', 'level', 'projectName', 'instructor']

export function deliverySheets(session, rows, records) {
  const current = [['批次', '收件机构', '证书编号', '姓名', '奖项', '作品', '选送机构', '打包状态',
    '赛段', ...extra.map(fieldLabel), '现场复核']]
  for (const c of rows) {
    current.push([session.name, c.receivingOrg, c.certNumber, c.playerName, c.award, c.workName,
      c.orgName, packStates[packState(c)], c.certRound, ...extra.map(key => c[key]), c.resultReview ? '制证后有变化' : ''])
  }
  const history = [['交付单号', '交付批次', '收件机构', '方式', '状态', '份数', '快递公司', '运单号',
    '收件人或领取人', '交付时间', '签收时间', '作废时间', '登记人', '备注']]
  const detail = [['交付单号', '收件机构', '状态', '证书编号', '姓名', '奖项', '阶段', '作品', '选送机构', '与当前台账核对',
    ...extra.map(fieldLabel), '差异（交付时 → 当前）', '交付时复核']]
  for (const r of records) {
    const state = deliveryStates[r.status]
    history.push([r.id, r.sessionName, r.receivingOrg, r.method === 'pickup' ? '自取' : '快递', state,
      r.manifest.length, r.carrier, r.tracking, r.contact, localTime(r.sentAt), localTime(r.receivedAt),
      localTime(r.cancelledAt), r.actor, r.note])
    for (const c of r.manifest) {
      const limited = unrecordedFields(c).length > 0
      const check = r.status === 'cancelled' ? '已作废' : c.changed ? '台账有变化' : limited ? '仅已留存字段一致' : '一致'
      detail.push([r.id, r.receivingOrg, state, c.certNumber, c.playerName, c.award, c.certRound,
        c.workName, c.orgName, check, ...extra.map(key => c[key] ?? '未留存'),
        deliveryDifferences(c, r.receivingOrg).join('\n'), c.reviewedResult ? '已核对原证' : ''])
    }
  }
  return [
    ['打包进度', current, [30, 24, 28, 14, 16, 26, 22, 16, 16, 18, 20, 18, 36, 20, 20]],
    ['交付记录', history, [36, 30, 24, 10, 12, 10, 18, 25, 18, 23, 23, 23, 14, 36]],
    ['交付明细', detail, [36, 24, 12, 28, 14, 16, 16, 26, 22, 22, 18, 20, 18, 36, 20, 46, 18]]
  ]
}

export async function exportDelivery(session, rows, records) {
  const { utils, writeFile } = await import('xlsx')
  const book = utils.book_new()
  for (const [name, data, widths] of deliverySheets(session, rows, records)) {
    const sheet = utils.aoa_to_sheet(data.map(row => row.map(excelLiteral)))
    sheet['!cols'] = widths.map(wch => ({ wch }))
    sheet['!autofilter'] = { ref: sheet['!ref'] }
    utils.book_append_sheet(book, sheet, name)
  }
  writeFile(book, session.name.replace(/[\\/:*?"<>|]/g, '_').slice(0, 90) + '-证书交付.xlsx')
}
