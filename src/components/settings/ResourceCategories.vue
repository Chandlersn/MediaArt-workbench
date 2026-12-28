<template>
  <div class="config-subblock">
    <div class="subblock-title">
      <span>文件分类</span>
      <button class="btn-secondary btn-sm" :disabled="saving" @click="editCategory()">+ 添加分类</button>
    </div>
    <div class="resource-category-config">
      <div v-if="resourceCategories.length === 0" class="empty-hint">
        暂无分类，点击右上角「添加分类」
      </div>
      <div v-for="(cat, index) in resourceCategories" :key="index" class="category-item">
        <div class="category-main">
          <span class="category-name">{{ cat.name }}</span>
          <span class="category-arrow">→</span>
          <span class="category-folder">{{ cat.folder }}</span>
        </div>
        <div class="category-actions">
          <button class="btn-icon-text" title="编辑" :disabled="saving" @click="editCategory(cat)">✏</button>
          <button class="btn-icon-text btn-icon-danger" title="删除" :disabled="saving" @click="removeCategory(cat)">✕</button>
        </div>
      </div>
    </div>
  </div>
  <SettingsDialog v-if="showCategoryModal" :title="editingCategory ? '编辑分类' : '添加分类'"
    :busy="saving" @close="showCategoryModal = false">
    <div class="form-group">
      <label>分类名称</label>
      <input type="text" :disabled="saving" v-model="newCategory.name" class="form-input" placeholder="如：图片素材">
    </div>
    <div class="form-group">
      <label>对应文件夹</label>
      <input type="text" :disabled="saving" v-model="newCategory.folder" class="form-input" placeholder="如：images">
      <span class="form-hint">文件夹名称，用于在资源目录下创建对应的子目录</span>
    </div>
    <template #actions>
      <button class="btn-primary" :disabled="saving" @click="saveCategory">{{ editingCategory ? '保存' : '添加' }}</button>
      <button class="btn-secondary" :disabled="saving" @click="showCategoryModal = false">取消</button>
    </template>
  </SettingsDialog>
</template>

<script setup>
import * as dataService from '../../services/dataService.js'
import { useToast } from '../../composables/useToast'
import SettingsDialog from './SettingsDialog.vue'
import { useResourceCategories } from './useResourceCategories.js'
import { onSettingsOpen } from './onSettingsOpen.js'

const { error } = useToast()
const {
  resourceCategories, showCategoryModal, newCategory, editingCategory, saving,
  loadResourceCategories, editCategory, saveCategory, removeCategory
} = useResourceCategories(dataService, error)

onSettingsOpen(loadResourceCategories)
</script>

<style scoped>
.resource-category-config {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.category-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  transition: border-color 0.2s;
}

.category-item:hover {
  border-color: var(--accent);
}

.category-main {
  display: flex;
  align-items: center;
  gap: 8px;
}

.category-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}

.category-arrow {
  font-size: 13px;
  color: var(--text-tertiary);
}

.category-folder {
  font-size: 13px;
  color: var(--text-secondary);
  font-family: monospace;
  background: var(--bg-secondary);
  padding: 2px 8px;
  border-radius: 4px;
}

.category-actions {
  display: flex;
  gap: 4px;
}

.form-input {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: var(--radius-md);
  background-color: var(--bg-primary);
  color: var(--text-primary);
  font-size: 14px;
}

.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  margin-bottom: 6px;
  font-size: 14px;
  color: var(--text-primary);
}

.form-hint {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-tertiary);
}
.category-main { min-width: 0; overflow-wrap: anywhere; }
.category-actions { flex-shrink: 0; }
</style>
