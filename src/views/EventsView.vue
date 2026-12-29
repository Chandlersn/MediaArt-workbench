<template>
  <div class="events desk-page">
    <PageHeader title="赛事现场" description="按项目和赛段编排，出场号贯穿签到、记分和晋级。">
      <template #actions>
        <LocalApps v-if="run && ['program', 'awards'].includes(tab)" />
        <span v-if="overview && !overview.canEdit" class="ev-tag">只读</span>
        <button v-if="project && !project.removed" class="btn-secondary" :disabled="locked" @click="router.push({ path: '/reports', query: { project: projectId } })"><WorkspaceIcon name="chart" :size="16" />项目看板</button>
        <button class="btn-secondary" :disabled="locked" @click="refresh"><WorkspaceIcon name="refresh" :size="16" />刷新</button>
        <button v-if="run && !['program', 'awards'].includes(tab)" class="btn-secondary" :disabled="locked || dirty" @click="download(false)"><WorkspaceIcon name="download" :size="16" />导出出场与签到表</button>
        <button v-if="run && !['program', 'awards'].includes(tab)" class="btn-secondary" :disabled="locked || dirty" @click="download(true)"><WorkspaceIcon name="download" :size="16" />导出成绩表</button>
      </template>
    </PageHeader>
    <section v-if="overview" class="ev-box ev-controls">
      <div class="ev-line">
        <label>项目
          <select :value="projectId" :disabled="locked" @change="chooseProject">
            <option v-for="p in overview.projects" :key="p.id" :value="p.id">{{ p.name }}{{ p.removed ? '（历史）' : '' }}</option>
          </select>
        </label>
        <label v-if="project?.stages.length">赛段
          <select :value="stage" :disabled="locked" @change="chooseStage">
            <option v-for="s in project.stages" :key="s.name" :value="s.name">{{ s.name }} · {{ s.startsAt ? '已排场' : s.count + ' 人' }}</option>
          </select>
        </label>
        <span v-if="run" class="ev-right ev-location">{{ run.startsAt.replace('T', ' ') }} · {{ run.venue }}</span>
        <RouterLink v-if="!loading && (project ? !project.removed : !route.query.project) && (!run || editable)"
          :class="{ 'ev-right': !run }" :to="intakeTarget">合并报名表</RouterLink>
      </div>
      <div v-if="run && tab !== 'awards'" class="ev-metrics">
        <div><small>出场人数</small><b>{{ rows.length }}</b></div>
        <div><small>已签到</small><b>{{ counts.present }}</b></div>
        <div><small>待签到</small><b>{{ counts.pending }}</b></div>
        <div><small>缺席</small><b>{{ counts.absent }}</b></div>
        <div><small>已记分</small><b>{{ counts.scored }}</b></div>
        <div><small>已晋级</small><b>{{ counts.advanced }}</b></div>
      </div>
      <div v-if="run && tab !== 'awards'" class="ev-meter" aria-hidden="true"><i :style="{width: percent(counts.present)}"></i><i :style="{width: percent(counts.absent)}"></i></div>
    </section>
    <p v-if="problem" class="ev-warn" role="alert">{{ problem }}</p>
    <p v-if="loading" role="status">正在核对本场名单…</p>
    <div v-else-if="overview && !stage && !problem" class="ev-box">
      <h3>当前项目还没有带赛段的选手</h3>
      <p>先在 <RouterLink to="/projects">项目</RouterLink> 中建好活动，再到 <RouterLink :to="intakeTarget">报名与资料</RouterLink> 导入选手并指定项目和赛段。</p>
    </div>
    <template v-else-if="detail && project">
      <nav v-if="run" class="ev-tabs">
        <button v-for="item in tabs" :key="item.id" :aria-pressed="tab === item.id" :disabled="locked" @click="switchTab(item.id)">{{ item.title }}</button>
      </nav>
      <div v-if="run && (extra.length || counts.changed)" class="ev-line ev-warn">
        <span v-if="extra.length">新报名 {{ extra.length }} 人，可在出场编排中追加。</span>
        <span v-if="counts.changed">{{ counts.changed }} 人的报名信息有变化，已暂停对这些选手的操作。请在选手详情核对。</span>
      </div>
      <section class="ev-box">
        <p v-if="!run && editable" class="ev-sub">保存出场编排后，即可在「节目单」按组导出或交给批印坊。</p>
        <SchedulePanel v-if="tab === 'plan'" :key="projectId + stage + detail.rosterRevision + (run?.revision || '')"
          :detail="detail" :extra="extra" :project="project" :stage="stage" :today="overview.today"
          :busy="locked" :submit="submit" :editable="editable" @dirty="setDirty" />
        <ProgramSheet v-else-if="tab === 'program'" :entries="rows" :players="detail.players" :run="run" />
        <CheckinPanel v-else-if="tab === 'attendance'" :rows="rows" :editable="editable" :busy="locked" :submit="submit" />
        <ScorePanel v-else-if="tab === 'scores'" :rows="rows" :editable="editable" :busy="locked" :submit="submit" @dirty="setDirty" />
        <AwardPanel v-else-if="tab === 'awards'" :run="run" :editable="editable" :stage-names="stagesFor(project, overview.stageNames)"
          @dirty="setDirty" @busy="setBusy" />
        <ResultsPanel v-else-if="tab === 'results'" :rows="rows" :run="run" :editable="editable" :busy="locked" :submit="submit"
          :stage-names="stagesFor(project, overview.stageNames)" />
      </section>
    </template>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { stagesFor } from '../utils/stages.js'
