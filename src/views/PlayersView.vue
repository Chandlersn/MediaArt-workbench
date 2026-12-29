<template>
  <div class="players-page desk-page">
    <PageHeader title="选手" :count="loading ? undefined : totalCount">
      <template #actions>
        <button class="btn-secondary" @click="$router.push({ path: '/intake', query: {
          project: route.query.project, org: route.query.org, stage: route.query.stage
        } })"><WorkspaceIcon name="upload" :size="16" />合并报名表</button>
        <button class="btn-secondary" :disabled="loading || !!loadError" @click="showImportModal = true">
          <WorkspaceIcon name="upload" :size="16" />批量导入
        </button>
        <button class="btn-primary" @click="$router.push({ path: '/players/new', query: { project: projectFilter || undefined } })">
          <WorkspaceIcon name="plus" :size="16" />添加选手
        </button>
      </template>
    </PageHeader>

    <div v-if="loadError" role="alert">{{ loadError }} <button class="btn-secondary" @click="loadPlayers">重新加载</button></div>
    <div v-else-if="loading" role="status">{{ allPlayers.length ? '正在核对资料…' : '正在加载选手…' }}</div>
    <div id="playerMissingMaterialsAlert" class="missing-materials-alert" v-else-if="!projectFilter && missingMaterialsTotal > 0">
      <div class="alert-content">
        <WorkspaceIcon name="warning" :size="17" />
        <span class="alert-text">待完善资料人员 ({{ missingMaterialsTotal }}人)</span>
      </div>
    </div>

    <div v-if="projectFilter" class="project-filter">
      <span>项目「{{ projectNames.get(projectFilter) || projectFilter }}」{{ missingStage ? ' · 仅未填赛段' : '' }}{{ missingOrg ? ' · 仅未分配机构' : '' }}</span>
      <RouterLink to="/players">清除筛选</RouterLink>
    </div>
    <div class="filter-bar">
      <input
        v-model="searchKeyword"
        type="text"
        class="search-input"
        placeholder="搜索选手..." aria-label="搜索选手" @keydown.esc="searchKeyword = ''"
      />
      <CustomSelect aria-label="筛选类别" v-model="filterCategory" :options="categoryOptions" />
      <CustomSelect v-if="!missingStage" aria-label="筛选阶段" v-model="stageFilter">
        <option value="">全部阶段</option>
        <option v-for="stage in listedStages" :key="stage" :value="stage">{{ stage }}</option>
      </CustomSelect>
      <button v-if="canDelete" class="btn-secondary"
        @click="toggleSelectAll" :disabled="loading"
      >
        {{ isAllSelected ? '取消全选' : '全选' }}
      </button>
    </div>

    <div class="player-list">
      <div v-if="!loading && !loadError && filteredPlayers.length === 0" class="empty-state">
        {{ searchKeyword ? '没有找到匹配的选手' : '暂无选手' }}
      </div>
      <div
        v-for="player in filteredPlayers"
        :key="player.id"
        class="player-card"
        :class="{ 'missing-materials': !loading && player.missingMaterials, 'selected': selectedIds.has(player.id) }"
        @click="$router.push('/players/' + encodeURIComponent(player.id))"
      >
        <div class="player-card-header">
          <div class="player-header-left">
            <input
              v-if="canDelete" type="checkbox" :disabled="loading"
              class="card-checkbox" :aria-label="'选择 ' + player.name"
              :checked="selectedIds.has(player.id)"
              @click.stop="toggleSelect(player.id)"
            />
            <h3 class="player-name"><RouterLink :to="'/players/' + encodeURIComponent(player.id)" @click.stop>{{ player.name }}</RouterLink></h3>
          </div>
          <span :class="['player-gender', `gender-${player.gender}`]">{{ player.gender }}</span>
        </div>
        <div class="player-card-body">
          <span class="player-category">{{ player.category || '未分类' }}</span>
          <span class="player-level" v-if="player.level">{{ player.level }}</span>
          <span class="player-stage" v-if="player.stage">{{ player.stage }}</span>
        </div>
        <div class="player-card-footer">
          <span class="player-meta">
            项目：{{ getProjectName(player) }} | 机构：{{ getOrgName(player) }}
          </span>
          <span v-if="!loading && player.missingCount > 0" class="missing-badge" title="缺失资料">
            缺{{ player.missingCount }}项
          </span>
        </div>
      </div>
    </div>

    <Pagination
      :total-items="totalCount"
      :page-size="pageSize"
      :current-page="currentPage"
      @page-change="handlePageChange"
      @page-size-change="handlePageSizeChange"
    />

    <div v-if="selectedIds.size > 0" class="batch-actions">
      <span>已选择 {{ selectedIds.size }} 项</span>
      <span v-if="hiddenSelected">其中 {{ hiddenSelected }} 项在筛选范围外</span>
      <button @click="batchDelete" class="btn-danger danger" :disabled="loading || playerStore.loading || !canDelete || hiddenSelected > 0">批量删除</button>
      <button class="btn-secondary" @click="clearSelection">取消选择</button>
    </div>

    <div v-if="showImportModal" class="modal-overlay" @click.self="closeImportModal">
      <div class="modal-content" style="max-width: 600px;">
        <div class="modal-header">
          <h3>批量导入选手</h3>
          <button class="modal-close" @click="closeImportModal" :disabled="importing">&times;</button>
        </div>
        <div class="modal-body">
          <div v-if="importStep === 1">
            <p style="margin-bottom: 12px;">第一步：下载导入模板</p>
            <p class="muted">模板包含常用字段，也可自行增加「自定义·字段名」列。</p>
            <button class="btn-secondary" @click="downloadTemplate">下载CSV模板</button>
          </div>
          <div v-if="importStep === 2">
            <p style="margin-bottom: 12px;">第二步：选择CSV文件</p>
            <FileDropArea accept=".csv" :file-name="importFile?.name" @change="handleImportFileSelect" />
            <div style="margin-top: 16px; display: flex; gap: 8px;">
              <button class="btn-secondary" @click="importStep = 1">上一步</button>
              <button class="btn-primary" @click="previewImport" :disabled="!importFile">预览</button>
            </div>
          </div>
          <div v-if="importStep === 3">
            <p style="margin-bottom: 12px;">第三步：预览数据（前5行）</p>
            <div v-if="importPreview.length > 0" class="preview-table-wrap">
              <table class="preview-table">
                <thead>
                  <tr>
                    <th v-for="h in importHeaders" :key="h">{{ h }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, i) in importPreview.slice(0, 5)" :key="i">
                    <td v-for="h in importHeaders" :key="h">{{ row[h] }}</td>
                  </tr>
                </tbody>
              </table>
              <p style="font-size: 13px; color: var(--text-secondary); margin-top: 8px;">
                共 {{ importPreview.length }} 条数据
              </p>
            </div>
            <div style="margin-top: 16px; display: flex; gap: 8px;">
              <button class="btn-secondary" @click="importStep = 2" :disabled="importing">上一步</button>
              <button class="btn-primary" @click="executeImport" :disabled="importing">{{ importing ? '导入中…' : '确认导入' }}</button>
            </div>
          </div>
          <div v-if="importStep === 4">
            <p style="margin-bottom: 12px;">导入结果</p>
            <p>成功导入：{{ importResult.imported }} 条</p>
            <p v-if="importResult.failed > 0" style="color: var(--danger-color);">失败：{{ importResult.failed }} 条</p>
            <ul v-if="importResult.errors?.length" style="font-size: 13px; color: var(--danger-color);">
              <li v-for="(err, i) in importResult.errors" :key="i">{{ err }}</li>
            </ul>
            <div style="margin-top: 16px;">
              <button class="btn-primary" @click="closeImportModal">完成</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import PageHeader from '../components/PageHeader.vue'
