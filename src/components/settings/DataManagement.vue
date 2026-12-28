<template>
  <div class="settings-section">
    <h3>数据管理</h3>
    <div class="data-stats">
      <div class="data-stat-item">
        <span class="data-stat-label">项目总数</span>
        <span class="data-stat-value">{{ stats.projects }}</span>
      </div>
      <div class="data-stat-item">
        <span class="data-stat-label">机构总数</span>
        <span class="data-stat-value">{{ stats.organizations }}</span>
      </div>
      <div class="data-stat-item">
        <span class="data-stat-label">人员总数</span>
        <span class="data-stat-value">{{ stats.players }}</span>
      </div>
      <div class="data-stat-item">
        <span class="data-stat-label">知识条目</span>
        <span class="data-stat-value">{{ stats.knowledge }}</span>
      </div>
    </div>
    <div class="settings-actions">
      <button class="btn-secondary" @click="showExport = true">导出数据</button>
      <button class="btn-secondary" @click="importData">导入数据</button>
      <button class="btn-secondary" @click="showBackup = true">备份管理</button>
    </div>
  </div>
  <BackupManager v-if="showBackup" @close="showBackup = false" />
  <DataExport v-if="showExport" @close="showExport = false" />
</template>

<script setup>
import { defineAsyncComponent, onBeforeUnmount, ref } from 'vue'
import { loadDashboard } from '../../services/dashboard.js'
import { useToast } from '../../composables/useToast'
import { useConfirmDialog } from '../../composables/useConfirmDialog'
import { getAuthSession } from '../../utils/auth-constants.js'
import { post } from '../../services/http.js'
import { onSettingsOpen } from './onSettingsOpen.js'

const BackupManager = defineAsyncComponent(() => import('./BackupManager.vue'))
const DataExport = defineAsyncComponent(() => import('./DataExport.vue'))
const { confirm } = useConfirmDialog()
const { success, error } = useToast()
const showBackup = ref(false)
const showExport = ref(false)
const session = getAuthSession()
let active = true
const current = () => active && session === getAuthSession()
onBeforeUnmount(() => { active = false })

const stats = ref({
  projects: '—',
  organizations: '—',
  players: '—',
  knowledge: '—'
})

const loadStats = async () => {
  try {
    const summary = await loadDashboard()
    stats.value = {
      projects: summary.projectCount ?? '—',
      organizations: summary.organizationCount ?? '—',
      players: summary.playerCount ?? '—',
      knowledge: summary.knowledgeCount ?? '—'
    }
  } catch (e) {
    console.error('加载统计数据失败:', e)
  }
}

const importData = () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json'
  input.onchange = async (e) => {
    const file = e.target.files[0]
    if (!file || !current()) return

    const confirmed = await confirm({
      title: '导入确认',
      message: '将恢复文件中包含的业务数据。附件文件、打印历史和提交链接不在此备份范围内。是否继续？',
      type: 'warning'
    })
    if (!confirmed) return

    try {
      const text = await file.text()
      const data = JSON.parse(text)

      if (!current()) return
      const result = await post('/api/data/import', { data })
      if (!result.success) throw new Error(result.message || '数据未导入')
      success('业务数据导入成功！')
      window.location.reload()
    } catch (err) {
      error(`导入失败：${err.message}`)
    }
  }
  input.click()
}

onSettingsOpen(loadStats)
</script>

<style scoped>
.data-stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}

.data-stat-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.data-stat-label {
  font-size: 13px;
  color: var(--text-secondary);
}

.data-stat-value {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
}
</style>
