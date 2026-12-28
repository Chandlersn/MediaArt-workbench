<template>
  <div class="project-detail-page">
    <div class="page-header">
      <h2>{{ project?.name || '项目详情' }}</h2>
      <div class="detail-actions">
        <button v-if="project" class="btn-secondary" @click="router.push({ path: '/', query: { project: project.id } })">项目待办</button>
        <button v-if="project" class="btn-secondary" @click="router.push({ path: '/reports', query: { project: project.id } })">项目看板</button>
        <button v-if="project" class="btn-primary" @click="$router.push({ path: '/events', query: { project: project.id } })">赛事现场</button>
        <button class="btn-secondary" @click="$router.push('/projects')">返回列表</button>
      </div>
    </div>

    <div v-if="loadingDetail" class="empty-state">加载中...</div>
    <div v-else-if="!projectStore.loaded" class="empty-state" role="alert">项目数据加载失败，请刷新重试</div>
    <div v-else-if="!project" class="empty-state">
      项目不存在或已删除
    </div>

    <div v-else class="detail-content">
      <div class="detail-section">
        <h3>基本信息</h3>
        <div class="detail-grid">
          <div class="detail-item">
            <span class="detail-label">项目名称</span>
            <span class="detail-value">{{ project.name }}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">项目类型</span>
            <span class="detail-value">{{ project.type || '-' }}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">项目状态</span>
            <span class="detail-value">
              <span :class="['status-badge', 'status-' + project.status]">
                {{ project.status || '筹备中' }}
              </span>
            </span>
          </div>
          <div class="detail-item">
            <span class="detail-label">开始日期</span>
            <span class="detail-value">{{ project.startDate || '-' }}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">结束日期</span>
            <span class="detail-value">{{ project.endDate || '-' }}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">预算</span>
            <span class="detail-value">{{ project.budget ? `¥${project.budget}` : '-' }}</span>
          </div>
        </div>
      </div>

      <div class="detail-section">
        <h3>项目描述</h3>
        <div class="detail-desc">{{ project.description || '暂无描述' }}</div>
      </div>

      <div class="detail-section">
        <h3>项目资料</h3>
        <div class="material-upload-section">
          <div class="upload-header">
            <span>资料上传</span>
            <CustomSelect
              v-model="materialType"
              placeholder="选择资料类型"
              :options="materialOptions"
            />
            <FileDropArea
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.mp4,.avi,.mov"
              :file-name="selectedFile?.name"
              @change="handleFileSelect"
            />
            <button class="btn-primary" @click="uploadMaterial" :disabled="!selectedFile || !materialType">
              上传
            </button>
          </div>
          <div class="material-list">
            <div v-if="scanFailed" class="empty-state" role="alert">
              资料加载失败
              <button class="btn-secondary btn-sm" @click="loadProjectMaterials">重试</button>
            </div>
            <div v-else-if="materials.length === 0" class="empty-state">
              暂无项目资料
            </div>
            <div
              v-for="material in materials"
              :key="material.type + '/' + material.name"
              class="material-item"
            >
              <div class="material-info">
                <span class="material-type">{{ material.type }}</span>
                <span class="material-name">{{ material.name }}</span>
                <span class="material-date">{{ material.uploadDate }}</span>
              </div>
              <div class="material-actions">
                <button class="btn-sm btn-preview" @click="previewMaterial(material)" title="预览资料">预览</button>
                <button class="btn-sm" @click="downloadMaterial(material)" title="下载">下载</button>
                <button class="btn-sm btn-danger" @click="deleteMaterial(material)" title="删除">删除</button>
              </div>
            </div>
          </div>
        </div>
      </div>

    <!-- 文件预览：统一由 FilePreviewPanel 组件承担加载与鉴权 -->
    <FilePreviewPanel
      v-model="showPreview"
      source="project"
      :owner-name="project?.name || ''"
      :file-name="previewTarget.fileName"
      :material-type="previewTarget.materialType"
    />

      <div class="detail-section">
        <div class="section-header-with-action cert-heading">
          <h3>关联证书<span v-if="certBatch"> · {{ certBatch.name }}</span></h3>
          <RouterLink :to="{ path: '/reports', query: { project: project.id, sheet: 'batches' } }">查看全部批次</RouterLink>
        </div>
        <div v-if="projectCertStats.total > 0" class="cert-metrics">
          <button type="button" class="cert-metric" title="在证书管理中查看本项目当前批次证书" @click="goCerts()">
            <span class="num">{{ projectCertStats.total }}</span>
            <span class="lbl">本批证书</span>
          </button>
          <button
            type="button"
            class="cert-metric"
            v-for="a in projectCertStats.byAward"
            :key="a.award"
            :title="`在证书管理中查看「${a.award}」`"
            @click="goCerts({ award: a.award })"
          >
            <span class="num">{{ a.count }}</span>
            <span class="lbl">{{ a.award }}</span>
          </button>
          <button
            type="button"
            class="cert-metric"
            title="在证书管理中查看缺作品名的证书"
            @click="goCerts({ missingWorkName: 1 })"
          >
            <span class="num">{{ projectCertStats.missingWorkName }}</span>
            <span class="lbl">缺作品名</span>
          </button>
        </div>
        <div v-else class="empty-state">{{ certBatch ? '本批次没有关联此项目的证书，点击「查看全部批次」核对其他批次。' : '暂无证书，可在「证书管理」导入时选择归属本项目。' }}</div>
      </div>

      <div class="detail-section">
        <div class="section-header-with-action">
          <h3>关联机构</h3>
          <button class="btn-primary btn-sm" @click="showAddOrgModal = true">
            添加机构
          </button>
        </div>
        <div class="linked-list">
          <div v-if="projectOrgs.length === 0" class="empty-state">
            暂无关联机构
          </div>
          <div
            v-for="org in projectOrgs"
            :key="org.id"
            class="linked-item"
          >
            <div @click="$router.push(`/organizations/${org.id}`)">
              <span class="linked-item-name">{{ org.name }}</span>
              <span class="linked-item-meta">{{ org.type || '-' }}</span>
            </div>
            <button class="btn-sm btn-danger" @click.stop="removeOrgFromProject(org.id)">移除</button>
          </div>
        </div>
      </div>

      <div class="detail-section">
        <h3>操作</h3>
        <div class="detail-actions">
          <button class="btn-primary" @click="$router.push(`/projects/${project.id}/edit`)">
            编辑项目
          </button>
          <button class="btn-secondary" @click="sedimentKnowledge">
            沉淀为知识
          </button>
          <button class="btn-danger" @click="confirmDelete">
            删除项目
          </button>
        </div>
      </div>

      <!-- 添加机构模态框 -->
      <div v-if="showAddOrgModal" class="modal-overlay active" @click.self="showAddOrgModal = false">
        <div class="modal-content">
          <div class="modal-header">
            <h3>添加关联机构</h3>
            <button class="modal-close" @click="showAddOrgModal = false">&times;</button>
          </div>
          <div class="modal-body">
            <div v-if="availableOrgs.length === 0" class="empty-state">
              暂无可关联的机构
            </div>
            <div v-else class="org-select-list">
              <div
                v-for="org in availableOrgs"
                :key="org.id"
                class="org-select-item"
                @click="addOrgToProject(org.id)"
              >
                <span class="org-name">{{ org.name }}</span>
                <span class="org-type">{{ org.type || '-' }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useProjectStore, useOrganizationStore } from '../stores'
