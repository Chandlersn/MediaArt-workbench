<template>
  <div class="settings-page desk-page">
    <PageHeader title="设置" />

    <div class="settings-content">
      <div class="settings-container">
        <SystemStatus />
        <DataManagement />
        <DataSync />
        <TempCleanup />

        <div class="settings-section">
          <h3>归档目录配置</h3>
          <p class="section-desc">配置档案归档的根目录，用于存储项目档案、选手档案等</p>
          <StorageDirectory />
        </div>

        <div class="settings-section">
          <h3>资源中心配置</h3>
          <p class="section-desc">资源中心的存储根目录，以及各文件分类对应的文件夹</p>

          <div class="config-subblock">
            <div class="subblock-title">存储目录</div>
            <StorageDirectory resources />
          </div>
          <ResourceCategories />
        </div>

        <div class="settings-section">
          <h3>导入模板下载</h3>
          <p class="section-desc">
            每次下载都读取最新保存的常用字段。Excel 带下拉选项和填写提示，CSV 仅含表头。
          </p>
          <div class="template-downloads">
            <div v-for="(label, kind) in importLabels" :key="kind" class="template-item">
              <strong>{{ label }}{{ kind === 'registration' ? '' : '导入' }}模板</strong>
              <button
                class="btn-secondary btn-sm"
                :disabled="downloading"
                :aria-label="label + ' Excel 模板'"
                @click="download(kind, 'xlsx')"
              >
                Excel
              </button>
              <button
                v-if="kind !== 'registration'"
                class="btn-secondary btn-sm"
                :disabled="downloading"
                :aria-label="label + '导入模板'"
                @click="download(kind, 'csv')"
              >
                CSV
              </button>
            </div>
          </div>
          <p v-if="downloadError" role="alert" class="template-error">{{ downloadError }}</p>
        </div>

        <div class="settings-section">
          <h3>关于</h3>
          <div class="about-info">
            <div class="about-header">
              <div class="about-title">
                <strong>媒体艺术智能工作台</strong>
                <span class="about-version">v{{ appVersion }}</span>
              </div>
            </div>
            <p class="about-desc">用于媒体艺术展览项目的全生命周期管理</p>
            <div class="about-details">
              <div class="about-detail-item">
                <span class="about-detail-label">开源协议</span>
                <span class="about-detail-value">MIT License</span>
              </div>
              <div class="about-detail-item">
                <span class="about-detail-label">技术栈</span>
                <span class="about-detail-value">Vue 3 + Python + Electron</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import PageHeader from '../components/PageHeader.vue'
import SystemStatus from '../components/settings/SystemStatus.vue'
import DataManagement from '../components/settings/DataManagement.vue'
import DataSync from '../components/settings/DataSync.vue'
import TempCleanup from '../components/settings/TempCleanup.vue'
import StorageDirectory from '../components/settings/StorageDirectory.vue'
import ResourceCategories from '../components/settings/ResourceCategories.vue'

import { ref } from 'vue'
import { downloadImportTemplate } from '../services/importTemplates.js'
import { importLabels } from '../utils/importTemplates.js'

const downloading = ref(false)
const downloadError = ref('')
async function download(kind, format) {
  if (downloading.value) return
  downloading.value = true
  downloadError.value = ''
  try {
    await downloadImportTemplate(kind, format)
  } catch (e) {
    downloadError.value = e.message
  } finally {
    downloading.value = false
  }
}
const appVersion = __APP_VERSION__
</script>

<style scoped>
.settings-content {
  width: 100%;
  margin: 0;
}

.settings-container {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--desk-gap);
}

.template-downloads {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 12px;
}
.template-item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  gap: 8px;
}
.template-item strong {
  font-size: 14px;
  margin-right: auto;
}
.template-error {
  color: var(--danger);
  font-size: 13px;
}

.about-info {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.about-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.about-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.about-title strong {
  font-size: 16px;
  color: var(--text-primary);
}

.about-version {
  font-size: 13px;
  color: var(--text-secondary);
  background: var(--bg-primary);
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--border-light);
}

.about-desc {
  font-size: 14px;
  color: var(--text-secondary);
  margin: 0;
}

.about-details {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--border-light);
}

.about-detail-item {
  display: flex;
  align-items: center;
  gap: 12px;
}

.about-detail-label {
  font-size: 13px;
  color: var(--text-tertiary);
  min-width: 80px;
}

.about-detail-value {
  font-size: 13px;
  color: var(--text-secondary);
}

.settings-page :deep(.settings-section) {
  margin: 0;
}

.settings-page :deep(.section-desc) {
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 16px;
}

/* 同一功能区内的子块（如「资源中心配置」下的存储目录 / 文件分类） */
.settings-page :deep(.config-subblock + .config-subblock) {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid var(--border-color);
}
.settings-page :deep(.subblock-title) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 12px;
}

.settings-page :deep(.status-loading) {
  text-align: center;
  padding: 20px;
  color: var(--text-secondary);
  font-size: 14px;
}

.settings-page :deep(.settings-actions) {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}

.settings-page :deep(.empty-hint) {
  text-align: center;
  padding: 24px;
  color: var(--text-tertiary);
  font-size: 13px;
}

[data-theme='dark'] .settings-page :deep(.btn-icon-danger:hover) {
  background: rgba(239, 68, 68, 0.15);
}

[data-theme='dark'] .settings-page :deep(.btn-danger) {
  background: var(--danger);
}
[data-theme='dark'] .settings-page :deep(.btn-danger:hover) {
  background: var(--danger-hover);
}
</style>
