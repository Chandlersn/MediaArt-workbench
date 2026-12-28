import { computed, shallowRef } from 'vue'
import { indexPrintReferences, printReferenceKey } from '../utils/printReferences.js'

// Optional history and field coverage never determine whether printing is allowed.
export function useCertificatePrintHistory({ certificates, fetchFieldCatalog, fetchPrintLogs }) {
  let catalogVersion = 0
  let historyVersion = 0
  const fieldCatalog = shallowRef([])
  const printLogIndex = shallowRef({})

  const loadFieldCatalog = async () => {
    const version = ++catalogVersion
    try {
      const res = await fetchFieldCatalog()
      if (version === catalogVersion && res.success) fieldCatalog.value = res.fields || []
    } catch { /* 完整度概览失败不阻断页面 */ }
  }

  const incompleteFields = computed(() => {
    const total = certificates.value.length
    if (!total) return []
    return fieldCatalog.value
      .map(f => {
        let missing = 0
        for (const c of certificates.value) {
          const v = c[f.column] ?? c[f.dbColumn]
          if (v === null || v === undefined || String(v).trim() === '') missing++
        }
        return { ...f, total, missing }
      })
      .filter(f => f.missing > 0)
  })

  const loadPrintIndex = async () => {
    const version = ++historyVersion
    try {
      const res = await fetchPrintLogs('certificate')
      if (version !== historyVersion) return
      printLogIndex.value = indexPrintReferences((res.success && res.logs) || [])
    } catch { /* 打印历史失败不阻断页面 */ }
  }

  const printHist = (c) => printLogIndex.value[printReferenceKey({ certNumber: c.certNumber, sessionId: c.sessionId || '' })]
  const legacyPrintHist = (c) => printLogIndex.value[printReferenceKey(c.certNumber)]

  return { loadFieldCatalog, incompleteFields, loadPrintIndex, printHist, legacyPrintHist }
}