import { useCertificateStore } from '../stores/certificate'
import { fetchWithAuth, getBlob } from '../services/http.js'
import { useEntityMaterials } from '../composables/useEntityMaterials'
import FileDropArea from '../components/FileDropArea.vue'
import { parseOrgIds, knowledgeSedimentRoute } from '../utils/dataHelpers'
import CustomSelect from '../components/CustomSelect.vue'
import FilePreviewPanel from '../components/FilePreviewPanel.vue'
import { useToast } from '../composables/useToast'
import { useConfirmDialog } from '../composables/useConfirmDialog'

const { success, error, warning } = useToast()
const { confirm } = useConfirmDialog()

const route = useRoute()
const router = useRouter()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()
const certStore = useCertificateStore()

const project = computed(() => projectStore.loaded ? projectStore.getProjectById(route.params.id) : null)

const projectOrgs = computed(() => {
  if (!project.value) return []
  const orgIds = parseOrgIds(project.value.orgIds)
  return orgStore.organizations.filter(org => orgIds.includes(org.id))
})

const certBatch = computed(() => certStore.sessions.find(batch => batch.id === certStore.activeSessionId))
const projectCertStats = computed(() => certStore.getCertStats({ projectId: project.value?.id }))

// 「关联证书」各指标可点击 → 跳证书管理，并按本项目（+奖项/缺作品名）预置筛选
const goCerts = (extra = {}) => {
  const query = { projectId: project.value?.id || '', sessionId: certBatch.value?.id }
  if (extra.award) query.award = extra.award
  if (extra.missingWorkName) query.missingWorkName = '1'
  router.push({ path: '/certificates', query })
}

