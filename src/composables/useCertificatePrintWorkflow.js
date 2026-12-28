import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useCertificatePrintPreflight } from './useCertificatePrintPreflight.js'

// Print review and correction form one workflow. An edit can temporarily hide
// the review, but it never changes which records were selected for printing.
export function useCertificatePrintWorkflow({
  certificates, canEditCertificates, updateCert, certKey, selectedList, selectedKeys,
  loadTemplates, openTemplates, loadPrintIndex, validatePrint, generatePrint,
  archivePrint, openHtmlWindow, warning, toastError, success
}) {
  const saving = ref(false)
  const showPrint = ref(false)
  const printTemplates = shallowRef([])
  const printTplId = ref('')
  const printing = ref(false)
  const openingPrint = ref(false)
  const printWarnings = ref([])
  const printAttemptError = ref('')
  const printPreviewToken = ref('')
  const onPrintPreviewReady = token => { printPreviewToken.value = token }
  const printRecords = shallowRef([])
  const {
    references: printReferences, checking: checkingPrint, result: printCheck,
    error: printCheckError, checkedTemplateId, begin: beginPrintCheck,
    invalidate: invalidatePrintCheck, check: checkPrintTemplate
  } = useCertificatePrintPreflight(validatePrint)
  const printReady = computed(() => Boolean(printCheck.value?.canGenerate &&
    checkedTemplateId.value === printTplId.value && !printCheckError.value && !checkingPrint.value))
  const printIssueCount = computed(() => printCheck.value?.issueCount || 0)
  const checkPrint = () => checkPrintTemplate(printTplId.value)
  const closePrint = () => {
    if (printing.value || saving.value) return
    showPrint.value = false
    invalidatePrintCheck()
    printPreviewToken.value = ''
  }
  watch(printTplId, () => {
    printAttemptError.value = ''
    if (showPrint.value) checkPrint()
  }, { flush: 'sync' })

  const openPrint = async () => {
    if (openingPrint.value || printing.value) return
    if (!selectedList.value.length) { warning('请先勾选要打印的证书'); return }
    // 打开即固定身份；补录、筛选及当前批次变化均不改变本次范围。
    printRecords.value = selectedList.value.map(c => ({ ...c }))
    beginPrintCheck(printRecords.value)
    printWarnings.value = []
    printAttemptError.value = ''
    printPreviewToken.value = ''
    openingPrint.value = true
    try {
      printTemplates.value = (await loadTemplates() || [])
        .filter(t => (t.docType || 'certificate') === 'certificate')
      if (!printTemplates.value.length) {
        warning('还没有证书打印模板，请先到「模板管理」创建')
        openTemplates()
        return
      }
      printTplId.value = printTemplates.value[0]?.id || ''
      showPrint.value = true
      await checkPrint()
    } catch (err) {
      toastError('读取打印模板失败：' + (err.message || err))
    } finally {
      openingPrint.value = false
    }
  }

  const issueSignature = result => JSON.stringify({
    count: result?.issueCount || 0, truncated: Boolean(result?.truncated),
    issues: result?.issues || []
  })

  const runPrint = async () => {
    if (printing.value || saving.value || checkingPrint.value || !printReady.value) return
    const tpl = printTemplates.value.find(t => t.id === printTplId.value)
    if (!tpl) { warning('请选择打印模板'); return }
    const acknowledgedIssues = issueSignature(printCheck.value)
    const viewedToken = printPreviewToken.value
    const references = printReferences.value.map(reference => ({ ...reference }))
    printing.value = true
    printWarnings.value = []
    printAttemptError.value = ''
    try {
      const checked = await checkPrintTemplate(tpl.id)
      if (!checked || !checked.canGenerate) return
      if (viewedToken && checked.validationToken !== viewedToken) {
        warning('证书或模板已更新，请查看新的预览后再打印')
        return
      }
      if (checked.issueCount && issueSignature(checked) !== acknowledgedIssues) {
        warning('检查结果已更新，请确认列出的问题后再生成')
        return
      }
      const res = await generatePrint({
        templateId: tpl.id,
        certNumbers: references,
        validationToken: checked.validationToken
      })
      if (!res.success) throw new Error(res.message || '生成失败')
      printWarnings.value = res.warnings || []
      openHtmlWindow(res.html)
      // 生成即归档 + 留痕（失败不阻断打印）
      try {
        await archivePrint({
          html: res.html,
          templateId: tpl.id,
          docType: tpl.docType || 'certificate',
          title: tpl.name,
          itemCount: res.itemCount,
          refIds: references
        })
      } catch (e) { console.warn('打印留痕失败（不阻断）:', e) }
      success(`已生成 ${res.itemCount} 份证书，请在打印窗口确认后打印`)
      loadPrintIndex() // 打印历史即时更新
      showPrint.value = false
      selectedKeys.value = new Set()
    } catch (err) {
      printAttemptError.value = err.message || '生成失败'
      toastError('批量打印失败：' + (err.message || err))
      if (err.status === 409) await checkPrintTemplate(tpl.id)
    } finally {
      printing.value = false
    }
  }

  // 填写抽屉
  const editing = ref(null)
  const editDrawer = ref(null)
  const editFromPrint = ref(false)
  const editableCertFields = new Set(['playerName', 'certRound', 'groupName', 'award', 'workName', 'instructor', 'language', 'promotion', 'orgName', 'receivingOrg', 'packed'])
  const canFillPrintIssue = issue => Boolean(issue.reference && editableCertFields.has(issue.column))
  const openEdit = (c) => {
    if (saving.value || printing.value) return
    if (!canEditCertificates.value) { warning('当前账户没有修改证书的权限'); return }
    editFromPrint.value = false
    editing.value = { ...c }
  }
  const fillPrintIssue = async issue => {
    if (saving.value || printing.value || checkingPrint.value || !canFillPrintIssue(issue)) return
    if (!canEditCertificates.value) { warning('当前账户没有修改证书的权限'); return }
    const reference = issue.reference
    const record = certificates.value.find(c => String(c.certNumber) === String(reference.certNumber) &&
      (c.sessionId || 'legacy-import') === (reference.sessionId || 'legacy-import'))
    if (!record) { toastError('这份证书已不存在，请重新检查'); await checkPrint(); return }
    editFromPrint.value = true
    editing.value = { ...record }
    showPrint.value = false
    invalidatePrintCheck()
    await nextTick()
    const control = editDrawer.value?.querySelector(`[data-cert-field="${issue.column}"]`)
    const target = control?.matches('input,textarea') ? control : control?.querySelector('.custom-select-trigger')
    if (target) {
      if (!target.matches('input,textarea')) target.setAttribute('tabindex', '-1')
      target.focus()
      target.scrollIntoView?.({ block: 'nearest' })
    }
  }
  const closeEdit = async () => {
    if (saving.value) return
    editing.value = null
    if (editFromPrint.value) {
      editFromPrint.value = false
      showPrint.value = true
      await checkPrint()
    }
  }
  const saveEdit = async () => {
    if (!editing.value || saving.value || !canEditCertificates.value) return
    saving.value = true
    let returnToPrint = false
    try {
      const patch = { ...editing.value }
      delete patch.certNumber
      patch.missingWorkName = patch.workName ? 0 : 1
      patch.isWithdrawn = (patch.award || '').includes('退赛') ? 1 : 0
      patch.receivingOrg = patch.receivingOrg || patch.orgName
      const saved = await updateCert(editing.value.certNumber, patch, editing.value.sessionId)
      if (saved === null) throw new Error('证书已不存在，未保存修改')
      if (editFromPrint.value) {
        const identity = certKey(editing.value)
        printRecords.value = printRecords.value.map(c => certKey(c) === identity ? { ...editing.value } : c)
      }
      success('已保存')
      editing.value = null
      returnToPrint = editFromPrint.value
      editFromPrint.value = false
    } catch (err) {
      toastError('保存失败：' + (err.message || err))
    } finally {
      saving.value = false
    }
    if (returnToPrint) {
      showPrint.value = true
      await checkPrint()
    }
  }

  return {
    showPrint, printTemplates, printTplId, printing, openingPrint, printWarnings, printAttemptError,
    printPreviewToken, onPrintPreviewReady, printRecords, printReferences, checkingPrint, printCheck,
    printCheckError, printReady, printIssueCount, checkPrint, closePrint, openPrint, runPrint,
    saving, editing, editDrawer, editFromPrint, canFillPrintIssue, openEdit, fillPrintIssue, closeEdit, saveEdit
  }
}
