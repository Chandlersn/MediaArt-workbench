<template>
  <div class="project-form-page desk-page">
    <PageHeader
      :title="isEdit ? '编辑项目' : '新建项目'"
      :description="isEdit ? '' : '选择活动、填写项目名称即可创建，其余信息可稍后补充。'"
    >
      <template #actions>
        <button class="btn-secondary" @click="cancel">
          <WorkspaceIcon name="back" :size="16" />{{ fromGuide ? '返回概览' : '返回列表' }}
        </button>
      </template>
    </PageHeader>

    <div v-if="loadError" class="load-problem" role="alert">
      <span>{{ loadError }}</span>
      <button class="btn-secondary btn-sm" @click="loadForm">重新加载</button>
    </div>
    <p v-else-if="!formReady" role="status">正在读取项目和表单设置…</p>
    <div v-if="!isEdit || formReady" class="form-page-content">
      <ProjectScenePicker
        v-if="!isEdit"
        :scene="scene"
        :rows="formReady ? custom.rows : []"
        :busy="saving"
        :limited="fieldsLimited"
        :custom-stages="customStages"
        @select="selectScene"
        @clear="usingScene = false"
        @fields="showSceneFields"
      />
      <div class="form-section">
        <h3>基本信息</h3>
        <div class="form-grid">
          <div class="form-group">
            <label for="project-name">项目名称 *</label>
            <input
              id="project-name"
              v-model="formData.name"
              type="text"
              required
              class="form-input"
              placeholder="请输入项目名称"
            />
          </div>
          <div class="form-group">
            <label>项目类型 *</label>
            <CustomSelect
              aria-label="类型"
              v-model="formData.type"
              :disabled="saving"
              style="width: 100%"
              :options="typeOptions"
              @change="onTypeChange"
            />
          </div>
          <div class="form-group">
            <label>合作机构 <span v-if="!isEdit" class="optional">选填</span></label>
            <CustomSelect
              aria-label="合作机构"
              v-model="formData.orgIds"
              multiple
              :options="orgOptions"
              :disabled="!isEdit && !orgOptions.length"
              :placeholder="
                formReady && !orgOptions.length ? '暂无机构，可稍后添加' : '请选择合作机构'
              "
              style="width: 100%"
            />
          </div>
        </div>
      </div>

      <button
        v-if="!isEdit"
        type="button"
        class="details-toggle"
        aria-label="更多设置"
        aria-controls="project-details"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <WorkspaceIcon name="sliders" :size="17" />
        <strong>更多设置</strong>
        <span
          >状态、负责人、日期、预算、描述、项目阶段与自定义字段{{
            custom.rows.length ? '（' + custom.rows.length + ' 项）' : ''
          }}</span
        >
        <WorkspaceIcon name="expand" :size="16" class="disclosure" />
      </button>
      <div id="project-details" v-show="isEdit || expanded">
        <div class="form-section">
          <div class="form-grid">
            <div class="form-group">
              <label>项目状态</label>
              <CustomSelect aria-label="状态" v-model="formData.status" style="width: 100%">
                <option value="筹备中">筹备中</option>
                <option value="进行中">进行中</option>
                <option value="已结束">已结束</option>
                <option value="已归档">已归档</option>
              </CustomSelect>
            </div>
            <div class="form-group">
              <label for="project-manager">项目负责人</label>
              <input
                id="project-manager"
                v-model="formData.manager"
                type="text"
                class="form-input"
                placeholder="请输入负责人姓名"
              />
            </div>
            <div class="form-group">
              <label for="project-start">开始日期</label>
              <input
                id="project-start"
                v-model="formData.startDate"
                type="date"
                class="form-input"
              />
            </div>
            <div class="form-group">
              <label for="project-end">结束日期</label>
              <input id="project-end" v-model="formData.endDate" type="date" class="form-input" />
            </div>
            <div class="form-group">
              <label for="project-budget">预算</label>
              <input
                id="project-budget"
                ref="budgetInput"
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
              aria-label="项目描述"
              v-model="formData.description"
              class="form-input"
              placeholder="请输入项目描述"
              rows="4"
            ></textarea>
          </div>
        </div>

        <StageEditor
          v-if="formReady"
          project
          :names="formData.stageNames"
          :common="commonStages"
          :busy="saving"
          :save="setStages"
        />
        <div v-if="formReady" ref="fieldsSection" tabindex="-1">
          <ExtraFieldsEditor
            v-model="custom.rows"
            v-model:defaults="custom.defaults"
            scope="projects"
            :disabled="saving"
          />
        </div>
      </div>

      <div class="form-actions">
        <p v-if="!isEdit && formReady" class="project-hint" role="status">
          <template v-if="startIntake"
            >下一步导入报名表，系统会自动选中新项目{{
              formData.orgIds.length === 1 ? '和所选机构' : ''
            }}。</template
          >
          <template v-else-if="fromGuide"
            >创建后返回概览，自动选中新项目{{ canImport ? '，可继续录入选手' : '' }}。</template
          >
          <template v-else
            >项目状态为「{{ formData.status }}」，报名默认从「{{ firstStage }}」开始。</template
          >
        </p>
        <button class="btn-secondary" @click="cancel">取消</button>
        <button
          v-for="action in saveActions"
          :key="action.label"
          :class="action.primary ? 'btn-primary' : 'btn-secondary'"
          @click="handleSave(action.intake)"
          :disabled="submitDisabled"
        >
          {{ action.label }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { ref, onMounted, computed, nextTick, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useProjectStore, useOrganizationStore, useUserStore } from '../stores'
import { required, validate } from '../utils/formValidator'
import { useToast } from '../composables/useToast'
import CustomSelect from '../components/CustomSelect.vue'
import ExtraFieldsEditor from '../components/ExtraFieldsEditor.vue'
import { useExtraFields } from '../composables/useExtraFields.js'
import StageEditor from '../components/StageEditor.vue'
import { stagesFor } from '../utils/stages.js'
import ProjectScenePicker from '../components/ProjectScenePicker.vue'
import { applySceneFields, projectScenes, sceneFor } from '../utils/projectScenes.js'
import * as dataService from '../services/dataService.js'

const custom = useExtraFields('projects')
const { success, error, warning } = useToast()

const router = useRouter()
const route = useRoute()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()
const userStore = useUserStore()

const isEdit = computed(() => !!route.params.id)
const expanded = ref(false)
const budgetInput = ref(null)
const canImport = computed(
  () => !isEdit.value && userStore.can('players', 'view') && userStore.can('players', 'edit')
)
const fromGuide = computed(() => !isEdit.value && ['guide', 'intake'].includes(route.query.next))
const cancel = () => router.push(fromGuide.value ? '/' : '/projects')
const startIntake = computed(() => canImport.value && route.query.next === 'intake')
const saveActions = computed(() => {
  const save = {
    label: isEdit.value ? '保存修改' : '创建项目',
    primary: !startIntake.value,
    intake: false
  }
  if (!canImport.value) return [save]
  const intake = { label: '创建并导入报名', primary: startIntake.value, intake: true }
  return startIntake.value ? [save, intake] : [intake, save]
})
const formReady = ref(false)
const saving = ref(false)
const commonStages = ref([])
const customStages = ref(false)
function setStages(names) {
  customStages.value = true
  formData.value.stageNames = names
}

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

const typeOptions = [
  { value: '', label: '请选择' },
  ...projectScenes.map(({ type }) => ({ value: type, label: type }))
]
const usingScene = ref(false)
const scene = computed(() =>
  !isEdit.value && usingScene.value ? sceneFor(formData.value.type) : undefined
)
const sceneRows = ref([])
const fieldsLimited = ref(false)
const fieldsSection = ref(null)

function selectScene(type) {
  formData.value.type = type
  usingScene.value = true
}

function onTypeChange(type) {
  if (!type) usingScene.value = false
}

// Wait for shared defaults even when the user picks an activity while the form is loading.
watch([scene, formReady], ([current, ready]) => {
  if (!ready || isEdit.value) return
  if (!customStages.value) formData.value.stageNames = current ? [...current.stages] : []
  const update = applySceneFields(custom.rows, sceneRows.value, current)
  custom.rows = update.rows
  sceneRows.value = update.added
  fieldsLimited.value = update.limited
})

async function showSceneFields() {
  expanded.value = true
  await nextTick()
  const section = fieldsSection.value
  if (!section || !scene.value) return
  const target = section.querySelector(
    scene.value.fields.map(field => `[aria-label="${field.name}"]`).join(',')
  )
  const entry = target || section
  entry.focus({ preventScroll: true })
  entry.scrollIntoView({ block: 'center' })
}

const orgOptions = computed(() =>
  (orgStore.organizations || []).map(o => ({ value: o.id, label: o.name }))
)
const firstStage = computed(() => stagesFor(formData.value, commonStages.value)[0])
const submitDisabled = computed(
  () =>
    !formReady.value ||
    saving.value ||
    projectStore.loading ||
    !formData.value.name.trim() ||
    !formData.value.type
)

const loadError = ref('')
onMounted(loadForm)
async function loadForm() {
  loadError.value = ''
  try {
    await prepareForm()
  } catch {
    loadError.value = isEdit.value
      ? '无法加载项目设置。请重新加载后再编辑。'
      : '无法加载项目设置，暂时不能保存。重新加载会保留已填写的内容。'
  }
}

async function prepareForm() {
  await Promise.all([
    orgStore.loadOrganizations(),
    projectStore.loadProjects(),
    !isEdit.value && userStore.loadPermissions()
  ])
  if (!orgStore.loaded || !projectStore.loaded) {
    throw new Error('无法加载项目或机构')
  }

  const project = isEdit.value ? projectStore.getProjectById(route.params.id) : null
  if (isEdit.value) {
    if (!project) {
      loadError.value = '项目不存在，请返回列表。'
      return
    }
    formData.value = {
      id: project.id,
      stageNames: project.stageNames || [],
      name: project.name || '',
      type: project.type || '',
      status: project.status || '筹备中',
      orgIds: Array.isArray(project.orgIds)
        ? project.orgIds
        : typeof project.orgIds === 'string'
          ? (() => {
              try {
                const p = JSON.parse(project.orgIds)
                return Array.isArray(p) ? p : []
              } catch {
                return []
              }
            })()
          : [],
      manager: project.manager || '',
      startDate: project.startDate || '',
      endDate: project.endDate || '',
      budget: project.budget ?? '',
      description: project.description || ''
    }
  }
  await Promise.all([custom.prepare(project), dataService.load(['config'])])
  commonStages.value = dataService.getData('config').stages || []
  formReady.value = true
}

const handleSave = async (importAfterSave = false) => {
  if (submitDisabled.value || (importAfterSave && !canImport.value)) return
  const { valid, errors } = validate({
    name: [() => required(formData.value.name, '项目名称')],
    type: [() => required(formData.value.type, '项目类型')],
    budget: [() => (formData.value.budget < 0 ? '预算应为非负数字' : '')]
  })

  if (!valid) {
    if (errors.budget) {
      expanded.value = true
      await nextTick()
      budgetInput.value?.focus()
    }
    const firstError = Object.values(errors)[0]
    warning(firstError)
    return
  }

  let extra
  try {
    extra = custom.collect()
  } catch (e) {
    expanded.value = true
    warning(e.message)
    return
  }
  saving.value = true
  try {
    const { fields, defaults } = extra
    const budget = formData.value.budget === '' ? null : formData.value.budget
    const saved = await projectStore.saveProject(
      { ...formData.value, budget, extraFields: fields },
      defaults
    )
    success('保存成功')
    if (importAfterSave) {
      const org = saved.orgIds?.length === 1 ? saved.orgIds[0] : undefined
      await router.push({ path: '/intake', query: { project: saved.id, org } })
    } else if (fromGuide.value) {
      await router.push({ path: '/', query: { project: saved.id } })
    } else {
      await router.push('/projects')
    }
  } catch (e) {
    console.error('保存失败:', e)
    error(`保存失败：${e.message}`)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.load-problem {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 16px;
  padding: 12px 16px;
  line-height: 1.6;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  color: var(--warning);
}
.details-toggle {
  display: grid;
  grid-template-columns: auto auto 1fr auto;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 13px 15px;
  color: var(--text-primary);
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 12px;
  cursor: pointer;
  text-align: left;
  font-size: 14px;
}
.details-toggle:hover,
.details-toggle:focus-visible {
  border-color: var(--accent);
}
.details-toggle[aria-expanded='true'] {
  margin-bottom: 20px;
}
.details-toggle[aria-expanded='true'] .disclosure {
  transform: rotate(180deg);
}
.details-toggle svg {
  color: var(--accent);
}
.details-toggle span,
.project-hint,
.optional {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.optional {
  font-size: 12px;
  margin-left: 4px;
}
.project-hint {
  flex: 1 1 280px;
  align-self: center;
  margin: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 640px) {
  .details-toggle {
    grid-template-columns: auto 1fr auto;
    gap: 4px 8px;
  }
  .details-toggle span {
    grid-row: 2;
    grid-column: 2 / -1;
  }
  .project-hint {
    flex-basis: 100%;
  }
}
</style>