// 项目资料相关
const materialType = ref('')
const selectedFile = ref(null)
const uploadTitle = ref('')
const loadingDetail = ref(true)
const showPreview = ref(false)
const {
  materials, materialOptions, scanFailed, loadMaterialTypes, resetMaterials, refresh: loadProjectMaterials
} = useEntityMaterials('project', project)
const showAddOrgModal = ref(false)
const availableOrgs = computed(() => {
  if (!project.value) return []
  const linkedOrgIds = projectOrgs.value.map(o => o.id)
  return orgStore.organizations.filter(org => !linkedOrgIds.includes(org.id))
})

watch(
  () => route.name === 'ProjectDetail' ? route.params.id : null,
  async (id, _, onCleanup) => {
    if (!id) return
    let cancelled = false
    onCleanup(() => { cancelled = true })
    loadingDetail.value = true
    showPreview.value = false
    showAddOrgModal.value = false
    resetMaterials()
    materialType.value = ''
    selectedFile.value = null
    await Promise.all([
      projectStore.loadProjects(), orgStore.loadOrganizations(),
      certStore.loadCertificates(), loadMaterialTypes()
    ])
    if (cancelled) return
    loadingDetail.value = false
    if (projectStore.loaded) await loadProjectMaterials()
  },
  { immediate: true }
)

const confirmDelete = async () => {
  const confirmed = await confirm({
    title: '删除确认',
    message: `确定要删除项目"${project.value.name}"吗？此操作不可恢复。`,
    type: 'danger'
  })

  if (confirmed) {
    await projectStore.deleteProject(project.value.id)
    success('删除成功')
    router.push('/projects')
  }
}

// 沉淀为知识：带着本项目跳进知识表单，自动预填关联与标题前缀
const sedimentKnowledge = () => {
  if (!project.value) return
  router.push(knowledgeSedimentRoute('project', { id: project.value.id, name: project.value.name }))
}

const addOrgToProject = async (orgId) => {
  if (!project.value || !orgId) return

  const currentOrgIds = parseOrgIds(project.value.orgIds)
  if (!currentOrgIds.includes(orgId)) {
    currentOrgIds.push(orgId)
  }

  await projectStore.updateProject(project.value.id, { orgIds: currentOrgIds })
  await projectStore.loadProjects()
  await orgStore.loadOrganizations()
  success('机构关联成功')
  showAddOrgModal.value = false
}

const removeOrgFromProject = async (orgId) => {
  const confirmed = await confirm({
    title: '移除确认',
    message: '确定要移除该机构的关联吗？',
    type: 'warning'
  })

  if (!confirmed) return

  const currentOrgIds = parseOrgIds(project.value.orgIds).filter(id => id !== orgId)

  await projectStore.updateProject(project.value.id, { orgIds: currentOrgIds })
  await projectStore.loadProjects()
  await orgStore.loadOrganizations()
  success('机构已移除')
}

// 资料上传相关函数

const handleFileSelect = (event) => {
  const file = event.target.files[0]
  if (file) {
    selectedFile.value = file
  }
}