import PageHeader from '../components/PageHeader.vue'
import { computed, defineAsyncComponent, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { get, post } from '../services/http.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { savedTimetable, exportEvent } from '../utils/eventDay.js'
import LocalApps from '../components/LocalApps.vue'
import SchedulePanel from '../components/events/SchedulePanel.vue'
import CheckinPanel from '../components/events/CheckinPanel.vue'
import ScorePanel from '../components/events/ScorePanel.vue'
import AwardPanel from '../components/events/AwardPanel.vue'
import ResultsPanel from '../components/events/ResultsPanel.vue'
import '../components/events/events.css'

const ProgramSheet = defineAsyncComponent(() => import('../components/ProgramSheet.vue'))
const route = useRoute()
const router = useRouter()
const toast = useToast()
const { confirm } = useConfirmDialog()
const tabs = [{ id: 'plan', title: '出场编排' }, { id: 'program', title: '节目单' }, { id: 'attendance', title: '现场签到' },
  { id: 'scores', title: '成绩录入' }, { id: 'results', title: '排名与晋级' }, { id: 'awards', title: '评奖与制证' }]
const tab = ref('plan')
const overview = shallowRef(null)
const projectId = ref('')
const stage = ref('')
const detail = shallowRef(null)
const loading = ref(false)
const busy = ref(false)
const dirty = ref(false)
const problem = ref('')
const project = computed(() => overview.value?.projects.find(p => p.id === projectId.value))
const workspace = inject('workspaceProject', ref(''))
watch(project, selected => {
  if (route.name === 'Events') workspace.value = selected && !selected.removed ? selected.id : ''
})
const intakeTarget = computed(() => ({
  path: '/intake',
  query: {
    project: projectId.value || undefined,
    stage: stage.value || (projectId.value === route.query.project ? route.query.stage : undefined),
    org: route.query.org
  }
}))
const run = computed(() => detail.value?.run)
const editable = computed(() => detail.value?.canEdit && !project.value?.removed)
const locked = computed(() => busy.value || loading.value)
const rows = computed(() => detail.value?.entries || [])
const extra = computed(() => {
  const ids = new Set(detail.value.entries.map(r => r.playerId))
  return detail.value.roster.filter(p => !ids.has(p.playerId))
})
const counts = computed(() => {
  const stats = { pending: 0, absent: 0, present: 0, scored: 0, advanced: 0, changed: 0 }
  for (const r of rows.value) {
    stats[r.attendance]++
    if (r.score != null) stats.scored++
    if (r.advancedTo) stats.advanced++
    if (r.changed) stats.changed++
  }
  return stats
})
const percent = n => n * 100 / (rows.value.length || 1) + '%'
const setBusy = value => { busy.value = value }
const setDirty = value => { dirty.value = value }
const session = getAuthSession()
let generation = 0
let alive = true
const current = () => alive && getAuthSession() === session

async function chooseProject(event) {
  const field = event.target
  if (await router.replace({ path: '/events', query: { project: field.value, tab: tab.value === 'program' ? 'program' : undefined } })) field.value = projectId.value
}
async function chooseStage(event) {
  const field = event.target
  if (await router.replace({ path: '/events', query: { project: projectId.value, stage: field.value, tab: ['program', 'awards'].includes(tab.value) ? tab.value : undefined } })) field.value = stage.value
}
async function mayLeave() {
  if (busy.value) {
    toast.warning('正在保存赛事操作，请稍后再切换页面')
    return false
  }
  if (!dirty.value) return true
  return confirm({ title: '有尚未保存的修改', message: '离开会丢弃本页未保存的内容。', confirmText: '丢弃修改' })
}
async function switchTab(id) {
  if (tab.value === id || locked.value) return
  // Load the schedule and programme fields together only for the read-only output tab.
  if (id === 'program' || tab.value === 'program') {
    return router.replace({ path: '/events', query: { ...route.query, project: projectId.value, stage: stage.value, tab: id } })
  }
  if (!await mayLeave()) return
  dirty.value = false
  tab.value = id
}
async function refresh() {
  if (await mayLeave()) await load(tab.value)
}
async function load(preferred) {
  const request = ++generation
  loading.value = true
  problem.value = ''
  detail.value = null
  dirty.value = false
  try {
    const menu = await get('/api/data/events')
    if (!current() || generation !== request) return
    overview.value = menu
    const targetProject = (preferred && projectId.value) || route.query.project
    const targetStage = (preferred && stage.value) || route.query.stage
    const selected = targetProject ? menu.projects.find(p => p.id === targetProject) :
      menu.projects.find(p => p.stages.some(s => s.startsAt?.startsWith(menu.today))) ||
      menu.projects.find(p => p.stages.length) || menu.projects[0]
    projectId.value = selected?.id || ''
    const stages = selected?.stages || []
    stage.value = (targetStage ? stages.find(s => s.name === targetStage) :
      stages.find(s => s.startsAt?.startsWith(menu.today)) || stages.find(s => s.startsAt) || stages[0])?.name || ''
    if (targetProject && !selected) problem.value = '指定项目已不可用，请重新选择项目。'
    else if (targetStage && !stage.value) problem.value = '本项目暂无该赛段的名单，请重新选择赛段或合并报名表。'
    if (!stage.value) return
    const exactStage = projectId.value === route.query.project && stage.value === route.query.stage
    const requested = route.query.tab
    const validTab = requested === 'program' || (exactStage && tabs.some(t => t.id === requested))
    const nextTab = preferred || (validTab ? requested : 'attendance')
    const query = new URLSearchParams({ projectId: projectId.value, stage: stage.value })
    if (nextTab === 'program') query.set('view', 'program')
    const data = await get('/api/data/events?' + query)
    if (!current() || generation !== request) return
    if (data.run) {
      if (data.run.projectId !== projectId.value || data.run.stage !== stage.value ||
          (nextTab === 'program' && !Array.isArray(data.players))) {
        throw new Error('无法核对本场数据，请刷新或升级工作台。')
      }
      data.entries = savedTimetable(data.entries, data.run)
    }
    detail.value = data
    tab.value = data.run ? nextTab : 'plan'
  } catch (e) { if (request === generation) problem.value = e.message }
  finally { if (request === generation) loading.value = false }
}
async function submit(action, payload) {
  if (locked.value || !current() || !editable.value) return false
  busy.value = true
  problem.value = ''
  let result
  try {
    result = await post('/api/data/events', {
      ...payload, action, projectId: projectId.value, stage: stage.value, rosterRevision: detail.value.rosterRevision,
      runId: run.value?.id, revision: run.value?.revision
    })
    if (!current()) return false
    if (action === 'attendance' || action === 'scores') {
      const patches = action === 'attendance'
        ? new Map(payload.ids.map(id => [id, { attendance: payload.attendance, checkedAt: result.checkedAt }]))
        : new Map(payload.changes.map(item => [item.id, item]))
      detail.value = { ...detail.value, run: { ...run.value, revision: result.revision },
        entries: detail.value.entries.map(row => patches.has(row.id) ? { ...row, ...patches.get(row.id) } : row) }
      return result
    }
  } catch (e) {
    problem.value = e.message
    toast.error(e.message)
    return false
  } finally { busy.value = false }
  // The write has committed. Keep event controls locked while refreshing,
  // but allow navigation away. load() discards results after unmount.
  const afterPlan = route.query.tab === 'program' ? 'program' : 'attendance'
  await load(['plan', 'append'].includes(action) ? afterPlan : 'results')
  return result
}
async function download(scores) {
  try { await exportEvent(run.value, rows.value, scores) }
  catch (e) { toast.error('导出失败，' + e.message) }
}
function warnOnClose(event) {
  if (dirty.value || busy.value) { event.preventDefault(); event.returnValue = '' }
}
onBeforeRouteLeave(mayLeave)
onBeforeRouteUpdate(mayLeave)
onMounted(() => { window.addEventListener('beforeunload', warnOnClose); load() })
onBeforeUnmount(() => { alive = false; generation++; window.removeEventListener('beforeunload', warnOnClose) })
watch(() => route.fullPath, () => { if (route.name === 'Events') load() })
</script>
