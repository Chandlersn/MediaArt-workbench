<template>
  <div class="archive-path-config">
    <div class="path-input-group">
      <input type="text" :value="path" :placeholder="'请选择或输入' + label + '目录路径'" readonly>
      <button class="btn-secondary" :disabled="saving" @click="selectPath">选择目录</button>
    </div>
    <div class="path-info">
      <span class="path-status" :class="{ configured: path }">{{ path ? '已配置' : '未配置' }}</span>
    </div>
  </div>
  <div class="settings-actions" style="margin-top: 12px;">
    <button class="btn-primary" :disabled="saving || !loaded" @click="savePath">保存配置</button>
    <button class="btn-secondary" :disabled="saving || !loaded" @click="setPath(defaultPath)">恢复默认</button>
    <button class="btn-secondary" @click="openFolder">打开目录</button>
  </div>
  <FolderPicker v-if="picker" @close="picker = false" @select="setPath" />
</template>

<script setup>
import { defineAsyncComponent, ref } from 'vue'
import { get, post } from '../../services/http.js'
import * as dataService from '../../services/dataService.js'
import { useToast } from '../../composables/useToast'
import { onSettingsOpen } from './onSettingsOpen.js'

const FolderPicker = defineAsyncComponent(() => import('./FolderPicker.vue'))
const props = defineProps({ resources: Boolean })
const { warning, error, success } = useToast()
const label = props.resources ? '资源' : '归档'
const url = props.resources ? '/api/config/resources-path' : '/api/config/archive-path'
const picker = ref(false)
const loaded = ref(false)
const saving = ref(false)
const path = ref('')
const defaultPath = ref('')
let generation = 0

async function loadPath() {
  const request = ++generation
  try {
    const data = await get(url)
    if (generation !== request) return
    path.value = data.path || ''
    defaultPath.value = data.defaultPath || ''
    loaded.value = true
  } catch {
    try {
      await dataService.load(['config'])
      if (generation !== request) return
      const settings = dataService.getData('config') || {}
      const fallback = props.resources ? settings.resourcesPath ?? settings.resourcePath : settings.archivePath
      if (typeof fallback !== 'string') throw new Error('未能读取配置')
      path.value = fallback
      loaded.value = true
    } catch (e) {
      if (generation === request) error('加载' + label + '路径失败：' + e.message)
    }
  }
}

function setPath(value) {
  // A late response must not replace a directory the user just selected.
  generation++
  path.value = value
  loaded.value = true
  picker.value = false
}

async function selectPath() {
  if (window.electronAPI?.selectFolder) {
    try {
      const result = await window.electronAPI.selectFolder()
      if (result.canceled) return
      if (result.filePaths?.length) return setPath(result.filePaths[0])
    } catch (err) {
      console.error('Electron 目录选择失败:', err)
    }
  }
  picker.value = true
}

async function savePath() {
  if (saving.value || !loaded.value) return
  saving.value = true
  try {
    const result = await post(url, { path: path.value })
    if (result.success) success(label + '路径已保存，重启服务后生效')
    else error(result.message || '保存失败')
  } catch (e) {
    error('保存失败：' + e.message)
  } finally {
    saving.value = false
  }
}

async function openFolder() {
  if (!path.value) return warning('请先配置' + label + '目录路径')
  try {
    const result = await get('/api/open-file?path=' + encodeURIComponent(path.value))
    if (!result.success) error('无法打开目录')
  } catch {
    error('打开目录失败')
  }
}

onSettingsOpen(loadPath)
</script>

<style scoped>
.archive-path-config {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.path-input-group {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.path-input-group input {
  flex: 1;
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 14px;
}

.path-info {
  font-size: 13px;
}

.path-status {
  color: var(--text-secondary);
}

.path-status.configured {
  color: var(--success, #10b981);
}
.path-input-group input { min-width: 0; }
</style>
