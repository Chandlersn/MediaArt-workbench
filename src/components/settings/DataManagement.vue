<template>
  <div class="settings-section">
    <h3>数据管理</h3>
    <div v-if="receipt" class="restore-receipt" role="status">
      <strong>业务数据已恢复</strong>
      <p>如需回退，请在「备份管理」恢复标有「恢复前」的快照 <b>{{ receipt }}</b>。回退也会覆盖此后录入的数据。</p>
      <button class="btn-secondary btn-sm" @click="showBackup = true">查看恢复前备份</button>
      <button class="btn-secondary btn-sm" @click="receipt = ''">知道了</button>
    </div>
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
        <span class="data-stat-label">业务资料</span>
        <span class="data-stat-value">{{ stats.knowledge }}</span>
      </div>
    </div>
    <div class="settings-actions">
      <button class="btn-secondary" @click="showExport = true">导出数据</button>
      <button class="btn-secondary" @click="importData">导入数据</button>
      <button class="btn-secondary" @click="showBackup = true">备份管理</button>
    </div>
  </div>
  <RestorePreview v-if="source" :source="source" @close="source = null" @restored="restored" />
  <BackupManager v-else-if="showBackup" :highlight="receipt" @close="showBackup = false" @preview="openPreview" />
  <DataExport v-if="showExport" @close="showExport = false" />
</template>

<script setup>
import { defineAsyncComponent, onBeforeUnmount, ref, shallowRef } from 'vue'
import { loadDashboard } from '../../services/dashboard.js'
import { useToast } from '../../composables/useToast'
import { useConfirmDialog } from '../../composables/useConfirmDialog'
import { getAuthSession } from '../../utils/auth-constants.js'
import { onSettingsOpen } from './onSettingsOpen.js'

const BackupManager = defineAsyncComponent(() => import('./BackupManager.vue'))
const RestorePreview = defineAsyncComponent(() => import('./RestorePreview.vue'))
const DataExport = defineAsyncComponent(() => import('./DataExport.vue'))
const { alert } = useConfirmDialog()
const { error } = useToast()
const showBackup = ref(false)
const showExport = ref(false)
const source = shallowRef(null)
const receipt = ref('')
const receiptKey = 'workbench_restore_receipt'
const session = getAuthSession()
let active = true
const current = () => active && session === getAuthSession()
onBeforeUnmount(() => { active = false })

function openPreview(value) {
  if (current()) source.value = value
}

// Keep only the backup name across the mandatory refresh. Never persist the uploaded JSON.
try {
  const saved = JSON.parse(sessionStorage.getItem(receiptKey))
  sessionStorage.removeItem(receiptKey)
  if (saved?.session === session) receipt.value = saved.name
} catch { /* Session storage may be disabled. */ }

async function restored(name) {
  if (!current()) return
  try {
    sessionStorage.setItem(receiptKey, JSON.stringify({ session, name }))
  } catch {
    await alert({ title: '业务数据已恢复', message: '如需回退，请在「备份管理」恢复快照 ' + name })
  }
  window.location.reload()
}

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

    try {
      const text = await file.text()
      const data = JSON.parse(text.replace(/^\uFEFF/, ''))
      openPreview({ name: file.name, payload: { data } })
    } catch {
      if (current()) error('无法读取备份，请选择有效的 JSON 文件。')
    }
  }
  input.click()
}

onSettingsOpen(loadStats)
</script>

<style scoped>
.restore-receipt {
  margin-bottom: 16px;
  border-radius: var(--radius-md);
  padding: 12px 16px;
  background: var(--accent-light);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.restore-receipt p { margin: 6px 0 10px; }
.restore-receipt button { margin-right: 8px; }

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