import { useRoute } from 'vue-router'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { ref, shallowRef, computed, toRaw, onMounted, onBeforeUnmount, watch } from 'vue'
import { parseCsv, newImportId } from '../utils/importCsv.js'
import { artCategories, categoryKey, cleanCategory } from '../utils/artCategories.js'
import { csvTemplate } from '../utils/extraFields.js'
import { loadDefaultFields } from '../composables/useExtraFields.js'
import { usePlayerStore } from '../stores'
import * as dataService from '../services/dataService.js'
import Pagination from '../components/Pagination.vue'
import { fetchWithAuth } from '../services/http.js'
import CustomSelect from '../components/CustomSelect.vue'
import FileDropArea from '../components/FileDropArea.vue'
import { useConfirmDialog } from '../composables/useConfirmDialog'
import { useToast } from '../composables/useToast'

const playerStore = usePlayerStore()
const { confirm } = useConfirmDialog()
const { error } = useToast()

const searchKeyword = ref('')
const filterCategory = ref('')
const categoryNames = shallowRef(artCategories())
const categoryOptions = computed(() => [
  { value: '', label: '全部类别' },
  ...categoryNames.value.map(label => ({ value: categoryKey(label), label }))
])
const stageFilter = ref('')
const currentPage = ref(1)
const pageSize = ref(10)
const allPlayers = shallowRef([])
const projectNames = shallowRef(new Map())
const orgNames = shallowRef(new Map())
const missingMaterialsTotal = ref(0)
const loading = ref(false)
const loadError = ref('')
const canDelete = ref(false)
let compact = false
const showImportModal = ref(false)
const importStep = ref(1)
const importing = ref(false)
let importId
const importFile = ref(null)
const importPreview = shallowRef([])
const importHeaders = ref([])
const importResult = ref({ imported: 0, failed: 0, errors: [] })
const selectedIds = ref(new Set())

