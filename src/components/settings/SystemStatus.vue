<template>
  <div class="settings-section">
    <h3>系统状态</h3>
    <div class="system-status-grid" v-if="systemStatus">
      <div class="status-card">
        <div class="status-icon uptime-icon"><WorkspaceIcon name="clock" :size="21" /></div>
        <div class="status-detail">
          <div class="status-value">{{ systemStatus.uptime }}</div>
          <div class="status-label">服务运行时间</div>
        </div>
      </div>
      <div class="status-card">
        <div class="status-icon data-icon"><WorkspaceIcon name="chart" :size="21" /></div>
        <div class="status-detail">
          <div class="status-value">{{ formatDataSize(systemStatus.data_size) }}</div>
          <div class="status-label">数据文件大小</div>
        </div>
      </div>
      <div class="status-card">
        <div class="status-icon platform-icon"><WorkspaceIcon name="monitor" :size="21" /></div>
        <div class="status-detail">
          <div class="status-value">{{ systemStatus.system?.platform || '-' }}</div>
          <div class="status-label">运行平台</div>
        </div>
      </div>
      <div class="status-card">
        <div class="status-icon python-icon"><WorkspaceIcon name="code" :size="21" /></div>
        <div class="status-detail">
          <div class="status-value">Python {{ systemStatus.system?.python_version || '-' }}</div>
          <div class="status-label">运行环境</div>
        </div>
      </div>
    </div>
    <div v-else class="status-loading">加载中...</div>
    <div class="settings-actions" style="margin-top: 12px;">
      <button class="btn-secondary" @click="loadSystemStatus"><WorkspaceIcon name="refresh" :size="16" />刷新状态</button>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../WorkspaceIcon.vue'
import { ref } from 'vue'
import { get } from '../../services/http.js'
import { onSettingsOpen } from './onSettingsOpen.js'

const systemStatus = ref(null)

const formatDataSize = (bytes) => {
  if (!bytes || bytes === 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let size = bytes
  while (size >= 1024 && i < units.length - 1) {
    size /= 1024
    i++
  }
  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

const loadSystemStatus = async () => {
  try {
    const data = await get('/api/status')
    systemStatus.value = data
  } catch (e) {
    console.error('加载系统状态失败:', e)
  }
}

onSettingsOpen(loadSystemStatus)
</script>

<style scoped>
.system-status-grid {
  display: grid;
  grid-template-columns: repeat(4,minmax(0,1fr));
  gap: 12px;
}

.status-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  background: var(--bg-primary);
  border: 1px solid var(--border-light);
  border-radius: 8px;
}

.status-icon {
  display:grid; place-items:center; width:40px; height:40px; border-radius:12px;
  background:var(--accent-light); color:var(--accent);
  font-size: 24px;
  flex-shrink: 0;
}

.status-detail {
  min-width: 0;
}

.status-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-top: 2px;
}
.data-icon { background:var(--teal-light); color:var(--teal); }
.platform-icon { background:var(--violet-light); color:var(--violet); }
.python-icon { background:var(--warning-light); color:var(--warning); }
@media(max-width:1100px) { .system-status-grid { grid-template-columns: repeat(2,minmax(0,1fr)); } }
@media(max-width:520px) { .system-status-grid { grid-template-columns: minmax(0,1fr); } }
</style>
