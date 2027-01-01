<template>
  <SettingsDialog title="备份管理" large :busy="busy" @close="close">
    <p class="empty-hint">业务快照只恢复所含数据，可能包含账号。整库回滚还会覆盖打印历史和提交链接。两者均不含附件文件。恢复前的 JSON 快照保留至手动删除。</p>
    <div v-if="backupLoading" class="status-loading">加载备份列表中...</div>
    <div v-else-if="loadError" class="empty-hint" role="alert">
      {{ loadError }} <button class="btn-secondary btn-sm" @click="loadBackups">重试</button>
    </div>
    <div v-else-if="backups.length === 0" class="empty-hint">
      暂无服务端备份，点击"创建备份"生成第一份备份
    </div>
    <div v-else class="backup-list">
      <div v-for="backup in backups" :key="backup.name" class="backup-item" :class="{ recent: highlight === backup.name }" :title="backup.name">
        <div class="backup-info">
          <span class="backup-name">{{ backup.date }}</span>
          <span class="backup-time" v-if="backup.time">{{ backup.time }}</span>
          <!-- 自动备份由系统每日创建、只保留最近 20 份；手动备份不参与轮转，会一直留着 -->
          <span class="backup-badge badge-manual" v-if="backup.scope === 'database'">SQLite 整库</span>
          <span class="backup-badge badge-manual" v-else-if="backup.name.startsWith('pre_restore_json_')">恢复前 · {{ backup.name.slice(-8) }}</span>
          <span class="backup-badge badge-auto" v-else-if="backup.is_auto" title="系统每日自动创建，只保留最近 20 份">自动</span>
          <span class="backup-badge badge-manual" v-else title="手动创建，不参与自动清理，会一直保留">手动</span>
          <span class="backup-badge" v-if="backup.has_data && backup.scope !== 'database'">JSON 快照</span>
          <span class="backup-badge badge-warning" v-else-if="!backup.has_data">数据缺失</span>
        </div>
        <div class="backup-actions">
          <button class="btn-secondary btn-sm" :disabled="!backup.has_data || busy" @click="restoreBackup(backup)">
            {{ restoring && restoreTarget === backup.name ? '恢复中...' : '恢复' }}
          </button>
          <button
            class="btn-icon-text btn-icon-danger"
            :disabled="busy" :aria-label="'删除备份 ' + backup.name"
            @click="deleteBackupConfirm(backup)"
          >{{ deletingBackup === backup.name ? '…' : '✕' }}</button>
        </div>
      </div>
    </div>
    <template #actions>
      <button class="btn-primary" :disabled="busy || backupLoading" @click="createBackup">
        {{ creatingBackup ? '创建中...' : '创建备份' }}
      </button>
      <button class="btn-secondary" :disabled="busy" @click="close">关闭</button>
    </template>
  </SettingsDialog>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { get, post } from '../../services/http.js'
import { useToast } from '../../composables/useToast'
import { useConfirmDialog } from '../../composables/useConfirmDialog'
import SettingsDialog from './SettingsDialog.vue'

const props = defineProps({ highlight: String })
const emit = defineEmits(['close', 'preview'])
const { confirm } = useConfirmDialog()
const { success, error } = useToast()
const backups = ref([])
const backupLoading = ref(false)
const creatingBackup = ref(false)
const restoring = ref(false)
const restoreTarget = ref('')
const deletingBackup = ref('')
const loadError = ref('')
const busy = computed(() => restoring.value || creatingBackup.value || !!deletingBackup.value)
function close() {
  if (!busy.value) emit('close')
}

const loadBackups = async () => {
  backupLoading.value = true
  loadError.value = ''
  try {
    const data = await get('/api/data/list-backups')
    if (data.success) {
      backups.value = (data.backups || []).sort((a, b) =>
        Number(b.name === props.highlight) - Number(a.name === props.highlight) ||
        (b.date + b.time).localeCompare(a.date + a.time))
    } else {
      throw new Error(data.message || '加载备份列表失败')
    }
  } catch (e) {
    loadError.value = '加载备份列表失败：' + e.message
    backups.value = []
  } finally {
    backupLoading.value = false
  }
}