const uploadMaterial = async () => {
  if (!materialType.value) {
    warning('请选择资料类型')
    return
  }
  if (!selectedFile.value) {
    warning('请选择文件')
    return
  }

  const formData = new FormData()
  formData.append('file', selectedFile.value)
  formData.append('projectName', project.value.name)
  formData.append('materialType', materialType.value)
  if (uploadTitle.value.trim()) {
    formData.append('title', uploadTitle.value.trim())
  }

  try {
    const response = await fetchWithAuth('/api/upload', {
      method: 'POST',
      body: formData
    })
    const result = await response.json()

    if (result.success || result.message?.includes('uploaded successfully')) {
      success('资料上传成功')
      loadProjectMaterials()
      materialType.value = ''
      selectedFile.value = null
    } else {
      error(`上传失败：${result.message || '未知错误'}`)
    }
  } catch (e) {
    console.error('上传失败:', e)
    error('上传失败，请重试')
  }
}

const downloadMaterial = async (material) => {
  try {
    const url = `/api/download-project-material?projectName=${encodeURIComponent(project.value.name)}&fileName=${encodeURIComponent(material.name)}&materialType=${encodeURIComponent(material.type || material.materialType || '')}`
    const blob = await getBlob(url)
    const objUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objUrl
    link.download = material.name
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(objUrl)
  } catch (e) {
    console.error('下载资料失败:', e)
    error(e?.message || '下载失败，请重试')
  }
}

const deleteMaterial = async (material) => {
  const owner = project.value
  const confirmed = await confirm({
    title: '删除确认',
    message: '确定要删除这个资料吗？',
    type: 'warning'
  })

  if (!confirmed || owner !== project.value) return
  try {
    const response = await fetchWithAuth('/api/delete-project-material', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectName: project.value.name,
        fileName: material.name,
        materialType: material.type || material.materialType || ''
      })
    })
    const result = await response.json()

    if (result.success) {
      success('删除成功')
      loadProjectMaterials()
    } else {
      error(`删除失败：${result.message}`)
    }
  } catch (e) {
    console.error('删除失败:', e)
    error('删除失败，请重试')
  }
}

// 文件预览：媒体加载、鉴权与文本提取统一交给 FilePreviewPanel 组件
const previewTarget = ref({ fileName: '', materialType: '' })

const previewMaterial = (material) => {
  previewTarget.value = {
    fileName: material.name,
    materialType: material.type || material.materialType || ''
  }
  showPreview.value = true
}

</script>

