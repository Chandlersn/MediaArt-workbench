<template>
  <section class="project-desk" aria-labelledby="queue-title" :aria-busy="loading">
    <header>
      <h3 id="queue-title">{{guided ? '当前项目' : '项目待办'}}</h3>
      <select v-if="projects.length" :value="project" aria-label="当前办赛项目"
        @change="selectProject($event.target.value)">
        <option v-if="!project" disabled value="">请选择项目</option>
        <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}{{ duplicateNames.has(p.name) ? ' · ' + p.id : '' }}</option>
      </select>
      <div class="tools">
        <RouterLink v-if="project" :to="{ path: '/reports', query: { project } }">项目看板</RouterLink>
        <button class="btn-secondary btn-sm" :disabled="loading" @click="load(requested)">刷新</button>
      </div>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">正在读取项目进度…</p>
    <p v-else-if="data?.unavailable" role="alert">原项目已不可用，请重新选择项目。</p>
    <template v-else-if="report">
      <ProjectNextStep v-if="guided" :project="project" :type="selected?.type" :status="status"
        :report="report" :tasks="tasks" :can-import="data.canImport" />
      <button v-if="guided" class="link details-toggle" :aria-expanded="details" @click="details = !details">
        {{details ? '收起项目待办' : '查看进度与全部待办'}}
        <WorkspaceIcon :name="details ? 'expand' : 'next'" :size="14" />
      </button>
      <template v-if="!guided || details">
      <div class="snapshot" aria-live="polite">
        <span v-if="report.participation">已报名 {{ report.participation.registered }} 人</span>
        <span>有效证书 {{ report.certificates.active }} 份</span>
        <template v-if="report.participation?.registered">
          <span v-if="scanError" role="alert">{{ scanError }}</span>
          <span v-else-if="materials">已确认齐全 {{ materials.ready }}/{{ materials.registered }} 人 · 已确认缺 {{ materials.missingItems }} 项</span>
          <span v-else>{{ scanning ? '正在核对本地资料…' : '资料未核对' }}</span>
          <button class="link" :disabled="scanning" @click="check">{{ materials ? '重新核对' : '核对资料' }}</button>
        </template>
      </div>
      <ProjectRiskCheck v-if="report.participation" :key="project" :project="project" />
      <template v-if="tasks.length">
        <div class="categories" v-if="categories.length > 1" role="group" aria-label="按事项筛选">
          <button v-for="category in ['全部', ...categories]" :key="category" :aria-pressed="filter === category"
            @click="filter = category; expanded = false">{{ category }}</button>
        </div>
        <div class="queue">
          <RouterLink v-for="(item, i) in visible" :key="i" class="task" :to="taskLink(item.target, 'desk', filter)">
            <div><small>{{ item.type }} · {{ item.scope }}</small><strong>{{ item.name }}</strong></div>
            <span :class="{ attention: item.attention }">{{ item.value }} {{ item.unit }}</span>
            <span class="go">{{ item.label }}<WorkspaceIcon name="next" :size="14" /></span>
          </RouterLink>
        </div>
        <footer>
          <span>{{ filtered.length }} 项待办，人数和份数可能重叠</span>
          <button v-if="filtered.length > limit" class="link" :aria-expanded="expanded" @click="expanded = !expanded">
            {{ expanded ? '收起' : '展开全部 ' + filtered.length + ' 项' }}
          </button>
        </footer>
      </template>
      <p v-else-if="!guided && !finishedProject(status) && report.participation?.registered === 0 && !report.certificates.active && data.canImport">
        这个项目还没有选手。<RouterLink :to="{ path: '/intake', query: { project } }">导入报名表</RouterLink>
        或 <RouterLink :to="{ path: '/players/new', query: { project } }">手动添加选手</RouterLink>
      </p>
      <p v-else>当前可查看的项目数据中暂无待办。</p>
      </template>
    </template>
    <p v-else>暂无可用项目。</p>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { get } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { projectTasks } from '../utils/projectDesk.js'
import { taskLink } from '../utils/taskNavigation.js'
import { duplicatePage } from '../utils/duplicateReview.js'
import WorkspaceIcon from './WorkspaceIcon.vue'
import ProjectRiskCheck from './ProjectRiskCheck.vue'
import ProjectNextStep from './ProjectNextStep.vue'
import { finishedProject, singleStage } from '../utils/homeGuide.js'

defineProps({guided:Boolean})
const emit = defineEmits(['scope'])
const route = useRoute()
const router = useRouter()
const storageKey = 'mediaart.current-project'
const session = getAuthSession()
const data = ref(null)
const projects = ref([])
const loading = ref(false)
const error = ref('')
const requested = ref('')
const scanning = ref(false)
const scanError = ref('')
const materials = ref(null)
const filter = ref('全部')
const expanded = ref(false)
const details = ref(false)
const limit = 4
let generation = 0

const report = computed(() => data.value?.report)
const project = computed(() => report.value ? data.value.projectId : '')
const selected = computed(() => projects.value.find(row => row.id === project.value))
const status = computed(() => selected.value?.status)
const duplicateNames = computed(() => {
  const seen = new Set()
  const duplicates = new Set()
  for (const p of projects.value) {
    if (seen.has(p.name)) duplicates.add(p.name)
    seen.add(p.name)
  }
  return duplicates
})
const tasks = computed(() => projectTasks(project.value, report.value, materials.value))
const categories = computed(() => [...new Set(tasks.value.map(t => t.type))])
const filtered = computed(() => tasks.value.filter(t => filter.value === '全部' || t.type === filter.value))
const visible = computed(() => expanded.value ? filtered.value : filtered.value.slice(0, limit))

