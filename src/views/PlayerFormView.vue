<template>
  <div class="player-form-page desk-page">
    <PageHeader :title="isEdit ? '编辑选手' : '添加选手'">
      <template #actions>
        <button class="btn-secondary" @click="$router.push(taskReturn || '/players')">
          <WorkspaceIcon name="back" :size="16" />{{ taskReturn?.path === '/' ? '返回重复报名' : '返回列表' }}
        </button>
      </template>
    </PageHeader>

    <div class="form-page-content">
      <div v-if="scheduled.length" class="schedule-note" role="status">
        <strong>该选手已有出场编排</strong>
        <span>改动姓名、机构、类别、等级、项目或赛段后，需要在赛事现场核对。另报项目请新增报名。</span>
        <RouterLink v-for="slot in scheduled" :key="slot.id" :to="reviewRoute(slot)">
          查看{{ slot.projectName }} · {{ slot.stage }} · {{ String(slot.position).padStart(3, '0') }} 号
        </RouterLink>
      </div>
      <div class="form-section">
        <h3>基本信息</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>姓名 *</label>
            <input v-model="formData.name" type="text" class="form-input" placeholder="请输入姓名" />
          </div>
          <div class="form-group">
            <label>性别 *</label>
            <CustomSelect aria-label="性别" v-model="formData.gender" style="width:100%">
              <option value="男">男</option>
              <option value="女">女</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <ArtCategorySelect v-model="formData.category" :names="categoryNames" :disabled="!formReady || saving" />
          </div>
          <div class="form-group">
            <label>专业等级</label>
            <input v-model="formData.level" type="text" class="form-input" placeholder="请输入专业等级" />
          </div>
          <div class="form-group">
            <label>所属项目</label>
            <CustomSelect aria-label="所属项目" v-model="formData.projectId" style="width:100%">
              <option value="">请选择项目</option>
              <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <label>所属机构</label>
            <CustomSelect aria-label="所属机构" v-model="formData.orgId" style="width:100%">
              <option value="">请选择机构</option>
              <option v-for="o in organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <label>联系电话</label>
            <input v-model="formData.phone" type="text" class="form-input" placeholder="请输入联系电话" />
          </div>
          <div class="form-group">
            <label>身份证</label>
            <input v-model="formData.idCard" type="text" class="form-input" placeholder="请输入身份证号" />
          </div>
          <div class="form-group">
            <label>当前阶段</label>
            <CustomSelect v-if="!typingStage" aria-label="阶段" :model-value="formData.stage" style="width:100%" @change="chooseStage">
              <option value="">暂不指定阶段</option>
              <option v-for="stage in stageOptions" :key="stage" :value="stage">{{ stage }}</option>
              <option value="__custom__">自定义阶段…</option>
            </CustomSelect>
            <div v-else class="custom-stage">
              <input class="form-input" v-model.trim="formData.stage" placeholder="输入本次阶段" aria-label="自定义阶段名称" maxlength="50">
              <button type="button" class="btn-secondary btn-sm" @click="chooseStage(activeStages[0])">返回列表</button>
            </div>
          </div>
        </div>
      </div>

      <div class="form-section">
        <h3>备注信息</h3>
        <div class="form-group">
          <textarea v-model="formData.note" class="form-input" placeholder="请输入备注" rows="4"></textarea>
        </div>
      </div>

      <ExtraFieldsEditor v-if="formReady" v-model="custom.rows" v-model:defaults="custom.defaults" scope="players" :disabled="saving" />

      <div class="form-actions">
        <button class="btn-secondary" @click="$router.push(taskReturn || '/players')">取消</button>
        <button class="btn-primary" @click="handleSave" :disabled="!formReady || saving || playerStore.loading || !formData.name">
          {{ isEdit ? '保存修改' : '添加选手' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { ref, onMounted, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { usePlayerStore, useProjectStore, useOrganizationStore } from '../stores'
import * as dataService from '../services/dataService.js'
import { stageError, stagesFor, withHistory } from '../utils/stages.js'
import { playerTaskReturn } from '../utils/playerTasks.js'
import { required, phone, idCard, validate } from '../utils/formValidator'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast'
import CustomSelect from '../components/CustomSelect.vue'
import ArtCategorySelect from '../components/ArtCategorySelect.vue'
import { artCategories, resolveCategory } from '../utils/artCategories.js'
import ExtraFieldsEditor from '../components/ExtraFieldsEditor.vue'
import { useExtraFields } from '../composables/useExtraFields.js'
const custom = useExtraFields('players')
const { success, error, warning } = useToast()
const { confirm } = useConfirmDialog()

const router = useRouter()
const route = useRoute()
const playerStore = usePlayerStore()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()

const editId = route.params.id
const isEdit = computed(() => !!editId)
const taskReturn = computed(() => isEdit.value && playerTaskReturn(route.query))
const formReady = ref(false)
const saving = ref(false)
const choices = ref(null)
const commonStages = ref([])
const typingStage = ref(false)
let originalStage = ''
let originalCategory = ''

const formData = ref({
  name: '',
  gender: '男',
  category: '',
  level: '',
  projectId: '',
  orgId: '',
  phone: '',
  idCard: '',
  stage: '',
  note: ''
})

const scheduled = computed(() => choices.value?.scheduledEntries || [])
const reviewRoute = slot => ({ path: '/events', query: {
  project: slot.projectId, stage: slot.stage, review: slot.id
} })
const projects = computed(() => choices.value?.projects ?? projectStore.projects)
const organizations = computed(() => choices.value?.organizations ?? orgStore.organizations)
const categoryNames = computed(() => artCategories(
  choices.value ? choices.value.artCategories : playerStore.players.map(p => p.category)))
const activeStages = computed(() => stagesFor(
  projects.value.find(p => p.id === formData.value.projectId), commonStages.value))
const stageOptions = computed(() => withHistory(activeStages.value, [originalStage, formData.value.stage]))
let manuallyChosen = false
function chooseStage(name) {
  manuallyChosen = true
  typingStage.value = name === '__custom__'
  formData.value.stage = typingStage.value ? '' : name
}
watch(() => formData.value.projectId, () => {
  if (!formReady.value || isEdit.value || typingStage.value) return
  if (manuallyChosen && (!formData.value.stage || activeStages.value.includes(formData.value.stage))) return
  manuallyChosen = false
  formData.value.stage = activeStages.value[0]
}, { flush: 'sync' })

onMounted(async () => {
  try {
    choices.value = await dataService.loadPlayerView(true, editId)
    if (!isEdit.value && choices.value && !choices.value.canCreate) throw new Error('没有新增选手权限')
    if (!choices.value) {
      await Promise.all([projectStore.loadProjects(), orgStore.loadOrganizations(), playerStore.loadPlayers()])
      if (!projectStore.loaded || !orgStore.loaded || !playerStore.loaded) {
        throw new Error('表单数据加载失败，请刷新后重试')
      }
    }
  } catch (e) {
    error(e.message)
    return
  }

  if (!isEdit.value && route.query?.project && projects.value.some(p => p.id === route.query.project)) {
    formData.value.projectId = route.query.project
  }
  const player = isEdit.value ? (choices.value ? choices.value.player : playerStore.getPlayerById(editId)) : null
  if (isEdit.value) {
    if (!player || String(player.id) !== editId) { error('选手不存在，请返回列表'); return }
    originalCategory = player.category || ''
    formData.value = {
      id: player.id,
      name: player.name || '',
      gender: player.gender || '男',
      category: originalCategory,
      level: player.level || '',
      projectId: player.projectId || '',
      orgId: player.orgId || '',
      phone: player.phone || '',
      idCard: player.idCard || '',
      stage: player.stage || '',
      note: player.note || ''
    }
  }
  try {
    await Promise.all([custom.prepare(player), choices.value && dataService.load(['config'])])
    commonStages.value = dataService.getData('config').stages || []
    originalStage = player?.stage || ''
    if (!player) formData.value.stage = activeStages.value[0]
    formReady.value = true
  } catch (e) { error(e.message) }
})

const handleSave = async () => {
  if (!formReady.value || saving.value || playerStore.loading) return
  if (editId !== route.params.id || (isEdit.value && formData.value.id !== editId)) {
    error('选手编号已变化，请刷新后重试')
    return
  }
  const category = resolveCategory(formData.value.category, categoryNames.value, originalCategory)
  const { valid, errors } = validate({
    name: [() => required(formData.value.name, '姓名')],
    gender: [() => required(formData.value.gender, '性别')],
    category: [() => required(category, '艺术类别')],
    stage: [() => typingStage.value || (formData.value.stage && formData.value.stage !== originalStage)
      ? stageError(formData.value.stage) : ''],
    phone: [() => phone(formData.value.phone)],
    idCard: [() => idCard(formData.value.idCard)]
  })

  if (!valid) {
    const firstError = Object.values(errors)[0]
    warning(firstError)
    return
  }

  saving.value = true
  try {
    const { fields, defaults } = custom.collect()
    const next = { ...formData.value, category, extraFields: fields }
    const keys = ['name', 'category', 'level', 'orgId', 'stage', 'projectId']
    const affected = scheduled.value.find(slot => keys.some(key =>
      (next[key] || '') !== (choices.value.player[key] || '') && (next[key] || '') !== slot[key]))
    if (affected && !await confirm({
      title: '这次修改会影响现场编排',
      message: '「' + affected.projectName + '」' + affected.stage + ' 的 ' +
        String(affected.position).padStart(3, '0') + ' 号需要核对后才能继续操作。出场号、签到和成绩会保留。另报项目请取消并新增报名。',
      confirmText: '保存并核对', cancelText: '返回修改'
    })) return
    await playerStore.savePlayer(
      next, defaults,
      isEdit.value ? choices.value?.player : undefined
    )
    success('保存成功')
    const back = taskReturn.value || { path: '/players', query: { project: route.query.project } }
    await router.push(affected ? reviewRoute(affected) : back)
  } catch (e) {
    console.error('保存失败:', e)
    error('保存失败：' + e.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.schedule-note { display: flex; flex-wrap: wrap; gap: 6px 12px; background: var(--bg-secondary);
  color: var(--text-secondary); font-size: 14px; line-height: 1.65; padding: 12px 16px; margin-bottom: 16px;
  border-radius: 10px; overflow-wrap: anywhere; }
.schedule-note a { color: var(--accent); }
.custom-stage { display: flex; align-items: center; gap: 6px; }
.custom-stage input { flex: 1; min-width: 0; }
</style>

<style scoped>
.form-content {
  max-width: 1200px;
  margin: 0 auto;
}
</style>
