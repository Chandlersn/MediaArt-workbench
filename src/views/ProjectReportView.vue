<template>
  <div class="report-page desk-page" :aria-busy="loading">
    <PageHeader title="项目看板">
      <template v-if="report" #description><WorkspaceIcon name="clock" :size="14" />更新于 {{ reportTime(report.generatedAt) }}</template>
      <template #actions>
        <RouterLink v-if="project" class="btn-secondary" :to="{ path: '/sheets', query: { project: project.id } }"><WorkspaceIcon name="layout" :size="16" />物料清单</RouterLink>
        <button class="btn-secondary" :disabled="busy" @click="load">
          <WorkspaceIcon name="refresh" :size="16" :class="{ spinning: loading }" />刷新
        </button>
        <button class="btn-secondary" :disabled="!report || busy" @click="copyBrief">
          <WorkspaceIcon name="copy" :size="16" />复制简报
        </button>
        <button class="btn-primary" :disabled="!report || busy" @click="download">
          <WorkspaceIcon name="download" :size="16" />{{ exporting ? '正在生成…' : '导出项目报表' }}
        </button>
      </template>
    </PageHeader>
    <section v-if="projects.length" class="selector">
      <label>
        <WorkspaceIcon name="folder" :size="19" />
        <select aria-label="选择项目" :value="requested || project?.id" :disabled="exporting" @change="chooseProject">
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
      </label>
      <template v-if="project">
        <span v-if="project.status" class="status">{{ project.status }}</span>
        <span v-if="project.startDate || project.endDate" class="dates">
          <WorkspaceIcon name="calendar" :size="15" />{{ project.startDate || '待定' }} 至 {{ project.endDate || '待定' }}
        </span>
        <RouterLink class="detail" :to="{ name: 'ProjectDetail', params: { id: project.id } }">
          项目详情<WorkspaceIcon name="next" :size="15" />
        </RouterLink>
      </template>
    </section>
    <div v-if="problem" role="alert" class="notice">
      <p>{{ problem }}</p>
      <button class="btn-secondary" @click="load">重新加载</button>
      <RouterLink v-if="requested" to="/reports">重新选择项目</RouterLink>
    </div>
    <template v-else-if="report && project">
      <div v-if="manualCopy" class="notice">
        <label>无法直接写入剪贴板，请手动复制下方简报
          <textarea ref="summary" :value="manualCopy" readonly rows="5" @focus="$event.target.select()"></textarea>
        </label>
        <button class="btn-secondary btn-sm" @click="manualCopy = ''">收起</button>
      </div>
      <ReportProgress :report="report" :project="project.id" />
      <ReportTable :key="project.id" :project="project.id" :report="report" />
      <p class="privacy">简报和报表汇总本项目的全部赛段与证书批次，均不含选手明细和收支金额。</p>
      <section v-if="canReview" class="retrospective" aria-labelledby="retrospective-title">
        <div>
          <h3 id="retrospective-title"><WorkspaceIcon name="book" :size="18" />项目复盘</h3>
          <p>从看板带入项目概况、执行和交付数据，补充经验与改进即可收录。</p>
        </div>
        <div class="review-actions">
          <button class="btn-secondary" :disabled="busy" @click="startReview">记录复盘</button>
          <AgentEntryButton v-if="!busy" library-id="lib_reviews" library-name="项目复盘" :project-id="project.id" />
        </div>
      </section>
    </template>
    <div v-else-if="loading" role="status" class="notice">正在汇总项目数据…</div>
    <div v-else class="notice">
      <WorkspaceIcon name="chart" :size="32" />
      <h3>还没有项目</h3><p>创建项目后，可以在这里查看赛段、证书和交付进度。</p>
      <RouterLink to="/projects/new" class="btn-primary">新建项目</RouterLink>
    </div>
  </div>
</template>

