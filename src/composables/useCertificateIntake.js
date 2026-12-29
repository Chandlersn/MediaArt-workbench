import { computed, ref, shallowRef } from 'vue'
import { linkCertificateRows, ROUND_ORDER } from '../utils/certificateLedger.js'

async function readFile(file) {
  const { parseCertificateFile } = await import('../services/certificateImport.js')
  return parseCertificateFile(file)
}

// Only import and synchronization need the roster. Accept the caller's stores
// and prompts so this workflow can be tested without mounting the ledger.
export function useCertificateIntake({
  certStore, playerStore, orgStore, projectOptions, isLoaded, confirm, toastError, warning, success,
  parseFile = readFile
}) {
  const fileInput = ref(null)
  const preview = shallowRef(null)
  const importing = ref(false)
  const syncing = ref(false)
  const importProjectId = ref('')
  const showSync = ref(false)
  const syncReview = shallowRef([])
  const syncProjectId = ref('')
  const syncRound = ref(ROUND_ORDER[0])
  const matchStage = ref(false)
  const syncRows = computed(() => (playerStore.players || []).filter(p =>
    (!syncProjectId.value || p.projectId === syncProjectId.value) &&
    (!matchStage.value || p.stage === syncRound.value)))
  const syncCount = computed(() => syncRows.value.length)

  const playerCount = computed(() => (playerStore.players || []).length)

  let version = 0
  const triggerFile = () => fileInput.value?.click()
  const cancelImport = () => {
    version++
    preview.value = null
    if (fileInput.value) fileInput.value.value = ''
  }

  const importFile = async file => {
    if (!file || importing.value) return
    const id = ++version
    preview.value = null
    try {
      const { preview: summary, rows, meta } = await parseFile(file)
      if (id === version) preview.value = { ...summary, fileName: file.name, _rows: rows, _meta: meta }
    } catch (err) {
      if (id === version) toastError('解析文件失败：' + (err.message || err))
    }
  }
  const onFileChange = (e) => importFile(e.target.files && e.target.files[0])

  // ---- 拖拽导入：把 Excel 拖到页面任意处即可导入台账 ----
  // 台账是本页的主体操作，用户从资源管理器直接拖文件进来最省事。
  const isFileDragOver = ref(false)
  let dragDepth = 0

  const isExcelFile = (name) => /\.(xlsx|xls)$/i.test(name || '')

  const onPageDragEnter = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return
    dragDepth += 1
    isFileDragOver.value = true
  }

  const onPageDragOver = (e) => {
    if (e.dataTransfer?.types?.includes('Files')) isFileDragOver.value = true
  }

  const onPageDragLeave = () => {
    dragDepth -= 1
    if (dragDepth <= 0) {
      dragDepth = 0
      isFileDragOver.value = false
    }
  }

  const onPageDrop = (e) => {
    dragDepth = 0
    isFileDragOver.value = false
    const file = e.dataTransfer?.files?.[0]
    if (!file) return
    if (!isExcelFile(file.name)) {
      toastError('只支持 Excel 文件（.xlsx / .xls）')
      return
    }
    importFile(file)
  }

  // 查看、筛选和打印台账无需拉取选手及机构档案。导入和同步同时启动时共享同一次加载。
  const loadingRoster = ref(false)
  let rosterRequest = null
  const loadRoster = () => {
    if (rosterRequest) return rosterRequest
    loadingRoster.value = true
    rosterRequest = Promise.all([playerStore.loadPlayers(), orgStore.loadOrganizations()])
      .then(() => {
        if (!playerStore.loaded || !orgStore.loaded) throw new Error('选手或机构数据加载失败，请重试')
        if (!isLoaded('players') || !isLoaded('organizations')) {
          throw new Error('无法读取完整名单，请检查选手和机构的查看权限')
        }
      })
      .finally(() => {
        loadingRoster.value = false
        rosterRequest = null
      })
    return rosterRequest
  }

  const confirmImport = async () => {
    const draft = preview.value
    const projectId = importProjectId.value
    if (!draft || importing.value) return
    importing.value = true
    try {
      await loadRoster()
      if (preview.value !== draft || importProjectId.value !== projectId) return
      const rows = linkCertificateRows(draft._rows, playerStore.players || [], orgStore.organizations || [],
        projectId, draft._meta?.parsedAt || new Date().toISOString(), projectOptions?.value)
      const missing = id => id === '' || id == null
      const missingPlayers = rows.filter(row => missing(row.playerId)).length
      const missingOrgs = rows.filter(row => row.orgName && missing(row.orgId)).length
      if (missingPlayers || missingOrgs) {
        const reason = [!playerStore.players.length && '选手库为空', !orgStore.organizations.length && '机构库为空']
          .filter(Boolean).join('，') || '名单中没有匹配的记录'
        const agreed = await confirm({
          title: '部分证书无法关联',
          message: `${reason}。共 ${rows.length} 条证书，${missingPlayers} 条缺少选手关联，${missingOrgs} 条缺少机构关联。继续导入将保留空关联。`,
          confirmText: '继续导入', cancelText: '返回核对', type: 'warning'
        })
        if (!agreed || preview.value !== draft || importProjectId.value !== projectId) return
      }
      const count = await certStore.importCertificates(rows, { fileName: draft.fileName, projectId })
      success(`已导入 ${count} 条证书`)
      if (preview.value === draft) cancelImport()
    } catch (err) {
      toastError('导入失败：' + (err.message || err))
    } finally {
      importing.value = false
    }
  }

  /** 自动关联：由选手库生成证书 */
  const toggleSync = async () => {
    showSync.value = !showSync.value
    if (!showSync.value) return
    syncReview.value = []
    try {
      await loadRoster()
    } catch (err) {
      showSync.value = false
      toastError(err.message || '读取名单失败，请重试')
    }
  }
  const runSync = async () => {
    if (loadingRoster.value || syncing.value) return
    if (!playerStore.loaded || !orgStore.loaded) {
      toastError('选手或机构数据加载失败，请重新打开同步面板')
      return
    }
    if (playerCount.value === 0) {
      warning('选手库为空，请先在「选手」中录入参赛选手')
      return
    }
    if (!syncCount.value) return warning('当前项目和阶段下没有可同步的选手')
    syncing.value = true
    try {
      const res = await certStore.syncFromPlayers(syncRows.value, orgStore.organizations || [], {
        projects: projectOptions?.value,
        projectId: syncProjectId.value,
        certRound: syncRound.value,
        assignNumbers: true
      })
      syncReview.value = res.review || []
      if (syncReview.value.length) warning(`新增 ${res.created} 条，更新 ${res.updated} 条，另有 ${syncReview.value.length} 人需核对`)
      else if (!res.created && !res.updated) warning('所选项目没有可同步的选手，证书数据未变更')
      else success(`同步完成：新增 ${res.created} 条，更新 ${res.updated} 条${res.created ? '；新增证书位于新批次，已有证书保留原批次' : '；已显示更新所在批次'}`)
      showSync.value = false
    } catch (err) {
      toastError('同步失败：' + (err.message || err))
    } finally {
      syncing.value = false
    }
  }

  /** 导出台账 */
  const exportLedger = async (list, scopeLabel) => {
    if (!list || list.length === 0) {
      warning('没有可导出的证书数据')
      return
    }
    try {
      const projectName = importProjectId.value
        ? (projectOptions.value.find(p => p.id === importProjectId.value)?.name || '')
        : ''
      const { exportCertificateLedger } = await import('../services/certificateExport.js')
      const res = exportCertificateLedger(list, {
        titlePrefix: projectName || '证书台账',
        includeSummaries: true
      })
      success(`${scopeLabel}：已生成 ${res.sheetCount} 张工作表，共 ${res.certCount} 条证书`)
    } catch (err) {
      toastError('导出失败：' + (err.message || err))
    }
  }

  return {
    fileInput, preview, importing, syncing, importProjectId, showSync, syncReview, syncProjectId, syncRound, playerCount, matchStage, syncCount,
    triggerFile, cancelImport, onFileChange, isFileDragOver, onPageDragEnter, onPageDragOver, onPageDragLeave,
    onPageDrop, loadingRoster, confirmImport, toggleSync, runSync, exportLedger
  }
}
