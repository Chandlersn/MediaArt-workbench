<template>
  <SettingsDialog title="导出数据配置" large :busy="busy" @close="close">
    <div class="export-config-content">
      <div class="config-section">
        <h4>导出格式</h4>
        <div class="radio-group">
          <label class="radio-item">
            <input type="radio" :disabled="busy" v-model="format" value="csv">
            <span>Excel (CSV格式)</span>
          </label>
          <label class="radio-item">
            <input type="radio" :disabled="busy" v-model="format" value="json">
            <span>JSON（业务数据备份）</span>
          </label>
        </div>
      </div>
      <p v-if="format === 'json'">JSON 备份包含完整业务数据。CSV 字段筛选仅用于表格导出。请另行备份附件。</p>
      <div v-else-if="loading" class="status-loading">正在读取可用字段…</div>
      <p v-else-if="failed" role="alert">
        导出前加载数据失败，请重试
        <button class="btn-secondary btn-sm" @click="loadFields">重试</button>
      </p>
      <template v-else>
        <div class="config-section">
          <h4>选择数据层级</h4>
          <div class="checkbox-group">
            <label v-for="section in sections" :key="section.key" class="checkbox-item">
              <input type="checkbox" v-model="selected[section.key]" :disabled="busy">
              <span>{{ section.title }}数据</span>
            </label>
          </div>
        </div>
        <div v-for="{ key, title } in enabled" :key="key" class="config-section">
          <h4>{{ title }}字段
            <label class="select-all">
              <input type="checkbox" :checked="fields[key].length === options[key].length" :disabled="busy"
                @change="toggleAll(key, $event.target.checked)"> 全选
            </label>
          </h4>
          <div class="checkbox-group fields-group">
            <label v-for="field in options[key]" :key="field.key" class="checkbox-item">
              <input type="checkbox" v-model="fields[key]" :value="field.key" :disabled="busy">
              <span>{{ field.label }}</span>
            </label>
          </div>
        </div>
      </template>
    </div>
    <template #actions>
      <button class="btn-secondary" :disabled="busy" @click="close">取消</button>
      <button class="btn-primary" :disabled="busy || (format === 'csv' && (loading || failed))" @click="executeExport">确认导出</button>
    </template>
  </SettingsDialog>
</template>

<script setup>
import { computed, onMounted, reactive, ref, shallowRef } from 'vue'
import { get } from '../../services/http.js'
import * as dataService from '../../services/dataService.js'
import { useToast } from '../../composables/useToast'
import SettingsDialog from './SettingsDialog.vue'
import { buildFields, configurable, exportCSV, sections } from './dataExport.js'

const emit = defineEmits(['close'])
const { warning, error } = useToast()
const format = ref('csv')
const options = shallowRef({})
const fields = reactive({})
const selected = reactive({ projects: true, organizations: true, players: true, finances: false, knowledge: false })
const enabled = computed(() => configurable.filter(section => selected[section.key]))
const loading = ref(true)
const busy = ref(false)
const failed = ref(false)
function close() { emit('close') }

function toggleAll(key, checked) {
  fields[key] = checked ? options.value[key].map(field => field.key) : []
}

async function loadFields() {
  loading.value = true
  failed.value = false
  try {
    await dataService.load(configurable.map(section => section.key))
    options.value = Object.fromEntries(configurable.map(({ key, labels }) =>
      [key, buildFields(dataService.getData(key), labels)]))
    for (const { key } of configurable) toggleAll(key, true)
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}

function download(content, type, name) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = name
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    URL.revokeObjectURL(url)
  }
}

async function executeExport() {
  if (busy.value) return
  busy.value = true
  try {
    const now = new Date().toISOString()
    const date = now.slice(0, 10)
    if (format.value === 'json') {
      const result = await get('/api/data/export')
      if (!result.success || !result.data) throw new Error('未收到有效的备份数据')
      const json = JSON.stringify({ ...result.data, exportDate: now }, null, 2)
      download(json, 'application/json', '工作台数据备份_' + date + '.json')
    } else {
      const csv = await exportCSV(dataService, selected, fields)
      if (!csv) return warning('请至少选择一项要导出的数据')
      download(csv, 'application/vnd.ms-excel;charset=utf-8', '工作台数据导出_' + date + '.csv')
    }
    close()
  } catch (e) {
    error('导出失败：' + e.message)
  } finally {
    busy.value = false
  }
}
onMounted(loadFields)
</script>

<style scoped>
.export-config-content {
  max-height: 60vh;
  overflow-y: auto;
}

.config-section {
  margin-bottom: 20px;
}

.config-section h4 {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 12px;
}

.select-all {
  font-weight: normal;
  font-size: 13px;
  color: var(--text-secondary);
  margin-left: 8px;
}

.checkbox-group {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.checkbox-item {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 14px;
  color: var(--text-primary);
}

.checkbox-item input[type="checkbox"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.radio-item {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 14px;
  color: var(--text-primary);
}

.radio-item input[type="radio"] {
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.fields-group {
  background: var(--bg-primary);
  padding: 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-light);
}
</style>
