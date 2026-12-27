<template>
  <div class="projects-page">
    <div class="page-header">
      <div class="page-header-left">
        <h2>项目管理 <span class="wb-count" v-if="!loading">{{ totalCount }}</span></h2>
      </div>
      <div class="page-header-right">
        <button class="btn-secondary" @click="showImportModal = true">
          <WorkspaceIcon name="upload" :size="16" />批量导入
        </button>
        <button class="btn-primary" @click="$router.push('/projects/new')">
          <WorkspaceIcon name="plus" :size="16" />新建项目
        </button>
      </div>
    </div>

    <div class="filter-bar">
      <input
        v-model="searchKeyword"
        type="text"
        class="search-input"
        placeholder="搜索项目..." aria-label="搜索项目" @keydown.esc="searchKeyword = ''"
      />
      <CustomSelect v-model="filterStatus">
        <option value="all">全部状态</option>
        <option value="筹备中">筹备中</option>
        <option value="进行中">进行中</option>
        <option value="已结束">已结束</option>
        <option value="已归档">已归档</option>
      </CustomSelect>
      <button
        class="btn-secondary"
        @click="toggleSelectAll"
        :disabled="loading || failed || deleting"
      >
        {{ isAllSelected ? '取消全选' : '全选' }}
      </button>
    </div>

    <div class="project-list">
      <button v-if="failed" class="btn-secondary" @click="loadProjectsPaginated">加载失败，点击重试</button>
      <div v-else-if="filteredProjects.length === 0" class="empty-state">
        {{ loading ? '加载中…' : searchKeyword || filterStatus !== 'all' ? '没有找到匹配的项目' : '暂无项目' }}
      </div>
      <div
        v-for="project in filteredProjects"
        :key="project.id"
        class="project-card"
        :class="{ 'selected': selectedIds.has(project.id) }"
        @click="$router.push(`/projects/${project.id}`)"
      >
        <div class="project-card-header">
          <div class="project-header-left">
            <input
              type="checkbox"
              class="card-checkbox" :aria-label="'选择 ' + project.name"
              :disabled="deleting"
              :checked="selectedIds.has(project.id)"
              @click.stop="toggleSelect(project)"
            />
            <h3 class="project-name"><RouterLink :to="'/projects/' + encodeURIComponent(project.id)" @click.stop>{{ project.name }}</RouterLink></h3>
          </div>
          <span class="status-badge" :class="getStatusClass(project.status)">
            {{ project.status }}
          </span>
        </div>
        <div class="project-card-body">
          <div class="project-info">
            <span class="project-type">{{ project.type || '未分类' }}</span>
            <span class="project-date" v-if="project.startDate">
              {{ formatDate(project.startDate) }}
            </span>
          </div>
          <p class="project-desc" v-if="project.description">
            {{ project.description }}
          </p>
        </div>
        <div class="project-card-footer">
          <RouterLink class="report-link" :to="{ path: '/reports', query: { project: project.id } }" @click.stop>
            <WorkspaceIcon name="chart" :size="15" />项目看板
          </RouterLink>
          <span class="project-meta">
            机构: {{ getOrgCount(project) }} | 选手: {{ project.playerCount ?? '-' }}
          </span>
        </div>
      </div>
    </div>

    <Pagination
      :total-items="totalCount"
      :page-size="pageSize"
      :current-page="currentPage"
      @page-change="handlePageChange"
      @page-size-change="handlePageSizeChange"
    />

    <div v-if="selectedIds.size > 0" class="batch-actions">
      <span>跨页已选择 {{ selectedIds.size }} 项</span>
      <button @click="batchDelete" class="danger" :disabled="deleting || loading">批量删除</button>
      <button @click="clearSelection">取消选择</button>
    </div>

    <BulkImportModal
      v-model:show="showImportModal"
      :entity="IMPORT_ENTITY"
      @imported="loadProjectsPaginated"
    />
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { useProjectStore } from '../stores'
import { useEntityList } from '../composables/useEntityList'
import { parseOrgIds } from '../utils/dataHelpers'
import Pagination from '../components/Pagination.vue'
import BulkImportModal from '../components/BulkImportModal.vue'
import CustomSelect from '../components/CustomSelect.vue'

const projectStore = useProjectStore()

const showImportModal = ref(false)
// 机构关联不放进导入：名称可能打错/有别名，静默匹配失败会写错关联，导入后手动挂更可靠
const IMPORT_ENTITY = {
  label: '项目',
  endpoint: '/api/import-projects',
  payloadKey: 'projects',
  template: '项目名称,项目类型,状态,开始日期,结束日期,负责人,项目描述'
}

const {
  searchKeyword, filter: filterStatus, rows: filteredProjects, loading, failed, reload: loadProjectsPaginated,
  currentPage, pageSize, totalCount, handlePageChange, handlePageSizeChange, selectedIds,
  isAllSelected, toggleSelect, toggleSelectAll, clearSelection, deleting, batchDelete
} = useEntityList({
  initialFilter: useRoute().query.status === '筹备中' ? '筹备中' : 'all',
  endpoint: '/api/projects/list', label: '项目', filterKey: 'status',
  remove: (ids, verify) => projectStore.deleteProjects(ids, { refresh: true, verify })
})

