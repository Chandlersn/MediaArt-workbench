import { computed, ref, shallowRef, watch } from 'vue'
import { ROUND_ORDER } from '../utils/certificateLedger.js'
import { printReferenceKey } from '../utils/printReferences.js'

const AWARD_BASE = ['特金奖', '金奖', '银奖', '铜奖', '退赛']
const certKey = c => printReferenceKey({ certNumber: c.certNumber, sessionId: c.sessionId || '' })

// The route owner passes the query in explicitly. Filtering and row selection
// neither navigate nor write to the store.
export function useCertificateLedger({ visibleCertificates, activeSessionId, projectOptions }) {
  const query = shallowRef({})
  const filterAward = ref('')
  const filterRound = ref('')
  const filterPacked = ref('')
  const keyword = ref('')

  const ctxOrgId = ref('')
  const ctxOrgName = ref('')
  const ctxProjectId = ref('')
  const ctxMissing = ref(false)

  const currentPage = ref(1)
  const pageSize = ref(50)

  const setQuery = (q = {}) => {
    query.value = q
    ctxOrgId.value = String(q.orgId || '')
    ctxOrgName.value = String(q.orgName || '')
    ctxProjectId.value = String(q.projectId || '')
    ctxMissing.value = q.missingWorkName === '1'
    filterAward.value = String(q.award || '')
    filterRound.value = String(q.round || '')
    filterPacked.value = String(q.packed || '')
    keyword.value = String(q.certNumber || q.keyword || '')
    currentPage.value = 1
  }
  const clearScope = () => {
    ctxOrgId.value = ctxOrgName.value = ctxProjectId.value = ''
    ctxMissing.value = false
    currentPage.value = 1
  }

  const awardOptionsAll = ref(AWARD_BASE.slice())
  const roundOptionsAll = ref(ROUND_ORDER.slice())

  const awardOptions = computed(() => {
    const set = new Set(visibleCertificates.value.map(c => c.award).filter(Boolean))
    const list = AWARD_BASE.filter(a => set.has(a)).concat([...set].filter(a => !AWARD_BASE.includes(a)))
    // 奖项为空的证书在分组里叫「未分类」，下拉也要能选到
    return visibleCertificates.value.some(c => !c.award) ? list.concat(['未分类']) : list
  })
  const roundOptions = computed(() => {
    const set = new Set(visibleCertificates.value.map(c => c.certRound).filter(Boolean))
    return [...new Set([...ROUND_ORDER.filter(r => set.has(r)), ...[...set].filter(r => !ROUND_ORDER.includes(r))])]
  })

  // 上下文是否生效 + 提示条文案
  const ctxActive = computed(() => !!(ctxOrgId.value || ctxOrgName.value || ctxProjectId.value))
  const ctxLabel = computed(() => {
    if (ctxProjectId.value) {
      const p = projectOptions.value.find(x => x.id === ctxProjectId.value)
      return `项目「${p?.name || ctxProjectId.value}」`
    }
    if (ctxOrgName.value || ctxOrgId.value) return `机构「${ctxOrgName.value || ctxOrgId.value}」`
    return ''
  })

  const reportIssue = computed(() => ctxProjectId.value && ['org', 'work'].includes(query.value.reportIssue)
    ? query.value.reportIssue : '')
  const ledgerFilter = computed(() => ({
    award: filterAward.value,
    certRound: filterRound.value,
    packed: filterPacked.value,
    orgId: ctxOrgId.value,
    orgName: ctxOrgName.value,
    projectId: ctxProjectId.value,
    reportIssue: reportIssue.value,
    missingWorkName: ctxMissing.value
  }))

  // 先限定批次和结构化条件，连续输入关键词时复用候选列表和检索文本。
  const candidates = computed(() => {
    const criteria = ledgerFilter.value
    if (!Object.values(criteria).some(Boolean)) return visibleCertificates.value
    const { orgId, orgName, projectId, missingWorkName, award, certRound, packed } = criteria
    return visibleCertificates.value.filter(c => {
      // 机构按 id / 名称任一命中（与详情页统计口径一致）。
      if ((orgId || orgName) && !((orgId && c.orgId === orgId) || (orgName && c.orgName === orgName))) return false
      if (projectId && c.projectId !== projectId) return false
      if (criteria.reportIssue) {
        if (Number(c.isWithdrawn || 0) || (c.award || '').includes('退赛')) return false
        if (criteria.reportIssue === 'org' && (c.receivingOrg || c.orgName || '').trim()) return false
        if (criteria.reportIssue === 'work' && !Number(c.missingWorkName)) return false
      }
      if (missingWorkName && !c.missingWorkName) return false
      if (award && (c.award || '未分类') !== award) return false
      if (certRound && c.certRound !== certRound) return false
      return !packed || (c.packed || '待核对') === packed
    })
  })
  const searchText = computed(() => candidates.value.map(c =>
    [c.playerName, c.orgName, c.receivingOrg, c.workName, c.certNumber, c.instructor].join(' ').toLowerCase()
  ))
  const filtered = computed(() => {
    if (query.value.certNumber && query.value.certNumber === keyword.value &&
        query.value.sessionId === activeSessionId.value) {
      return candidates.value.filter(c => c.certNumber === keyword.value)
    }
    const kw = keyword.value.trim().toLowerCase()
    if (!kw) return candidates.value
    const text = searchText.value
    return candidates.value.filter((_, index) => text[index].includes(kw))
  })

  const pagedRows = computed(() => {
    const start = (currentPage.value - 1) * pageSize.value
    return filtered.value.slice(start, start + pageSize.value)
  })

  const onPageSizeChange = (size) => {
    pageSize.value = size
    currentPage.value = 1
  }

  watch(filtered, rows => {
    if (currentPage.value > Math.max(1, Math.ceil(rows.length / pageSize.value))) currentPage.value = 1
  })
  return {
    filterAward, filterRound, filterPacked, keyword, ctxProjectId, ctxMissing, ctxActive, ctxLabel, reportIssue,
    awardOptions, roundOptions, awardOptionsAll, roundOptionsAll, currentPage, pageSize, pagedRows,
    onPageSizeChange, setQuery, clearScope, candidates, filtered
  }
}

