import { nextTick, ref, shallowRef } from 'vue'

import { certificateKeys, certificateColumns } from '../utils/certificateFields.js'

export const corrections = new Set([
  'playerName',
  'workName',
  'instructor',
  'category',
  'level',
  'groupName',
  'projectName',
  'orgName'
])
const sessionOf = row => row.sessionId || 'legacy-import'

// Only an explicit click on the ledger can go straight to the native confirmation.
// A URL, an external request, a changed roster or an uncertain range stops at review.
export function canSendDirect(request, scope, preview, hidden) {
  if (
    !request.direct ||
    request.guard ||
    !request.ready ||
    hidden ||
    preview.withdrawn.length ||
    preview.reviewGroups?.length ||
    preview.reviewResults?.length
  )
    return false
  const records = request[scope]
  if (
    !records.length ||
    records.length !== preview.rows.length ||
    preview.columns?.length !== certificateColumns.length ||
    !certificateColumns.every((label, i) => preview.columns[i] === label)
  )
    return false
  return records.every((record, index) => {
    const row = preview.rows[index]
    return (
      sessionOf(record) === request.sessionId &&
      row[1].trim() &&
      row[5].trim() &&
      !Number(record.missingWorkName || 0) &&
      !Number(record.isWithdrawn || 0) &&
      row.length === certificateKeys.length &&
      certificateKeys.every((key, i) => String(record[key] ?? '') === row[i])
    )
  })
}

export function useCertificateHandoff({
  certificates,
  activeSessionId,
  selectedList,
  filtered,
  canEditCertificates,
  updateCert,
  warning,
  toastError,
  success
}) {
  const handoff = shallowRef(null)
  const saving = ref(false)
  const editing = ref(null)
  const editDrawer = ref(null)

  function openHandoff(direct = false) {
    if (saving.value || editing.value || !activeSessionId.value) return
    // Filtered lists can shrink after a correction. Keep the original order and
    // identity for rechecks, never the contents used to generate the output.
    handoff.value = {
      sessionId: activeSessionId.value,
      filtered: filtered.value.slice(),
      selected: selectedList.value.slice(),
      direct
    }
  }
  function openEdit(record) {
    if (saving.value) return
    if (!canEditCertificates.value) return warning('当前账户没有修改证书的权限')
    editing.value = { ...record }
  }
  async function fillIssue({ number, column, scope }) {
    const current = handoff.value
    if (
      !current ||
      current.sessionId !== activeSessionId.value ||
      !corrections.has(column) ||
      !['filtered', 'selected'].includes(scope) ||
      !current[scope].some(c => c.certNumber === number)
    )
      return
    const matches = certificates.value.filter(
      c => c.certNumber === number && sessionOf(c) === current.sessionId
    )
    if (matches.length !== 1) return toastError('无法确定要补录的证书，请刷新台账后重试')
    handoff.value = { ...current, scope, direct: false }
    openEdit(matches[0])
    await nextTick()
    const input = editDrawer.value?.querySelector('[data-cert-field="' + column + '"]')
    input?.focus()
    input?.scrollIntoView?.({ block: 'nearest' })
  }
  function closeEdit() {
    if (!saving.value) editing.value = null
  }
  async function saveEdit() {
    if (!editing.value || saving.value || !canEditCertificates.value) return
    saving.value = true
    try {
      const patch = { ...editing.value }
      delete patch.certNumber
      patch.missingWorkName = patch.workName?.trim() ? 0 : 1
      patch.isWithdrawn = (patch.award || '').includes('退赛') ? 1 : 0
      const saved = await updateCert(editing.value.certNumber, patch, editing.value.sessionId)
      if (saved === null) throw new Error('证书已不存在，未保存修改')
      success('已保存')
      editing.value = null
    } catch (err) {
      toastError('保存失败：' + (err.message || err))
    } finally {
      saving.value = false
    }
  }
  return {
    handoff,
    openHandoff,
    saving,
    editing,
    editDrawer,
    openEdit,
    fillIssue,
    closeEdit,
    saveEdit
  }
}
