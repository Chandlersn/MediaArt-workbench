<template>
  <SettingsDialog title="选择目录" large @close="cancel">
    <div class="folder-picker-path">
      <button class="btn-secondary btn-sm" @click="browseDirectory(browseParentPath)" :disabled="browseLoading || !browsePath">↑ 上级</button>
      <span class="folder-current-path">{{ browsePath || '我的电脑' }}</span>
    </div>
    <div class="folder-picker-list" v-if="!browseLoading">
      <div v-if="browseDirs.length === 0" class="empty-hint" style="padding: 16px;">
        此目录下没有可访问的子文件夹
      </div>
      <div
        v-for="dir in browseDirs"
        :key="dir"
        class="folder-picker-item" role="button" tabindex="0" @keydown.enter="selectBrowseDir(dir)"
        @click="selectBrowseDir(dir)"
      >
        <span class="folder-picker-icon"><WorkspaceIcon name="folder" :size="21" /></span>
        <span class="folder-picker-name">{{ dir }}</span>
      </div>
    </div>
    <div v-else class="status-loading">加载中...</div>
    <template #actions>
      <button class="btn-secondary" @click="cancel">取消</button>
      <button class="btn-primary" @click="select" :disabled="!browsePath || browseLoading">选择此目录</button>
    </template>
  </SettingsDialog>
</template>

<script setup>
import WorkspaceIcon from '../WorkspaceIcon.vue'
import { onMounted, ref } from 'vue'
import { get } from '../../services/http.js'
import { useToast } from '../../composables/useToast'
import SettingsDialog from './SettingsDialog.vue'

const emit = defineEmits(['close', 'select'])
const { error } = useToast()
const browsePath = ref('')
const browseParentPath = ref(null)
const browseDirs = ref([])
const browseLoading = ref(false)

const browseDirectory = async (path) => {
  if (browseLoading.value) return
  browseLoading.value = true
  try {
    const url = path
      ? `/api/browse-dirs?path=${encodeURIComponent(path)}`
      : '/api/browse-dirs'
    const data = await get(url)
    if (data.success) {
      browsePath.value = data.currentPath
      browseParentPath.value = data.parentPath
      browseDirs.value = data.directories || []
    } else {
      error(data.message || '浏览目录失败')
    }
  } catch (e) {
    console.error('浏览目录失败:', e)
    error('浏览目录失败')
  } finally {
    browseLoading.value = false
  }
}

const selectBrowseDir = (dir) => {
  let newPath
  if (browsePath.value) {
    const sep = browsePath.value.includes('/') ? '/' : '\\'
    newPath = browsePath.value.replace(/[\\/]+$/, '') + sep + dir
  } else {
    newPath = dir
  }
  browseDirectory(newPath)
}

function cancel() { emit('close') }
function select() {
  if (browsePath.value && !browseLoading.value) emit('select', browsePath.value)
}
onMounted(() => browseDirectory(''))
</script>

<style scoped>
.folder-picker-path {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  margin-bottom: 12px;
}

.folder-current-path {
  font-size: 13px;
  color: var(--text-secondary);
  font-family: monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.folder-picker-list {
  max-height: 400px;
  overflow-y: auto;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
}

.folder-picker-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  cursor: pointer;
  transition: background 0.1s;
  border-bottom: 1px solid var(--border-light);
}

.folder-picker-item:last-child {
  border-bottom: none;
}

.folder-picker-item:hover {
  background: var(--accent-light, #eff6ff);
}

[data-theme="dark"] .folder-picker-item:hover {
  background: rgba(59, 130, 246, 0.1);
}

.folder-picker-icon {
  font-size: 18px;
  flex-shrink: 0;
}

.folder-picker-name {
  font-size: 14px;
  color: var(--text-primary);
}
</style>
