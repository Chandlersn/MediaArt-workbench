<template>
  <div class="player-form-page desk-page">
    <PageHeader :title="isEdit ? '编辑选手' : '添加选手'">
      <template #actions>
        <button class="btn-secondary" @click="$router.push('/players')"><WorkspaceIcon name="back" :size="16" />返回列表</button>
      </template>
    </PageHeader>

    <div class="form-page-content">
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
            <label>艺术类别 *</label>
            <CustomSelect aria-label="类别" v-model="formData.category" style="width:100%">
              <option value="">请选择</option>
              <option value="音乐">音乐</option>
              <option value="舞蹈">舞蹈</option>
              <option value="美术">美术</option>
              <option value="戏剧">戏剧</option>
              <option value="其他">其他</option>
            </CustomSelect>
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
            <CustomSelect aria-label="阶段" v-model="formData.stage" style="width:100%">
              <option value="">请选择阶段</option>
              <option value="初赛">初赛</option>
              <option value="市赛">市赛</option>
              <option value="省赛">省赛</option>
              <option value="决赛">决赛</option>
            </CustomSelect>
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
        <button class="btn-secondary" @click="$router.push('/players')">取消</button>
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
import { ref, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { usePlayerStore, useProjectStore, useOrganizationStore } from '../stores'
import { loadPlayerView } from '../services/dataService.js'
import { required, phone, idCard, validate } from '../utils/formValidator'
import { useToast } from '../composables/useToast'
import CustomSelect from '../components/CustomSelect.vue'
import ExtraFieldsEditor from '../components/ExtraFieldsEditor.vue'
import { useExtraFields } from '../composables/useExtraFields.js'
const custom = useExtraFields('players')
const { success, error, warning } = useToast()

const router = useRouter()
const route = useRoute()
const playerStore = usePlayerStore()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()

const isEdit = computed(() => !!route.params.id)
const formReady = ref(false)
const saving = ref(false)
const choices = ref(null)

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

const projects = computed(() => choices.value?.projects ?? projectStore.projects)
const organizations = computed(() => choices.value?.organizations ?? orgStore.organizations)

onMounted(async () => {
  try {
    if (!isEdit.value) choices.value = await loadPlayerView(true)
    if (choices.value && !choices.value.canCreate) throw new Error('没有新增选手权限')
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
  const player = isEdit.value ? playerStore.getPlayerById(route.params.id) : null
  if (isEdit.value) {
    if (!player) { error('选手不存在，请返回列表'); return }
    if (player) {
      formData.value = {
        id: player.id,
        name: player.name || '',
        gender: player.gender || '男',
        category: player.category || '',
        level: player.level || '',
        projectId: player.projectId || '',
        orgId: player.orgId || '',
        phone: player.phone || '',
        idCard: player.idCard || '',
        stage: player.stage || '',
        note: player.note || ''
      }
    }
  }
  try {
    await custom.prepare(player)
    formReady.value = true
  } catch (e) { error(e.message) }
})

const handleSave = async () => {
  if (!formReady.value || saving.value || playerStore.loading) return
  const { valid, errors } = validate({
    name: [() => required(formData.value.name, '姓名')],
    gender: [() => required(formData.value.gender, '性别')],
    category: [() => required(formData.value.category, '艺术类别')],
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
    await playerStore.savePlayer({ ...formData.value, extraFields: fields }, defaults)
    success('保存成功')
    await router.push({ path: '/players', query: { project: route.query.project } })
  } catch (e) {
    console.error('保存失败:', e)
    error('保存失败：' + e.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.form-content {
  max-width: 1200px;
  margin: 0 auto;
}
</style>
