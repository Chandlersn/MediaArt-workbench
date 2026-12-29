<script setup>
import {
  computed,
  defineAsyncComponent,
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch
} from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import LocalApps from '../components/LocalApps.vue'
import { useUserStore } from '../stores/user'
import { get } from '../services/http.js'
import { useConfirmDialog } from '../composables/useConfirmDialog'

const SupplySheet = defineAsyncComponent(() => import('../components/SupplySheet.vue'))
const users = useUserStore()
const route = useRoute()
const router = useRouter()
const workspace = inject('workspaceProject', ref(''))
const { confirm } = useConfirmDialog()
const loading = ref(true)
const problem = ref('')
const projects = shallowRef([])
const canProgram = computed(() =>
  ['projects', 'players', 'organizations'].every(area => users.can(area, 'view'))
)
const choice = computed(() => {
  if (route.query.project != null) return String(route.query.project)
  const list = projects.value
  const active = list.find(p => !['已结束', '已完成', '已归档'].includes(p.status))
  return String((active || list[0])?.id || '')
})
const project = computed(() => projects.value.find(p => String(p.id) === choice.value) || null)
const missing = computed(() => !!choice.value && !project.value)
const labels = computed(() => {
  const seen = new Map()
  for (const p of projects.value) seen.set(p.name, (seen.get(p.name) || 0) + 1)
  return projects.value.map(p => ({
    id: String(p.id),
    label:
      seen.get(p.name) === 1
        ? p.name
        : [p.name, p.startDate, String(p.id).slice(-8)].filter(Boolean).join(' · ')
  }))
})
watch(
  project,
  p => {
    workspace.value = p?.id || ''
  },
  { immediate: true }
)
let active = true
async function load() {
  loading.value = true
  problem.value = ''
  try {
    await users.loadPermissions()
    if (!active || !users.can('projects', 'view')) return
    const response = await get('/api/data/load?sections=projects&view=sheetProjects')
    if (active) projects.value = response.data.projects
  } catch {
    if (active) problem.value = '暂时无法读取项目，请重试。'
  } finally {
    if (active) loading.value = false
  }
}
const guards = new Set()
provide('registerSheetGuard', check => {
  guards.add(check)
  return () => guards.delete(check)
})
const dirty = () => [...guards].some(check => check())
let pending
function beforeSwitch() {
  if (!dirty()) return true
  if (!pending)
    pending = confirm({
      title: '离开当前表格？',
      message: '当前清单尚未保存。离开后将丢失本次修改。',
      confirmText: '放弃修改并离开',
      cancelText: '继续编辑'
    }).finally(() => {
      pending = null
    })
  return pending
}
onBeforeRouteLeave(beforeSwitch)
onBeforeRouteUpdate((to, from) => {
  if (to.query.project !== from.query.project) return beforeSwitch()
})
function beforeUnload(event) {
  if (dirty()) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload)
  load()
})
onBeforeUnmount(() => {
  active = false
  window.removeEventListener('beforeunload', beforeUnload)
})
function choose(event) {
  const id = event.target.value
  event.target.value = choice.value
  if (id !== choice.value) router.replace({ path: '/sheets', query: { project: id } })
}
</script>

<template>
  <div class="desk-page sheets-page">
    <PageHeader
      title="物料清单"
      description="从常用清单、设备库或 Excel 带入物料，按单位核对数量。"
    >
      <template #actions>
        <RouterLink
          v-if="canProgram && project"
          class="btn-secondary"
          :to="{ path: '/events', query: { project: project.id, tab: 'program' } }"
        >
          <WorkspaceIcon name="stage" :size="16" />现场节目单
        </RouterLink>
        <LocalApps />
      </template>
    </PageHeader>
    <div v-if="loading" role="status" class="sheet-blank">正在准备项目…</div>
    <div v-else-if="problem" role="alert" class="sheet-blank">
      {{ problem }} <button type="button" class="btn-secondary" @click="load">重试</button>
    </div>
    <template v-else>
      <div class="sheet-bar">
        <label class="sheet-project"
          >项目
          <select class="form-input" aria-label="活动项目" :value="choice" @change="choose">
            <option v-if="missing" disabled :value="choice">原项目不可用，请重新选择</option>
            <option value="">通用清单 · 不关联项目</option>
            <option v-for="item in labels" :key="item.id" :value="item.id">{{ item.label }}</option>
          </select>
        </label>
      </div>
      <div v-if="missing" role="alert" class="sheet-blank">
        没有找到指定项目或无权访问。请重新选择。
      </div>
      <SupplySheet v-else :key="choice" :project="project" />
    </template>
  </div>
</template>

<style scoped>
.sheets-page {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 16px;
}
.sheets-page :deep(.page-header) {
  margin-bottom: 0;
}
.sheet-project {
  display: flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  min-width: 0;
  color: var(--text-secondary);
  gap: 10px;
  font-size: 14px;
  white-space: nowrap;
}
.sheet-project select {
  width: clamp(190px, 25vw, 360px);
  min-width: 0;
  flex: 1;
}
.sheet-blank {
  background: var(--surface);
  color: var(--text-secondary);
  text-align: center;
  padding: 48px 18px;
  border-radius: 14px;
  border: 1px solid var(--border);
}
@media (max-width: 640px) {
  .sheet-project {
    width: 100%;
  }
}
</style>
