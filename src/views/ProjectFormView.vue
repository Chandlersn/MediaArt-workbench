<template>
  <div class="project-form-page desk-page">
    <PageHeader :title="isEdit ? '编辑项目' : '新建项目'">
      <template #actions>
        <button class="btn-secondary" @click="$router.push('/projects')"><WorkspaceIcon name="back" :size="16" />返回列表</button>
      </template>
    </PageHeader>

    <div class="form-page-content">
      <div class="form-section">
        <h3>基本信息</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>项目名称 *</label>
            <input
              v-model="formData.name"
              type="text"
              class="form-input"
              placeholder="请输入项目名称"
            />
          </div>
          <div class="form-group">
            <label>项目类型 *</label>
            <CustomSelect aria-label="类型" v-model="formData.type" style="width:100%">
              <option value="">请选择</option>
              <option value="艺术展演">艺术展演</option>
              <option value="比赛活动">比赛活动</option>
              <option value="培训活动">培训活动</option>
              <option value="展览活动">展览活动</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <label>项目状态</label>
            <CustomSelect aria-label="状态" v-model="formData.status" style="width:100%">
              <option value="筹备中">筹备中</option>
              <option value="进行中">进行中</option>
              <option value="已结束">已结束</option>
              <option value="已归档">已归档</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <label>合作机构</label>
            <CustomSelect aria-label="合作机构"
              v-model="formData.orgIds"
              multiple
              :options="orgOptions"
              placeholder="请选择合作机构"
              style="width:100%"
            />
          </div>
          <div class="form-group">
            <label>项目负责人</label>
            <input
              v-model="formData.manager"
              type="text"
              class="form-input"
              placeholder="请输入负责人姓名"
            />
          </div>
          <div class="form-group">
            <label>开始日期</label>
            <input
              v-model="formData.startDate"
              type="date"
              class="form-input"
            />
          </div>
          <div class="form-group">
            <label>结束日期</label>
            <input
              v-model="formData.endDate"
              type="date"
              class="form-input"
            />
          </div>
          <div class="form-group">
            <label>预算</label>
            <input
              v-model="formData.budget"
              type="number"
              min="0"
              step="any"
              class="form-input"
              placeholder="请输入项目预算"
            />
          </div>
        </div>
      </div>

      <div class="form-section">
        <h3>项目描述</h3>
        <div class="form-group">
          <textarea
            v-model="formData.description"
            class="form-input"
            placeholder="请输入项目描述"
            rows="4"
          ></textarea>
        </div>
      </div>

      <StageEditor v-if="formReady" project :names="formData.stageNames" :common="commonStages"
        :busy="saving" :save="setStages" />
      <ExtraFieldsEditor v-if="formReady" v-model="custom.rows" v-model:defaults="custom.defaults" scope="projects" :disabled="saving" />

      <div class="form-actions">
        <button class="btn-secondary" @click="$router.push('/projects')">
          取消
        </button>
        <button v-if="!isEdit && userStore.can('players', 'view') && userStore.can('players', 'edit')"
          class="btn-secondary" @click="handleSave(true)" :disabled="submitDisabled">
          创建并导入报名
        </button>
        <button class="btn-primary" @click="handleSave()" :disabled="submitDisabled">
          {{ isEdit ? '保存修改' : '创建项目' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { ref, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useProjectStore, useOrganizationStore, useUserStore } from '../stores'
import { required, validate } from '../utils/formValidator'
import { useToast } from '../composables/useToast'
import CustomSelect from '../components/CustomSelect.vue'
import ExtraFieldsEditor from '../components/ExtraFieldsEditor.vue'
import { useExtraFields } from '../composables/useExtraFields.js'
import StageEditor from '../components/StageEditor.vue'
import * as dataService from '../services/dataService.js'

const custom = useExtraFields('projects')
const { success, error, warning } = useToast()

const router = useRouter()
const route = useRoute()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()
const userStore = useUserStore()

const isEdit = computed(() => !!route.params.id)
const formReady = ref(false)
const saving = ref(false)
const commonStages = ref([])
function setStages(names) { formData.value.stageNames = names }

const formData = ref({
  name: '',
  type: '',
  status: '筹备中',
  orgIds: [],
  stageNames: [],
  manager: '',
  startDate: '',
  endDate: '',
  budget: '',
  description: ''
})

const orgOptions = computed(() =>
  (orgStore.organizations || []).map(o => ({ value: o.id, label: o.name }))
)
const submitDisabled = computed(() => !formReady.value || saving.value || projectStore.loading ||
  !formData.value.name.trim() || !formData.value.type)

onMounted(async () => {
  if (!isEdit.value) userStore.loadPermissions()
  await Promise.all([orgStore.loadOrganizations(), projectStore.loadProjects()])
  if (!orgStore.loaded || !projectStore.loaded) { error('表单数据加载失败，请刷新后重试'); return }

  const project = isEdit.value ? projectStore.getProjectById(route.params.id) : null
  if (isEdit.value) {
    if (!project) { error('项目不存在，请返回列表'); return }
    if (project) {
      formData.value = {
        id: project.id,
        stageNames: project.stageNames || [],
        name: project.name || '',
        type: project.type || '',
        status: project.status || '筹备中',
        orgIds: Array.isArray(project.orgIds) ? project.orgIds : (typeof project.orgIds === 'string' ? (() => { try { const p = JSON.parse(project.orgIds); return Array.isArray(p) ? p : [] } catch { return [] } })() : []),
        manager: project.manager || '',
        startDate: project.startDate || '',
        endDate: project.endDate || '',
        budget: project.budget ?? '',
        description: project.description || ''
      }
    }
  }
  try {
    await Promise.all([custom.prepare(project), dataService.load(['config'])])
    commonStages.value = dataService.getData('config').stages || []
    formReady.value = true
  } catch (e) { error(e.message) }
})

const handleSave = async (importAfterSave = false) => {
  if (submitDisabled.value) return
  const { valid, errors } = validate({
    name: [() => required(formData.value.name, '项目名称')],
    type: [() => required(formData.value.type, '项目类型')],
    budget: [() => formData.value.budget < 0 ? '预算应为非负数字' : '']
  })

  if (!valid) {
    const firstError = Object.values(errors)[0]
    warning(firstError)
    return
  }

  saving.value = true
  try {
    const { fields, defaults } = custom.collect()
    const budget = formData.value.budget === '' ? null : formData.value.budget
    const saved = await projectStore.saveProject({ ...formData.value, budget, extraFields: fields }, defaults)
    success('保存成功')
    if (importAfterSave) {
      const org = saved.orgIds?.length === 1 ? saved.orgIds[0] : undefined
      await router.push({ path: '/intake', query: { project: saved.id, org } })
    } else {
      await router.push('/projects')
    }
  } catch (e) {
    console.error('保存失败:', e)
    error(`保存失败：${e.message}`)
  } finally { saving.value = false }
}
</script>