const createBackup = async () => {
  creatingBackup.value = true
  try {
    const result = await post('/api/data/backup', {})
    if (result.success) {
      success(`备份创建成功：${result.backup_name}`)
      await loadBackups()
    } else {
      error(result.message || '创建备份失败')
    }
  } catch (e) {
    console.error('创建备份失败:', e)
    error(`创建备份失败: ${e.message}`)
  } finally {
    creatingBackup.value = false
  }
}

const restoreBackup = async (backup) => {
  if (backup.scope !== 'database') {
    emit('preview', { name: backup.name, payload: { backup_name: backup.name, scope: 'business' } })
    return
  }
  const confirmed = await confirm({
    title: '确认回滚整个数据库',
    message: `确认恢复 ${backup.date} ${backup.time} 的备份“${backup.name}”吗？将回滚整个 SQLite 数据库，包括账号、打印历史和提交链接。附件文件保持不变。`,
    type: 'warning'
  })
  if (!confirmed) return

  restoring.value = true
  restoreTarget.value = backup.name
  try {
    const result = await post('/api/data/restore', { backup_name: backup.name, scope: backup.scope })
    if (result.success) {
      success('备份中的业务数据已恢复！')
      window.location.reload()
    } else {
      error(result.message || '恢复备份失败')
    }
  } catch (e) {
    console.error('恢复备份失败:', e)
    error(`恢复备份失败: ${e.message}`)
  } finally {
    restoring.value = false
    restoreTarget.value = ''
  }
}

const deleteBackupConfirm = async (backup) => {
  const confirmed = await confirm({
    title: '删除备份确认',
    message: `确定要删除备份 "${backup.name}" 吗？删除后可在回收站中恢复。`,
    type: 'warning'
  })
  if (!confirmed) return

  deletingBackup.value = backup.name
  try {
    const res = await post('/api/data/delete-backup', { name: backup.name })
    if (res.success) {
      success(res.message || '备份已删除')
      await loadBackups()
    } else {
      error(res.message || '删除失败')
    }
  } catch (e) {
    error(`删除失败: ${e.message}`)
  } finally {
    deletingBackup.value = ''
  }
}

onMounted(loadBackups)
</script>

<style scoped>
.backup-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.backup-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 14px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
}
.backup-item.recent { border-color: var(--accent); background: var(--accent-light); }

.backup-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.backup-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}

.backup-time {
  font-size: 13px;
  color: var(--text-secondary);
}

.backup-badge {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--success-light, #ecfdf5);
  color: var(--success, #10b981);
}

.backup-badge.badge-warning {
  background: var(--warning-light, #fffbeb);
  color: var(--warning, #f59e0b);
}

/* 自动备份：中性色（系统产生，不用特别关注）
   手动备份：强调色（用户自己建的，不会被自动清理） */
.backup-badge.badge-auto {
  background: var(--bg-tertiary, #f3f4f6);
  color: var(--text-tertiary, #9ca3af);
}

.backup-badge.badge-manual {
  background: var(--accent-light, rgba(59, 130, 246, 0.12));
  color: var(--accent, #3b82f6);
}

.backup-actions {
  display: flex;
  gap: 6px;
  align-items: center;
}

[data-theme="dark"] .backup-badge { background: rgba(16, 185, 129, 0.15); }
[data-theme="dark"] .backup-badge.badge-warning { background: rgba(245, 158, 11, 0.15); }
[data-theme="dark"] .backup-badge.badge-auto { background: rgba(255, 255, 255, 0.06); color: var(--text-tertiary, #9ca3af); }
[data-theme="dark"] .backup-badge.badge-manual { background: rgba(59, 130, 246, 0.18); color: #93c5fd; }
.backup-item, .backup-info { flex-wrap: wrap; gap: 8px; }
</style>