const route = useRoute()
const projectFilter = computed(() => String(route.query.project || ''))
const missingOrg = computed(() => route.query.missingOrg === '1' && !!projectFilter.value)
const missingStage = computed(() => route.query.missingStage === '1' && !!projectFilter.value)
const listedStages = computed(() => [...new Set(allPlayers.value
  .filter(p => !projectFilter.value || String(p.projectId) === projectFilter.value)
  .map(p => p.stage).filter(Boolean))])
watch(projectFilter, () => { stageFilter.value = '' })
watch(listedStages, names => {
  if (stageFilter.value && !names.includes(stageFilter.value)) stageFilter.value = ''
})

const filteredAllPlayers = computed(() => {
  const keyword = searchKeyword.value.toLowerCase()
  const category = filterCategory.value
  const project = projectFilter.value
  const stage = missingStage.value ? '' : stageFilter.value
  if (!project && !keyword && !category && !stage) return allPlayers.value
  const requireOrg = missingOrg.value
  const requireStage = missingStage.value
  return allPlayers.value.filter(p =>
    (!project || String(p.projectId) === project) && (!requireOrg || !p.orgId) && (!requireStage || !String(p.stage || '').trim()) &&
    (!stage || p.stage === stage) && (!category || p.categoryKey === category) && (!keyword || p.searchName.includes(keyword))
  )
})

const totalCount = computed(() => filteredAllPlayers.value.length)
const hiddenSelected = computed(() => {
  if (!selectedIds.value.size) return 0
  const selected = toRaw(selectedIds.value)
  let hidden = selected.size
  for (const player of filteredAllPlayers.value) if (selected.has(player.id)) hidden--
  return hidden
})

const filteredPlayers = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredAllPlayers.value.slice(start, end)
})

const nameIndex = rows => new Map(rows.map(row => [String(row.id), row.name]))
const getProjectName = player => (player.projectId && projectNames.value.get(String(player.projectId))) || '-'
const getOrgName = player => (player.orgId && orgNames.value.get(String(player.orgId))) || '-'

let loadId = 0
const loadPlayers = async () => {
  const id = ++loadId
  const isCurrent = () => id === loadId
  loading.value = true
  loadError.value = ''
  canDelete.value = false
  selectedIds.value.clear()
  missingMaterialsTotal.value = 0
  allPlayers.value = []
  categoryNames.value = artCategories()
  try {
    const view = await dataService.loadPlayerView()
    if (!isCurrent()) return
    if (!view && !await playerStore.loadPlayers()) throw new Error(playerStore.error || '选手数据加载失败')
    if (!isCurrent()) return
    compact = !!view
    canDelete.value = view ? view.canDelete : true
    projectNames.value = nameIndex(view?.projects ?? dataService.getData('projects'))
    orgNames.value = nameIndex(view?.organizations ?? dataService.getData('organizations'))
    // A compact response belongs only to this view. Never patch store snapshots with scan results.
    const list = view?.players ?? toRaw(playerStore.players).map(player => ({ ...player }))
    const categories = new Set()
    for (const player of list) {
      player.searchName = String(player.name || '').toLowerCase()
      player.category = cleanCategory(player.category)
      player.categoryKey = categoryKey(player.category)
      if (player.category) categories.add(player.category)
    }
    categoryNames.value = artCategories(categories)
    if (filterCategory.value && !categoryOptions.value.some(o => o.value === filterCategory.value))
      filterCategory.value = ''
    allPlayers.value = list
    currentPage.value = Math.min(currentPage.value, Math.ceil(totalCount.value / pageSize.value) || 1)
    const total = await playerStore.refreshMissingMaterials(list, isCurrent, view)
    if (!isCurrent()) return
    missingMaterialsTotal.value = total
    // 按缺件状态稳定分组一次，后续筛选沿用该顺序。
    if (total > 0 && total < list.length) {
      const ordered = new Array(list.length)
      let missing = 0
      let complete = total
      for (const player of list) ordered[player.missingMaterials ? missing++ : complete++] = player
      allPlayers.value = ordered
    }
  } catch (e) {
    if (isCurrent()) {
      canDelete.value = false
      loadError.value = '加载选手失败：' + e.message
    }
  } finally {
    if (isCurrent()) loading.value = false
  }
}

