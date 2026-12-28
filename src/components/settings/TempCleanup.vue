<template>
  <div class="settings-section">
    <h3>临时文件清理</h3>
    <p class="section-desc">assets 目录存放上传的临时文件，定期清理可释放磁盘空间</p>
    <div class="cleanup-options">
      <div class="cleanup-stats-row">
        <div class="cleanup-stat-card">
          <div class="cleanup-stat-value">{{ tempFilesSize }}</div>
          <div class="cleanup-stat-label">临时文件占用</div>
        </div>
        <div class="cleanup-stat-card">
          <div class="cleanup-stat-value">{{ tempFileCount }}</div>
          <div class="cleanup-stat-label">文件总数</div>
        </div>
        <div class="cleanup-stat-card" :class="{ 'has-warning': oldFiles.length > 0 }">
          <div class="cleanup-stat-value">{{ oldFiles.length }}</div>
          <div class="cleanup-stat-label">超过30天的旧文件</div>
        </div>
      </div>

      <div class="cleanup-config">
        <label>自动清理周期：</label>
        <CustomSelect aria-label="清理周期" v-model="cleanupPeriod" style="width: auto;" @change="saveCleanupConfig">
          <option value="never">不自动清理</option>
          <option value="30">1个月</option>
          <option value="90">3个月</option>
          <option value="180">6个月</option>
        </CustomSelect>
      </div>

      <div class="cleanup-config" style="margin-top: 12px;">
        <label>清理范围：</label>
        <CustomSelect aria-label="保留天数" v-model="cleanupDays" style="width: auto;">
          <option :value="7">7天前的文件</option>
          <option :value="14">14天前的文件</option>
          <option :value="30">30天前的文件</option>
          <option :value="60">60天前的文件</option>
          <option :value="90">90天前的文件</option>
        </CustomSelect>
      </div>

      <div class="settings-actions" style="margin-top: 16px;">
        <button class="btn-secondary" :disabled="scanning || cleaning" @click="scanTempFiles">
          {{ scanning ? '扫描中...' : '扫描临时文件' }}
        </button>
        <button class="btn-secondary btn-danger" :disabled="scanning || cleaning" @click="cleanupTempFiles">
          {{ cleaning ? '清理中...' : '立即清理' }}
        </button>
      </div>

      <div v-if="oldFiles.length > 0" class="old-files-list">
        <div class="old-files-header">
          <span>旧文件列表（前20个）</span>
          <span class="old-files-size">共 {{ CleanupUI.formatSize(oldFilesSize) }}</span>
        </div>
        <div class="old-files-items">
          <div v-for="file in oldFiles.slice(0, 20)" :key="file.path" class="old-file-item">
            <div class="old-file-info">
              <span class="old-file-name">{{ file.path }}</span>
              <span class="old-file-meta">{{ file.age_days }}天前 · {{ file.modified }}</span>
            </div>
            <span class="old-file-size">{{ CleanupUI.formatSize(file.size) }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, shallowRef } from 'vue'
import { CleanupUI } from '../../services/cleanup'
import { useToast } from '../../composables/useToast'
import { useConfirmDialog } from '../../composables/useConfirmDialog'
import CustomSelect from '../CustomSelect.vue'
import { onSettingsOpen } from './onSettingsOpen.js'

const { confirm } = useConfirmDialog()
const { error, success } = useToast()
const cleanupPeriod = ref('never')
const tempFilesSize = ref('计算中...')
const tempFileCount = ref(0)
const oldFiles = shallowRef([])
const oldFilesSize = ref(0)
const cleanupDays = ref(30)
const scanning = ref(false)
const cleaning = ref(false)

const loadCleanupConfig = () => {
  const config = CleanupUI.loadConfig()
  if (config && config.period) {
    cleanupPeriod.value = config.period
  }
}

const saveCleanupConfig = () => {
  CleanupUI.saveConfig(cleanupPeriod.value)
  success('清理配置已保存')
}

const scanTempFiles = async () => {
  if (scanning.value) return
  scanning.value = true
  tempFileCount.value = 0
  oldFiles.value = []
  oldFilesSize.value = 0
  tempFilesSize.value = '扫描中...'
  try {
    const result = await CleanupUI.scanTempFiles()
    if (result.success) {
      tempFilesSize.value = CleanupUI.formatSize(result.totalSize)
      tempFileCount.value = result.fileCount
      oldFiles.value = result.oldFiles || []
      oldFilesSize.value = result.oldFilesSize || 0
    } else {
      tempFilesSize.value = '扫描失败'
    }
  } catch (e) {
    console.error('扫描失败:', e)
    tempFilesSize.value = '扫描失败'
    error(`扫描失败：${e.message}`)
  } finally {
    scanning.value = false
  }
}

const cleanupTempFiles = async () => {
  const days = Number(cleanupDays.value)
  const confirmed = await confirm({
    title: '清理确认',
    message: `确定要清理 ${days} 天前的临时文件吗？此操作不可撤销。${days === 30 && oldFiles.value.length > 0 ? `\n\n将清理 ${oldFiles.value.length} 个旧文件，释放 ${CleanupUI.formatSize(oldFilesSize.value)} 空间。` : ''}`,
    type: 'warning'
  })
  if (!confirmed) return

  cleaning.value = true
  try {
    const result = await CleanupUI.executeCleanup(days)
    if (result.success) {
      success(`清理完成！已删除 ${result.deletedCount} 个文件，释放 ${CleanupUI.formatSize(result.deletedSize)} 空间`)
      await scanTempFiles()
    } else {
      error(`清理失败：${result.message}`)
    }
  } catch (e) {
    console.error('清理失败:', e)
    error(`清理失败：${e.message}`)
  } finally {
    cleaning.value = false
  }
}

onSettingsOpen(() => {
  loadCleanupConfig()
  scanTempFiles()
})
</script>

<style scoped>
.cleanup-options {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.cleanup-stats-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.cleanup-stat-card {
  padding: 16px;
  background: var(--bg-secondary);
  border-radius: 8px;
  text-align: center;
  border: 1px solid var(--border-light);
}

.cleanup-stat-card.has-warning {
  border-color: var(--warning, #f59e0b);
  background: var(--warning-light, #fffbeb);
}

.cleanup-stat-card .cleanup-stat-value {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.cleanup-stat-card.has-warning .cleanup-stat-value {
  color: var(--warning, #f59e0b);
}

.cleanup-stat-card .cleanup-stat-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.cleanup-config {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.cleanup-config label {
  font-size: 14px;
  color: var(--text-secondary);
}

.old-files-list {
  margin-top: 16px;
  border: 1px solid var(--border-light);
  border-radius: 8px;
  overflow: hidden;
}

.old-files-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  background: var(--bg-secondary);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.old-files-size {
  font-weight: 500;
  color: var(--text-secondary);
}

.old-files-items {
  max-height: 300px;
  overflow-y: auto;
}

.old-file-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 16px;
  border-top: 1px solid var(--border-light);
  transition: background 0.1s;
}

.old-file-item:hover {
  background: var(--bg-secondary);
}

.old-file-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.old-file-name {
  font-size: 13px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.old-file-meta {
  font-size: 11px;
  color: var(--text-tertiary);
}

.old-file-size {
  font-size: 13px;
  color: var(--text-secondary);
  flex-shrink: 0;
  margin-left: 12px;
}
@media (max-width: 600px) {
  .cleanup-stats-row { grid-template-columns: 1fr; }
}
</style>
