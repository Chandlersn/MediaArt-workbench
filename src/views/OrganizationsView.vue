<template>
  <div class="organizations-page desk-page">
    <PageHeader title="机构管理" :count="loading ? undefined : totalCount">
      <template #actions>
        <button class="btn-secondary" @click="showImportModal = true">
          <WorkspaceIcon name="upload" :size="16" />批量导入
        </button>
        <button class="btn-primary" @click="$router.push('/organizations/new')">
          <WorkspaceIcon name="plus" :size="16" />添加机构
        </button>
      </template>
    </PageHeader>

    <div class="filter-bar">
      <input
        v-model="searchKeyword"
        type="text"
        class="search-input"
        placeholder="搜索机构..." aria-label="搜索机构" @keydown.esc="searchKeyword = ''"
      />
      <CustomSelect aria-label="筛选类型" v-model="filterType">
        <option value="all">全部类型</option>
        <option value="培训机构">培训机构</option>
        <option value="艺术团体">艺术团体</option>
        <option value="设备供应商">设备供应商</option>
        <option value="媒体合作">媒体合作</option>
        <option value="场地提供">场地提供</option>
      </CustomSelect>
      <button
        class="btn-secondary"
        @click="toggleSelectAll"
        :disabled="loading || failed || deleting"
      >
        {{ isAllSelected ? '取消全选' : '全选' }}
      </button>
    </div>

    <div class="org-list">
      <button v-if="failed" class="btn-secondary" @click="loadOrgsPaginated">加载失败，点击重试</button>
      <div v-else-if="filteredOrgs.length === 0" class="empty-state">
        {{ loading ? '加载中…' : searchKeyword || filterType !== 'all' ? '没有找到匹配的机构' : '暂无机构' }}
      </div>
      <div
        v-for="org in filteredOrgs"
        :key="org.id"
        class="org-card"
        :class="{ 'selected': selectedIds.has(org.id) }"
        @click="$router.push(`/organizations/${org.id}`)"
      >
        <div class="org-card-header">
          <div class="org-header-left">
            <input
              type="checkbox"
              class="card-checkbox" :aria-label="'选择 ' + org.name"
              :disabled="deleting"
              :checked="selectedIds.has(org.id)"
              @click.stop="toggleSelect(org)"
            />
            <h3 class="org-name"><RouterLink :to="'/organizations/' + encodeURIComponent(org.id)" @click.stop>{{ org.name }}</RouterLink></h3>
          </div>
          <span class="org-level" :class="getLevelClass(org.level)">
            {{ org.level || '待评估' }}
          </span>
        </div>
        <div class="org-card-body">
          <span class="org-type">{{ org.type || '未分类' }}</span>
          <span class="org-contact" v-if="org.contact">{{ org.contact }}</span>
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
      <button @click="batchDelete" class="btn-danger danger" :disabled="deleting || loading">批量删除</button>
      <button class="btn-secondary" @click="clearSelection">取消选择</button>
    </div>

    <BulkImportModal
      v-model:show="showImportModal"
      :entity="IMPORT_ENTITY"
      @imported="loadOrgsPaginated"
    />
  </div>
</template>

<script setup>
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { ref } from 'vue'
import { useOrganizationStore } from '../stores'
import { useEntityList } from '../composables/useEntityList'
import Pagination from '../components/Pagination.vue'
import BulkImportModal from '../components/BulkImportModal.vue'
import CustomSelect from '../components/CustomSelect.vue'

const orgStore = useOrganizationStore()

const showImportModal = ref(false)
// 批量导入配置：表头顺序即模板列顺序，导入端按表头名匹配，故顺序可被用户调整
const IMPORT_ENTITY = {
  label: '机构',
  endpoint: '/api/import-organizations',
  payloadKey: 'organizations',
  template: '机构名称,机构类型,合作级别,联系人,联系电话,地址,备注'
}

const {
  searchKeyword, filter: filterType, rows: filteredOrgs, loading, failed, reload: loadOrgsPaginated,
  currentPage, pageSize, totalCount, handlePageChange, handlePageSizeChange, selectedIds,
  isAllSelected, toggleSelect, toggleSelectAll, clearSelection, deleting, batchDelete
} = useEntityList({
  endpoint: '/api/organizations/list', label: '机构', filterKey: 'type',
  remove: (ids, verify) => orgStore.deleteOrganizations(ids, { refresh: true, verify })
})

const getLevelClass = (level) => {
  const classMap = {
    '核心伙伴': 'level-high',
    '普通合作': 'level-medium',
    '潜在合作': 'level-low',
    '待评估': 'level-default'
  }
  return classMap[level] || 'level-default'
}

</script>

<style scoped>
.filter-select {
  padding: 10px 16px;
  border: 1px solid var(--border-color, #ddd);
  border-radius: 8px;
  font-size: 14px;
  background: var(--bg-primary, #fff);
  color: var(--text-primary, #333);
  min-width: 140px;
}

.org-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.org-name {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary, #333);
}

.org-level {
  padding: 4px 12px;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 500;
}

.level-high { background: var(--warning-light); color: var(--amber); }
.level-medium { background: var(--accent-light); color: var(--accent); }
.level-low { background: var(--bg-secondary); color: var(--text-secondary); }
.level-default { background: var(--bg-secondary); color: var(--text-tertiary); }

.org-card-body {
  display: flex;
  gap: 16px;
  margin-bottom: 12px;
}

.org-type, .org-contact {
  font-size: 14px;
  color: var(--text-secondary, #666);
}
</style>