const handlePageChange = (page) => {
  currentPage.value = page
}

const handlePageSizeChange = (newPageSize) => {
  pageSize.value = newPageSize
  currentPage.value = 1
}

onMounted(loadPlayers)
onBeforeUnmount(() => { loadId++ })

watch([projectFilter, missingStage, missingOrg], () => {
  selectedIds.value.clear()
  currentPage.value = 1
})

watch([searchKeyword, filterCategory, stageFilter], () => {
  currentPage.value = 1
})

const downloadTemplate = async () => {
  let headers
  try {
    headers = csvTemplate('姓名,性别,艺术类别,专业等级,联系电话,身份证,所属项目,所属机构,当前阶段,备注', await loadDefaultFields('players'))
  } catch (e) { return error(e.message) }
  const blob = new Blob([`\uFEFF${headers}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = '选手导入模板.csv'
  a.click()
  URL.revokeObjectURL(url)
  importStep.value = 2
}

const handleImportFileSelect = (e) => {
  importFile.value = e.target.files[0]
}

const previewImport = () => {
  if (!importFile.value) return
  const reader = new FileReader()
  reader.onload = (e) => {
    try {
      const { headers, rows } = parseCsv(e.target.result)
      importHeaders.value = headers
      importPreview.value = rows
      importId = newImportId()
      importStep.value = 3
    } catch (e) {
      error(e.message)
    }
  }
  reader.onerror = () => error('文件读取失败，请重新选择')
  reader.readAsText(importFile.value, 'utf-8')
}

// 模板使用项目和机构名称，导入接口接收外键。只接受唯一匹配，避免同名时误关联。
const idsByName = names => {
  const ids = new Map()
  for (const [id, name] of names) {
    const key = String(name || '').trim()
    if (key) ids.set(key, ids.has(key) ? null : id)
  }
  return ids
}

const prepareImport = rows => {
  const projects = idsByName(projectNames.value)
  const organizations = idsByName(orgNames.value)
  const players = []
  const errors = []
  rows.forEach((row, index) => {
    const projectId = row.project_id || projects.get(row.所属项目)
    const orgId = row.org_id || organizations.get(row.所属机构)
    if ((row.所属项目 && !projectId) || (row.所属机构 && !orgId)) {
      const field = row.所属项目 && !projectId ? '所属项目' : '所属机构'
      errors.push(`第 ${index + 2} 行：${field}“${row[field]}”不存在或重名，请核对后重试`)
      return
    }
    players.push({
      ...row,
      category: cleanCategory(row.category) || cleanCategory(row.艺术类别) || cleanCategory(row.类别),
      level: row.level || row.专业等级 || row.级别,
      phone: row.phone || row.联系电话 || row.电话,
      stage: row.stage || row.当前阶段 || row.阶段 || row.赛段,
      project_id: projectId,
      org_id: orgId
    })
  })
  return { players, errors }
}

const executeImport = async () => {
  if (importing.value) return
  importing.value = true
  try {
    const { players, errors } = prepareImport(importPreview.value)
    if (!players.length) {
      importResult.value = { imported: 0, failed: errors.length, errors }
      importStep.value = 4
      return
    }
    const response = await fetchWithAuth('/api/import-players', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Import-Id': importId },
      body: JSON.stringify({ players })
    })
    const result = await response.json()
    if (!result.success) throw new Error(result.message || '导入失败')
    importResult.value = {
      ...result, failed: (result.failed || 0) + errors.length, errors: errors.concat(result.errors || [])
    }
    importStep.value = 4
    if (result.imported > 0) {
      await loadPlayers()
    }
  } catch (e) {
    console.error('导入失败:', e)
    importResult.value = { imported: 0, failed: importPreview.value.length, errors: [e.message] }
    importStep.value = 4
  } finally {
    importing.value = false
  }
}

const closeImportModal = () => {
  if (importing.value) return
  showImportModal.value = false
  importStep.value = 1
  importFile.value = null
  importPreview.value = []
  importHeaders.value = []
  importResult.value = { imported: 0, failed: 0, errors: [] }
}

const isAllSelected = computed(() => {
  const pageIds = filteredPlayers.value.map(p => p.id)
  return pageIds.length > 0 && pageIds.every(id => selectedIds.value.has(id))
})

const toggleSelect = (id) => {
  if (selectedIds.value.has(id)) selectedIds.value.delete(id)
  else selectedIds.value.add(id)
}

const toggleSelectAll = () => {
  const pageIds = filteredPlayers.value.map(p => p.id)
  if (isAllSelected.value) {
    pageIds.forEach(id => selectedIds.value.delete(id))
  } else {
    pageIds.forEach(id => selectedIds.value.add(id))
  }
}

const clearSelection = () => {
  selectedIds.value = new Set()
}

const batchDelete = async () => {
  if (!canDelete.value || loading.value || hiddenSelected.value || playerStore.loading) return
  const source = allPlayers.value
  const ids = [...selectedIds.value]
  const ok = await confirm({
    title: '删除确认',
    message: `确定要删除选中的 ${ids.length} 位选手吗？此操作不可撤销。`,
    type: 'danger'
  })
  if (!ok || source !== allPlayers.value || hiddenSelected.value || !canDelete.value ||
      ids.length !== selectedIds.value.size || ids.some(id => !selectedIds.value.has(id))) return
  try {
    await playerStore.deletePlayers(ids, compact ? source : null)
    ids.forEach(id => selectedIds.value.delete(id))
    await loadPlayers()
  } catch (e) {
    error('批量删除失败：' + e.message)
    await loadPlayers()
  }
}
</script>

<style scoped>
.project-filter { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; padding: 12px 16px; margin-bottom: 16px; background: var(--accent-light); border-radius: 10px; font-size: 14px; }
.project-filter a { color: var(--accent); font-weight: 600; }

.filter-select {
  padding: 10px 16px;
  border: 1px solid var(--border-color, #ddd);
  border-radius: 8px;
  font-size: 14px;
  background: var(--bg-primary, #fff);
  color: var(--text-primary, #333);
  min-width: 140px;
}

.player-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.player-name {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary, #333);
}

.player-gender {
  padding: 4px 12px;
  border-radius: 20px;
  font-size: 12px;
  background: var(--bg-secondary, #f5f5f5);
  color: var(--text-secondary, #666);
  font-weight: 500;
}

.gender-男 {
  background: var(--accent-light);
  color: var(--accent);
  border: 1px solid var(--border);
}

.gender-女 {
  background: var(--danger-light);
  color: var(--danger);
  border: 1px solid var(--danger-light);
}

.player-card-body {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  margin-bottom: 12px;
}

.player-stage {
  font-size: 12px;
  border-radius: 7px;
  padding: 3px 8px;
  color: var(--accent);
  background: var(--accent-light);
  overflow-wrap: anywhere;
}

.player-category, .player-level {
  font-size: 14px;
  color: var(--text-secondary, #666);
}

.player-card-footer {
  padding-top: 12px;
  border-top: 1px solid var(--border-color, #eee);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.player-meta {
  font-size: 12px;
  color: var(--text-secondary, #999);
  flex: 1;
}

.missing-badge { color:var(--warning); background:var(--warning-light); margin-left:8px; }
.missing-materials-alert {
  color:var(--warning);
  background:var(--warning-light);
  border-radius:var(--radius-md);
  padding:12px 16px;
  margin-bottom:var(--desk-gap);
}
.alert-content { display:flex; gap:8px; align-items:center; font-weight:500; }

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  background: var(--bg-secondary);
  border-radius: 12px;
  width: 90%;
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-color);
}

.modal-header h3 {
  margin: 0;
  font-size: 18px;
}

.modal-close {
  background: none;
  border: none;
  font-size: 24px;
  cursor: pointer;
  color: var(--text-secondary);
}

.modal-body {
  padding: 20px;
}

.preview-table-wrap {
  overflow-x: auto;
}

.preview-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.preview-table th,
.preview-table td {
  padding: 8px 10px;
  border: 1px solid var(--border-color);
  text-align: left;
  white-space: nowrap;
}

.preview-table th {
  background: var(--bg-tertiary);
  font-weight: 600;
}
</style>
