<template>
  <div class="settings-section">
    <h3>数据同步</h3>
    <p class="section-desc">管理 JSON 数据文件与 SQLite 数据库之间的数据迁移</p>
    <div v-if="syncStatus" class="sync-info">
      <div class="sync-status-row">
        <div class="sync-item" :class="{ active: syncStatus.json_exists }">
          <div class="sync-item-icon"><WorkspaceIcon name="book" :size="21" /></div>
          <div class="sync-item-detail">
            <div class="sync-item-title">JSON 文件</div>
            <div class="sync-item-desc">{{ syncStatus.json_exists ? `${syncStatus.json_records} 条记录` : '不存在' }}</div>
          </div>
        </div>
        <div class="sync-arrow">⇄</div>
        <div class="sync-item" :class="{ active: syncStatus.db_exists }">
          <div class="sync-item-icon"><WorkspaceIcon name="archive" :size="21" /></div>
          <div class="sync-item-detail">
            <div class="sync-item-title">SQLite 数据库</div>
            <div class="sync-item-desc">{{ syncStatus.db_exists ? `${syncStatus.db_records} 条记录` : '不存在' }}</div>
          </div>
        </div>
      </div>
      <div v-if="syncStatus.recommendation" class="sync-recommendation" :class="{ warning: syncStatus.needs_migration }">
        {{ syncStatus.recommendation }}
      </div>
    </div>
    <div v-else class="status-loading">加载中...</div>
    <div class="settings-actions" style="margin-top: 12px;">
      <button class="btn-secondary" :disabled="syncing" @click="syncJsonToDb">
        {{ syncing ? '迁移中...' : 'JSON → SQLite' }}
      </button>
      <button class="btn-secondary" :disabled="syncing" @click="syncDbToJson">
        {{ syncing ? '导出中...' : 'SQLite → JSON' }}
      </button>
      <button class="btn-secondary" @click="loadSyncStatus"><WorkspaceIcon name="refresh" :size="16" />刷新状态</button>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../WorkspaceIcon.vue'
import { ref } from 'vue'
import { get, post } from '../../services/http.js'
import { useToast } from '../../composables/useToast'
import { useConfirmDialog } from '../../composables/useConfirmDialog'
import { onSettingsOpen } from './onSettingsOpen.js'

const { confirm } = useConfirmDialog()
const { error, success } = useToast()
const syncStatus = ref(null)
const syncing = ref(false)

const loadSyncStatus = async () => {
  try {
    const data = await get('/api/data/sync/status')
    if (data.success) {
      syncStatus.value = data.status
    }
  } catch (e) {
    console.error('加载同步状态失败:', e)
  }
}

const syncJsonToDb = async () => {
  const confirmed = await confirm({
    title: '数据迁移确认',
    message: '将 JSON 文件中的数据导入到 SQLite 数据库，已有数据将被覆盖。确定继续吗？',
    type: 'warning'
  })
  if (!confirmed) return

  syncing.value = true
  try {
    const data = await post('/api/data/sync/import')
    if (data.success) {
      success(`迁移成功！已导入 ${Object.values(data.records || {}).reduce((a, b) => a + b, 0)} 条记录`)
      await loadSyncStatus()
    } else {
      error(data.message || '迁移失败')
    }
  } catch (e) {
    error(`迁移失败：${e.message}`)
  } finally {
    syncing.value = false
  }
}

const syncDbToJson = async () => {
  const confirmed = await confirm({
    title: '数据导出确认',
    message: '将 SQLite 数据库中的数据导出到 JSON 文件，已有 JSON 文件将被覆盖。确定继续吗？',
    type: 'warning'
  })
  if (!confirmed) return

  syncing.value = true
  try {
    const data = await post('/api/data/sync/export')
    if (data.success) {
      success('导出成功！数据已写入 JSON 文件')
      await loadSyncStatus()
    } else {
      error(data.message || '导出失败')
    }
  } catch (e) {
    error(`导出失败：${e.message}`)
  } finally {
    syncing.value = false
  }
}

onSettingsOpen(loadSyncStatus)
</script>

<style scoped>
.sync-info {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sync-status-row {
  display: flex;
  align-items: center;
  gap: 16px;
  justify-content: center;
}

.sync-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 20px;
  background: var(--bg-primary);
  border: 1px solid var(--border-light);
  border-radius: 8px;
  flex: 1;
  max-width: 240px;
  transition: border-color 0.2s;
}

.sync-item.active {
  border-color: var(--accent);
}

.sync-item-icon {
  font-size: 24px;
}

.sync-item-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.sync-item-desc {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}

.sync-arrow {
  font-size: 20px;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.sync-recommendation {
  padding: 10px 14px;
  background: var(--bg-primary);
  border: 1px solid var(--border-light);
  border-radius: 6px;
  font-size: 13px;
  color: var(--text-secondary);
}

.sync-recommendation.warning {
  border-color: var(--warning, #f59e0b);
  background: var(--warning-light, #fffbeb);
  color: var(--warning, #f59e0b);
}

[data-theme="dark"] .sync-recommendation.warning { background: rgba(245, 158, 11, 0.1); }
@media (max-width: 600px) {
  .sync-status-row { flex-direction: column; }
  .sync-item { width: 100%; }
}
</style>