<style scoped>
.title-input {
  flex: 1 1 170px;
  min-width: 120px;
  padding: 6px 10px;
  border: 1px solid var(--line, #d8cfc0);
  border-radius: 6px;
  background: var(--paper, #fbf8f1);
  color: var(--ink, #2b2b2b);
  font-size: 13px;
}
.title-input:focus {
  outline: none;
  border-color: var(--cinnabar, #b03a2e);
}
.project-detail-page {
  padding: 24px;
}

.detail-content {
  max-width: 900px;
  width: 100%;
  margin: 0;
  background: var(--bg-primary);
  border-radius: 12px;
  padding: 24px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 24px;
}

.page-header h2 {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  color: var(--text-primary);
}

.detail-section { margin-bottom: 32px; }

.detail-section:last-child { margin-bottom: 0; }

.detail-section h3 {
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 16px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-light);
}

.section-header-with-action {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.section-header-with-action h3 {
  margin: 0;
  padding-bottom: 0;
  border-bottom: none;
}

.detail-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
}

.detail-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.detail-item.full-width { grid-column: 1 / -1; }

.detail-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.detail-value {
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
}

.status-badge {
  display: inline-block;
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 500;
}

.status-筹备中 { background: #e6f7ff; color: #1890ff; }
.status-进行中 { background: #e6fffb; color: #13c2c2; }
.status-已结束 { background: #f5f5f5; color: #999; }
.status-已归档 { background: #f6ffed; color: #52c41a; }

.detail-desc {
  font-size: 14px;
  color: var(--text-primary);
  line-height: 1.6;
  white-space: pre-wrap;
}

.linked-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.linked-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: var(--bg-secondary);
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s;
  gap: 12px;
}

.linked-item > div {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
}

.linked-item:hover { background: var(--bg-hover); }

.linked-item-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}

.linked-item-meta { font-size: 12px; color: var(--text-secondary); }

.linked-item .btn-sm {
  flex-shrink: 0;
}

.detail-actions { display: flex; gap: 10px; flex-wrap: wrap; }

.empty-state {
  padding: 40px 20px;
  text-align: center;
  color: var(--text-secondary);
  font-size: 14px;
}

.material-upload-section {
  background: var(--bg-secondary);
  border-radius: 8px;
  padding: 16px;
}

.upload-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
}

.upload-header span {
  font-weight: 500;
  color: var(--text-primary);
}

.upload-select {
  max-width: 160px;
  min-width: 120px;
}

.material-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.material-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px;
  background: var(--bg-primary);
  border-radius: 8px;
  border: 1px solid var(--border-light);
}

.material-info {
  display: flex;
  gap: 16px;
  align-items: center;
  min-width: 0;
  overflow: hidden;
}

.material-type {
  font-weight: 500;
  color: var(--accent);
  min-width: 80px;
}

.material-name {
  color: var(--text-primary);
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.material-date {
  color: var(--text-secondary);
  font-size: 13px;
}

.material-actions {
  display: flex;
  gap: 8px;
}

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  background: var(--bg-primary);
  border-radius: 12px;
  width: 90%;
  max-width: 500px;
  max-height: 80vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-light);
}

.modal-header h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.modal-close {
  background: none;
  border: none;
  font-size: 24px;
  cursor: pointer;
  color: var(--text-secondary);
  padding: 0;
  line-height: 1;
}

.modal-close:hover {
  color: var(--text-primary);
}

.modal-body {
  padding: 20px;
  overflow-y: auto;
  flex: 1;
}

.org-select-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.org-select-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background: var(--bg-secondary);
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.org-select-item:hover {
  background: var(--accent-light);
  border-color: var(--accent);
}

.org-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}

.org-type {
  font-size: 12px;
  color: var(--text-secondary);
}

[data-theme="dark"] .status-筹备中 { background: rgba(96, 165, 250, 0.15); color: #60a5fa; border: 1px solid rgba(96, 165, 250, 0.3); }
[data-theme="dark"] .status-进行中 { background: rgba(45, 212, 191, 0.15); color: #2dd4bf; border: 1px solid rgba(45, 212, 191, 0.3); }
[data-theme="dark"] .status-已结束 { background: var(--bg-tertiary); color: var(--text-secondary); border: 1px solid var(--border); }
[data-theme="dark"] .status-已归档 { background: rgba(52, 211, 153, 0.15); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3); }

.btn-preview {
  background: var(--bg-secondary, #f1f5f9);
  color: var(--text-primary, #0f172a);
  border: 1px solid var(--border-light, #e2e8f0);
  padding: 4px 12px;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s;
}

.btn-preview:hover {
  background: var(--primary-light, #dbeafe);
  color: var(--primary, #2563eb);
  border-color: var(--primary, #2563eb);
}

.cert-heading { flex-wrap: wrap; gap: 10px; }
.cert-heading span { font-weight: 400; color: var(--text-secondary); overflow-wrap: anywhere; font-size: 14px; }
.cert-heading a { color: var(--accent); font-size: 14px; font-weight: 600; }
.cert-metrics { display: flex; flex-wrap: wrap; gap: 16px; }
.cert-metric { display: flex; flex-direction: column; align-items: center; min-width: 88px; padding: 12px 16px; background: var(--bg-secondary); border: 1px solid transparent; border-radius: 8px; font: inherit; color: inherit; cursor: pointer; transition: all 0.15s; }
.cert-metric:hover { border-color: var(--accent); background: var(--bg-hover); }
.cert-metric .num { font-size: 22px; font-weight: 700; color: var(--cinnabar, #b0392b); }
.cert-metric .lbl { font-size: 12px; color: var(--text-secondary); margin-top: 4px; }

</style>