// Selection is shared by printing, editing, export and handoff. Counts and
// operations are limited to the active batch, with records in ledger order.
export function useCertificateSelection(visibleCertificates, pagedRows) {
  const selectedKeys = ref(new Set())
  const toggleSelect = (c) => {
    const key = certKey(c)
    if (!selectedKeys.value.delete(key)) selectedKeys.value.add(key)
  }
  const toggleSelectPage = () => {
    const all = allPagedSelected.value
    pagedRows.value.forEach(c => all ? selectedKeys.value.delete(certKey(c)) : selectedKeys.value.add(certKey(c)))
  }
  const allPagedSelected = computed(() =>
    pagedRows.value.length > 0 && pagedRows.value.every(c => selectedKeys.value.has(certKey(c))))
  // 计数仅查当前批次的勾选，保留其他批次的勾选状态。执行批量操作时才按原顺序取全行。
  const visibleKeyCounts = computed(() => {
    const counts = new Map()
    for (const c of visibleCertificates.value) {
      const key = certKey(c)
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    return counts
  })
  const selectedCount = computed(() => {
    if (!selectedKeys.value.size) return 0
    const counts = visibleKeyCounts.value
    let count = 0
    for (const key of selectedKeys.value) count += counts.get(key) || 0
    return count
  })
  const selectedList = computed(() => visibleCertificates.value.filter(c => selectedKeys.value.has(certKey(c))))
  return { certKey, selectedKeys, selectedCount, selectedList, toggleSelect, toggleSelectPage, allPagedSelected }
}