<script setup>
import PageHeader from '../components/PageHeader.vue'
import { computed, inject, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { get } from '../services/http.js'
import { useToast } from '../composables/useToast.js'
import { libraryEntryRoute } from '../utils/dataHelpers.js'
import { projectBrief, reportTime, exportProjectReport } from '../utils/projectReport.js'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import AgentEntryButton from '../components/AgentEntryButton.vue'
import ReportProgress from '../components/reports/ReportProgress.vue'
import ReportTable from '../components/reports/ReportTable.vue'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const requested = computed(() => String(route.query.project || ''))
const projects = shallowRef([])
const project = shallowRef(null)
const workspaceProject = inject('workspaceProject')
watch(project, current => {
  if (route.name === 'ProjectReport') workspaceProject.value = current?.id || ''
})
const report = shallowRef(null)
const loading = ref(false)
const exporting = ref(false)
const busy = computed(() => loading.value || exporting.value)
const problem = ref('')
const summary = ref(null)
const manualCopy = ref('')
// 历史项目曾使用「已完成」。计划结束日期不代表实际结项。
const concluded = computed(() => ['已结束', '已归档', '已完成'].includes(project.value?.status))
const canEditLibrary = ref(false)
const canReview = computed(() => report.value && project.value?.id === requested.value &&
  concluded.value && canEditLibrary.value)
let sequence = 0

function chooseProject(event) {
  router.replace({ path: '/reports', query: { project: event.target.value } })
}

async function load() {
  const id = requested.value
  const ticket = ++sequence
  loading.value = true
  problem.value = ''
  manualCopy.value = ''
  if (project.value?.id !== id) {
    project.value = report.value = null
    canEditLibrary.value = false
  }
  try {
    const data = await get(`/api/data/project-report?${new URLSearchParams({ projectId: id })}`)
    if (ticket !== sequence || route.name !== 'ProjectReport') return
    projects.value = data.projects
    project.value = data.projects.find(p => p.id === data.projectId)
    report.value = data.report
    if (!id && project.value) {
      // Keep the same project selected when returning from a task via Back.
      await router.replace({ path: '/reports', query: { project: data.projectId, sheet: route.query.sheet } })
    }
    if (concluded.value) {
      // 权限查询失败时保留看板，隐藏复盘入口，不复用之前的授权。
      const access = await get('/api/permissions/me').catch(() => null)
      if (ticket !== sequence || route.name !== 'ProjectReport') return
      const actions = access?.permissions?.knowledge
      canEditLibrary.value = access?.success === true && Array.isArray(actions) && actions.includes('edit')
    } else {
      canEditLibrary.value = false
    }
    return ticket
  } catch (e) {
    if (ticket !== sequence) return
    projects.value = []
    project.value = report.value = null
    problem.value = e.message
  } finally {
    if (ticket === sequence) loading.value = false
  }
}

async function startReview() {
  if (busy.value || !canReview.value) return
  const id = requested.value
  const ticket = await load()
  if (ticket !== sequence || route.name !== 'ProjectReport' || requested.value !== id) return
  if (!canReview.value) {
    toast.warning(concluded.value ? '未能确认业务资料库编辑权限，请刷新后重试' : '项目状态已更新，结项后可复盘')
    return
  }
  router.push(libraryEntryRoute('project', project.value))
}

async function copyBrief() {
  const content = projectBrief(project.value, report.value)
  const ticket = sequence
  try {
    await navigator.clipboard.writeText(content)
    if (ticket === sequence) toast.success('项目简报已复制')
  } catch {
    if (ticket !== sequence) return
    manualCopy.value = content
    await nextTick()
    summary.value?.focus()
  }
}

async function download() {
  exporting.value = true
  try {
    await exportProjectReport(project.value, report.value)
    toast.success('项目报表已生成')
  } catch (e) {
    toast.error(`报表生成失败，${e.message}`)
  } finally {
    exporting.value = false
  }
}

watch(requested, id => {
  if (route.name === 'ProjectReport' && id !== project.value?.id) load()
}, { immediate: true })
onBeforeUnmount(() => { sequence++ })
</script>

<style scoped>
.selector,.selector label,.dates,.detail { display:flex; align-items:center; gap:10px; min-width:0; }
.selector,.dates { flex-wrap:wrap; }
.subtle,.dates,.privacy,.retrospective p { color:var(--text-secondary); font-size:13px; }
.subtle { margin:6px 0 0; gap:6px; }
.selector,.notice,.retrospective { background:var(--surface); border:1px solid var(--border); border-radius:15px; }
.selector { padding:13px 18px; margin-bottom:16px; gap:14px; }
.selector label { max-width:100%; color:var(--accent); }
.selector select,.notice textarea { background-color:var(--bg-primary); border:1px solid var(--border); border-radius:9px; color:var(--text-primary); padding:9px 12px; }
.selector select { min-width:0; width:clamp(220px,28vw,430px); font-size:15px; font-weight:600; text-overflow:ellipsis; cursor:pointer; }
.status { color:var(--accent); background:var(--accent-light); font-size:12px; border-radius:7px; padding:4px 9px; font-weight:600; }
.detail { margin-left:auto; font-size:14px; font-weight:600; text-decoration:none; gap:3px; color:var(--accent); }
.detail:hover { text-decoration:underline; }
.notice { display:grid; justify-items:center; align-content:center; gap:15px; padding:42px 16px; color:var(--text-secondary); text-align:center; }
.notice textarea { display:block; width:100%; margin-top:10px; }
.privacy { text-align:center; margin:16px 0; }
.retrospective { display:flex; align-items:center; gap:14px; padding:18px 20px; }
.retrospective h3 { display:flex; align-items:center; gap:8px; margin:0; font-size:16px; }
.retrospective svg { color:var(--accent); }
.retrospective p { margin:6px 0 0; line-height:1.6; }
.review-actions { margin-left:auto; display:flex; gap:8px; flex-wrap:wrap; justify-content:flex-end; }
.review-actions button { flex-shrink:0; }
.spinning { animation:spin 1s linear infinite; }
@keyframes spin { to { transform:rotate(360deg); } }
@media(max-width:650px) {
  .selector { padding:12px; gap:10px; }
  .selector label { width:100%; }
  .selector select { flex:1; }
  .actions { gap:6px; width:100%; }
  .actions button { flex:1 1 auto; padding:9px 7px; font-size:13px; gap:5px; }
  .dates { font-size:12px; gap:4px; }
  .retrospective { padding:14px; flex-direction:column; align-items:stretch; }
  .review-actions { margin:0; justify-content:flex-start; }
}
</style>