const getStatusClass = (status) => {
  const classMap = {
    '筹备中': 'status-info',
    '进行中': 'status-success',
    '已结束': 'status-warning',
    '已归档': 'status-default'
  }
  return classMap[status] || 'status-default'
}

const formatDate = (dateStr) => {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

const getOrgCount = (project) => {
  return parseOrgIds(project.orgIds).length
}

</script>

<style scoped>
.projects-page {
  padding: 24px;
  max-width: 1460px;
  width: 100%;
  margin: 0 auto;
}

.page-header {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 24px;
}

.page-header h2 {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  color: var(--text-primary, #333);
}

.filter-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 24px;
}

.search-input {
  flex: 1;
  padding: 10px 16px;
  border: 1px solid var(--border-color, #ddd);
  border-radius: 8px;
  font-size: 14px;
  background: var(--surface);
  color: var(--text-primary, #333);
}

.search-input:focus {
  outline: none;
  border-color: var(--accent);
}

.filter-select {
  padding: 10px 16px;
  border: 1px solid var(--border-color, #ddd);
  border-radius: 8px;
  font-size: 14px;
  background: var(--bg-primary, #fff);
  color: var(--text-primary, #333);
  min-width: 140px;
}

.project-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 350px), 1fr));
  gap: 16px;
}

.project-card {
  /* ⚠️ 必须显式声明 display：全局 style.css 的 `.project-card` 是
     `display:flex; justify-content:space-between; align-items:center`，
     本组件不覆盖的话，header/body/footer 三个子块会被排成一行并两端撑开
     （原意是纵向堆叠——三者都带 margin-bottom）。 */
  display: block;
  background: var(--surface);
  border-radius: 14px;
  border: 1px solid var(--border);
  min-width: 0;
  padding: 18px;
  box-shadow: var(--shadow-sm);
  cursor: pointer;
  transition: transform .18s var(--wb-ease), box-shadow .18s, border-color .18s;
}

.project-card:hover {
  box-shadow: var(--shadow-md);
  border-color: var(--accent);
  transform: translateY(-2px);
}

.project-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  min-width: 0;
}

.project-name {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary, #333);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.status-badge {
  padding: 4px 12px;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 500;
}

.status-info { background: #e6f7ff; color: #1890ff; }
.status-success { background: #f6ffed; color: #52c41a; }
.status-warning { background: #fffbe6; color: #faad14; }
.status-default { background: #f5f5f5; color: #666; }

.project-card-body {
  margin-bottom: 12px;
}

.project-info {
  display: flex;
  gap: 16px;
  margin-bottom: 8px;
}

.project-type, .project-date {
  font-size: 14px;
  color: var(--text-secondary, #666);
}

.project-desc {
  margin: 0;
  font-size: 14px;
  color: var(--text-secondary, #666);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.report-link { display: inline-flex; gap: 5px; align-items: center; font-size: 13px; color: var(--accent); font-weight: 600; }
.report-link:hover { text-decoration: underline; }
.project-card-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding-top: 12px;
  border-top: 1px solid var(--border-color, #eee);
}

.project-meta {
  font-size: 12px;
  color: var(--text-secondary, #999);
}

.empty-state {
  padding: 60px 20px;
  text-align: center;
  color: var(--text-secondary, #999);
  font-size: 14px;
  background: var(--bg-primary, #fff);
  border-radius: 12px;
}

[data-theme="dark"] .status-info { background: rgba(96, 165, 250, 0.15); color: #60a5fa; border: 1px solid rgba(96, 165, 250, 0.3); }
[data-theme="dark"] .status-success { background: rgba(52, 211, 153, 0.15); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3); }
[data-theme="dark"] .status-warning { background: rgba(251, 191, 36, 0.15); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.3); }
[data-theme="dark"] .status-default { background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border); }

.project-header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.card-checkbox {
  width: 18px;
  height: 18px;
  cursor: pointer;
  accent-color: var(--accent);
  flex-shrink: 0;
}

.project-card.selected {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

.batch-actions {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  background: var(--accent);
  color: white;
  padding: 12px 24px;
  border-radius: 12px;
  box-shadow: var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.2));
  display: flex;
  align-items: center;
  gap: 16px;
  z-index: 100;
}

.batch-actions button {
  padding: 6px 16px;
  border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.3);
  background: rgba(255,255,255,0.15);
  color: white;
  cursor: pointer;
  font-size: 14px;
}

.batch-actions button:hover {
  background: rgba(255,255,255,0.25);
}

.batch-actions button.danger {
  background: var(--danger, #ff4d4f);
  border-color: var(--danger, #ff4d4f);
}
</style>