function remember(id) {
  try { sessionStorage.setItem(storageKey, JSON.stringify({ session, id })) } catch { /* storage disabled */ }
}
function remembered() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey))
    return saved?.session === session && typeof saved.id === 'string' ? saved.id : ''
  } catch { return '' }
}
function selectProject(id) {
  router.replace({ path: '/', query: { ...route.query, project: id, queue: undefined, duplicatePage: undefined } })
}
async function load(id) {
  const ticket = ++generation
  loading.value = true
  scanning.value = expanded.value = details.value = false
  filter.value = '全部'
  requested.value = id
  data.value = materials.value = null
  error.value = scanError.value = ''
  emit('scope', '')
  try {
    const result = await get('/api/data/project-tasks?' + new URLSearchParams({ projectId: id }))
    if (ticket !== generation || session !== getAuthSession()) return
    if (!result.success || (id && result.projectId !== id)) throw new Error()
    projects.value = result.projects
    data.value = result
    if (project.value) {
      requested.value = project.value
      remember(project.value)
      if (route.query.project === project.value) {
        const category = route.query.queue
        if (category === 'all' || ['报名', '赛段', '证书', '交付'].includes(category)) {
          details.value = expanded.value = true
          if (categories.value.includes(category)) filter.value = category
        }
        if (duplicatePage(route.query, project.value)) details.value = true
      }
      const participation = report.value.participation
      emit('scope', project.value, {
        type: selected.value?.type,
        stage: singleStage(participation),
        closed: finishedProject(status.value),
        canImport: result.canImport,
        hasPlayers: participation?.registered > 0,
        hasCertificates: report.value.certificates.active > 0
      })
    }
  } catch {
    if (ticket === generation) error.value = '项目待办读取失败，请刷新重试。'
  } finally {
    if (ticket === generation) loading.value = false
  }
}
async function check() {
  const ticket = generation
  const projectId = project.value
  scanning.value = true
  scanError.value = ''
  materials.value = null
  expanded.value = false
  filter.value = '全部'
  try {
    const result = await get('/api/data/material-check?' + new URLSearchParams({ projectId }))
    if (ticket !== generation || session !== getAuthSession()) return
    if (!result.success || result.projectId !== projectId) throw new Error()
    materials.value = result
  } catch {
    if (ticket === generation) scanError.value = '资料核对失败，请重试。'
  } finally {
    if (ticket === generation) scanning.value = false
  }
}
watch(() => route.query.project, id => {
  if (id === project.value && duplicatePage(route.query, id)) return
  if (route.path === '/') load(typeof id === 'string' && id ? id : remembered())
}, { immediate: true })
onBeforeUnmount(() => { generation++ })
</script>

<style scoped>
.project-desk { margin-top:var(--desk-gap); padding:18px 22px; background:var(--surface); border:1px solid var(--border); border-radius:16px; }
header,.tools,.snapshot,.categories,footer,.go { display:flex; align-items:center; flex-wrap:wrap; gap:12px; }
.tools { margin-left:auto; }
h3 { font-size:17px; margin:0; }
select { max-width:min(100%,420px); padding:7px 36px 7px 10px; font:inherit; color:inherit; background-color:var(--surface); border:1px solid var(--border); border-radius:8px; }
p,.snapshot,footer,.categories { margin:12px 0 0; font-size:13px; color:var(--text-secondary); }
footer { justify-content:space-between; font-size:12px; }
button.link,.categories button { border:none; background:none; padding:0; font:inherit; cursor:pointer; }
button.details-toggle {display:inline-flex;align-items:center;gap:5px;font-size:13px;margin-top:14px;padding-block:4px}
.link:disabled { opacity:.65; cursor:wait; }
a,.link,.go { color:var(--accent); text-decoration:none; }
.categories { gap:6px; }
.categories button { color:inherit; padding:5px 12px; border-radius:18px; }
.categories button[aria-pressed=true] { color:var(--accent); background:color-mix(in srgb,var(--accent) 10%,transparent); font-weight:600; }
.queue { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; margin-top:12px; }
.task { display:grid; grid-template-columns:minmax(0,1fr) auto auto; align-items:center; gap:16px; border-radius:11px; border:1px solid var(--border); padding:10px 14px; color:var(--text-primary); transition:border-color .18s,background .18s; }
.task:hover,.task:focus-visible { border-color:var(--accent); background:color-mix(in srgb,var(--accent) 4%,transparent); }
small,strong { display:block; overflow-wrap:anywhere; }
small { color:var(--text-secondary); font-size:12px; margin-bottom:4px; }
.task > span { font-weight:600; }
.attention,[role=alert] { color:var(--warning); }
[data-theme="dark"] .attention,[data-theme="dark"] [role=alert] { color:var(--warning); }
.go { gap:3px; font-size:13px; }
@media(max-width:1000px) { .queue { grid-template-columns:minmax(0,1fr); } }
@media(max-width:620px) {
  .project-desk { padding:14px; }
  select { order:3; width:100%; }
  .task { gap:8px; padding:10px; font-size:13px; }
  .go { font-size:12px; }
}
</style>
