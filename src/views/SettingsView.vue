<template>
  <div class="settings-page">
    <div class="page-header">
      <h2>设置</h2>
    </div>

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
          <p class="section-desc">下载标准模板，按格式填写后导入</p>
          <div class="template-downloads">
            <a href="templates/选手导入模板.csv" download class="btn-secondary btn-sm">选手导入模板</a>
            <a href="templates/机构导入模板.csv" download class="btn-secondary btn-sm">机构导入模板</a>
          </div>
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
import SystemStatus from '../components/settings/SystemStatus.vue'
import DataManagement from '../components/settings/DataManagement.vue'
import DataSync from '../components/settings/DataSync.vue'
import TempCleanup from '../components/settings/TempCleanup.vue'
import StorageDirectory from '../components/settings/StorageDirectory.vue'
import ResourceCategories from '../components/settings/ResourceCategories.vue'

const appVersion = __APP_VERSION__
</script>

<style scoped>
.settings-page {
  padding: 24px;
}

.settings-content {
  max-width: 800px;
  width: 100%;
  margin: 0;
}

.page-header {
  margin-bottom: 24px;
}

.page-header h2 {
  font-size: 20px;
  font-weight: 600;
  color: var(--text-primary);
}

.settings-container {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.template-downloads {
  display: flex;
  gap: 12px;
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
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  padding: 20px;
}

.settings-page :deep(.settings-section h3) {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 16px;
  color: var(--text-primary);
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

.settings-page :deep(.btn-primary) {
  background: var(--accent);
  color: white;
  padding: 8px 16px;
  border-radius: var(--radius-md);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  border: none;
  transition: all 0.2s;
}

.settings-page :deep(.btn-primary:hover) {
  background: var(--accent-hover);
}

.settings-page :deep(.btn-primary:disabled) {
  opacity: 0.5;
  cursor: not-allowed;
}

.settings-page :deep(.btn-secondary) {
  background: var(--bg-primary);
  color: var(--text-primary);
  border: 1px solid var(--border-color);
  padding: 8px 16px;
  border-radius: var(--radius-md);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.settings-page :deep(.btn-secondary:hover) {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-light);
}

.settings-page :deep(.btn-secondary:disabled) {
  opacity: 0.5;
  cursor: not-allowed;
}

.settings-page :deep(.btn-danger) {
  background: #ef4444;
  color: white;
}

.settings-page :deep(.btn-danger:hover) {
  background: #dc2626;
}

.settings-page :deep(.btn-sm) {
  padding: 6px 12px;
  font-size: 13px;
}

.settings-page :deep(.btn-icon-text) {
  padding: 4px 8px;
  background: transparent;
  color: var(--text-secondary);
  border: none;
  cursor: pointer;
  font-size: 13px;
  border-radius: 4px;
  transition: all 0.15s;
}

.settings-page :deep(.btn-icon-text:hover) {
  color: var(--text-primary);
  background: var(--bg-secondary);
}

.settings-page :deep(.btn-icon-danger:hover) {
  color: #ef4444;
  background: #fef2f2;
}

[data-theme="dark"] .settings-page :deep(.btn-icon-danger:hover) {
  background: rgba(239, 68, 68, 0.15);
}

[data-theme="dark"] .settings-page :deep(.btn-danger) { background: var(--danger); }
[data-theme="dark"] .settings-page :deep(.btn-danger:hover) { background: #b91c1c; }
</style>
