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
      <div v-if="task" class="ev-line ev-hint ev-task" role="status">
        <strong>本场{{ task.name }} · 剩余 {{ task.rows.length }} 人</strong>
        <span v-if="!task.rows.length">这项待办已完成。</span>
        <span v-else-if="task.id === 'unscheduled' && run">仅列出新报名选手，追加后保留原出场号。</span>
        <span v-else-if="task.id === 'changed'">出场号、签到和成绩已保留，请逐人核对。</span>
        <span v-else-if="task.review.length">其中 {{ task.review.length }} 人需先核对报名。</span>
        <button v-if="task.review.length" class="btn-secondary btn-sm" :disabled="locked" @click="openReview(task.review[0].id)">
          核对下一位
        </button>
        <button v-if="tab === 'plan'" type="button" class="ev-link ev-right" :disabled="locked" @click="showFullTab(tab)">查看完整名单</button>
      </div>
      <div v-else-if="run && (extra.length || changedEntries.length)" class="ev-line ev-warn">
        <span v-if="extra.length">新报名 {{ extra.length }} 人，可在出场编排中追加。</span>
        <template v-if="changedEntries.length">
          <div class="ev-issue">
            <strong>{{ changedEntries.length }} 人的报名与本场编排不一致</strong>
            <span>仅暂停相关选手的操作。出场号、签到和成绩已保留。</span>
          </div>
          <button class="btn-secondary ev-right" :disabled="locked" @click="openReview(changedEntries[0].id)">
            核对报名（{{ changedEntries.length }}）
          </button>
        </template>
      </div>
      <RegistrationReview v-if="reviewId && run" :key="reviewId" :initial="reviewId" :entries="reviewEntries"
        :run="run" :busy="locked" :editable="editable" :dirty="dirty" :submit="submit" :problem="problem"
        @close="reviewId = ''" @refresh="refreshReview" />
      <section v-if="tab !== 'plan' || !task || task.rows.length" class="ev-box">
        <p v-if="!run && editable" class="ev-sub">保存出场编排后，即可在「节目单」按组导出或交给批印坊。</p>
        <SchedulePanel @review="openReview" v-if="tab === 'plan'" :key="projectId + stage + detail.rosterRevision + (run?.revision || '')"
          :detail="detail" :extra="extra" :project="project" :stage="stage" :today="overview.today" :task="task"
          :busy="locked" :submit="submit" :editable="editable" @dirty="setDirty" />
        <ProgramSheet v-else-if="tab === 'program'" :entries="rows" :players="detail.players" :run="run" />
        <CheckinPanel @review="openReview" v-else-if="tab === 'attendance'" :rows="rows" :task="task" :editable="editable" :busy="locked" :submit="submit" />
        <ScorePanel @review="openReview" v-else-if="tab === 'scores'" ref="scorePanel" :run="run" :rows="rows"
          :versions="detail.entryVersions" :editable="editable" :busy="locked" :submit="submit" :task="task" @dirty="setDirty" @saved="finishIfDone" />
        <AwardPanel :changed-entries="changedEntries" @review="openReview" v-else-if="tab === 'awards'" :run="run" :editable="editable" :stage-names="stagesFor(project, overview.stageNames)"
          @dirty="setDirty" @busy="setBusy" />
        <ResultsPanel @review="openReview" v-else-if="tab === 'results'" :rows="rows" :run="run" :editable="editable" :busy="locked" :submit="submit"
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
import { eventTask, taskTabs } from '../utils/eventTasks.js'
import LocalApps from '../components/LocalApps.vue'
import SchedulePanel from '../components/events/SchedulePanel.vue'
import CheckinPanel from '../components/events/CheckinPanel.vue'
import ScorePanel from '../components/events/ScorePanel.vue'
import AwardPanel from '../components/events/AwardPanel.vue'
import ResultsPanel from '../components/events/ResultsPanel.vue'
import RegistrationReview from '../components/events/RegistrationReview.vue'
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
const scorePanel = ref(null)
const problem = ref('')
const reviewId = ref('')
const project = computed(() => overview.value?.projects.find(p => p.id === projectId.value))
const workspace = inject('workspaceProject', ref(''))
const finishTask = inject('finishProjectTask', () => {})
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
const changedEntries = computed(() => rows.value.filter(r => r.changed))
function openReview(id) {
  if (!locked.value && changedEntries.value.some(row => row.id === id)) reviewId.value = id
}
const extra = computed(() => {
  const ids = new Set(detail.value.entries.map(r => r.playerId))
  return detail.value.roster.filter(p => !ids.has(p.playerId))
})
const task = computed(() => detail.value && route.query.task
  ? eventTask(route.query, projectId.value, stage.value, tab.value, rows.value, extra.value) : null)
const reviewEntries = computed(() => task.value?.review.some(r => r.id === reviewId.value)
  ? task.value.review : changedEntries.value)
function finishIfDone() {
  if (current() && task.value?.rows.length === 0 && !locked.value && !dirty.value && !problem.value) finishTask()
}
const counts = computed(() => {
  const stats = { pending: 0, absent: 0, present: 0, scored: 0, advanced: 0 }
  for (const r of rows.value) {
    stats[r.attendance]++
    if (r.score != null) stats.scored++
    if (r.advancedTo) stats.advanced++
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
  if (scorePanel.value?.retained) return confirm({
    title: '成绩尚未保存', confirmText: '保留草稿并离开',
    message: '本次登录期间可在此标签页返回本场恢复草稿。关闭标签页或退出登录会清除草稿。' +
      (scorePanel.value.hasPaste ? '尚未载入的粘贴内容将丢失。' : '')
  })
  return confirm({ title: '有尚未保存的修改', message: '离开会丢弃本页未保存的内容。', confirmText: '丢弃修改' })
}
function showFullTab(id) {
  return router.replace({ path: '/events', query: {
    project: projectId.value, stage: stage.value, tab: id, org: route.query.org
  } })
}
async function switchTab(id) {
  if (tab.value === id || locked.value) return
  if (route.query.task) return showFullTab(id)
  // A browser refresh on the scores tab must return to the exact same session.
  if ([id, tab.value].some(t => t === 'program' || t === 'scores')) {
    return router.replace({ path: '/events', query: { ...route.query, project: projectId.value, stage: stage.value, tab: id, review: undefined } })
  }
  if (!await mayLeave()) return
  dirty.value = false
  tab.value = id
}
async function refreshReview() {
  reviewId.value = ''
  await refresh()
}
async function refresh() {
  if (tab.value === 'scores' && dirty.value && !locked.value) {
    busy.value = true
    problem.value = ''
    try { await refreshEntries() }
    catch (e) { problem.value = e.message }
    finally { busy.value = false }
    return
  }
  if (await mayLeave()) await load(tab.value)
}
function updateEntries(data) {
  if (data.run?.id !== run.value?.id || data.run?.projectId !== projectId.value || data.run?.stage !== stage.value) {
    throw new Error('原场次已变更，请核对本场后重新进入。')
  }
  detail.value = { ...data, entries: savedTimetable(data.entries, data.run) }
}
async function refreshEntries() {
  const query = new URLSearchParams({ projectId: projectId.value, stage: stage.value })
  const data = await get('/api/data/events?' + query)
  if (current()) updateEntries(data)
}
async function load(preferred) {
  reviewId.value = ''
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
    const requestedTask = route.query.task
    if (!data.run && exactStage && ['pending', 'unscored', 'changed'].includes(requestedTask) && taskTabs[requestedTask] === nextTab) {
      problem.value = '该赛段尚未编排，请返回项目待办重新核对。'
      return
    }
    if (data.run) {
      if (data.run.projectId !== projectId.value || data.run.stage !== stage.value ||
          (nextTab === 'program' && !Array.isArray(data.players))) {
        throw new Error('无法核对本场数据，请刷新或升级工作台。')
      }
      data.entries = savedTimetable(data.entries, data.run)
    }
    detail.value = data
    tab.value = data.run ? nextTab : 'plan'
    if (!preferred && exactStage && data.run && route.query.review &&
        (task.value?.review ?? changedEntries.value).some(row => row.id === route.query.review)) reviewId.value = route.query.review
  } catch (e) { if (request === generation) problem.value = e.message }
  finally { if (request === generation) loading.value = false }
}
async function submit(action, payload) {
  if (locked.value || !current() || !editable.value) return false
  if (action === 'resolveRegistration' && dirty.value) return false
  busy.value = true
  problem.value = ''
  const started = generation
  const hadTask = !!task.value?.rows.length
  const recordAction = ['attendance', 'scores', 'scorePreview'].includes(action)
  let result
  try {
    const versions = detail.value.entryVersions
    if (recordAction && versions) {
      const ids = payload.ids || payload.changes.map(change => change.id)
      payload = { ...payload, entryVersions: Object.fromEntries(ids.map(id => [id, versions[id]])) }
    }
    result = await post('/api/data/events', {
      ...payload, action, projectId: projectId.value, stage: stage.value, rosterRevision: detail.value.rosterRevision,
      runId: run.value?.id, revision: run.value?.revision
    })
    if (!current()) return false
    if (action === 'scorePreview') return result
    if (action === 'attendance' || action === 'scores') {
      if (result.detail) {
        updateEntries({ ...result.detail, canEdit: result.canEdit })
      } else {
        const patches = action === 'attendance'
          ? new Map(payload.ids.map(id => [id, { attendance: payload.attendance, checkedAt: result.checkedAt }]))
          : new Map(payload.changes.map(item => [item.id, item]))
        detail.value = { ...detail.value, run: { ...run.value, revision: result.revision },
          entryVersions: versions && { ...versions, ...result.entryVersions },
          entries: detail.value.entries.map(row => patches.has(row.id) ? { ...row, ...patches.get(row.id) } : row) }
      }
    }
  } catch (e) {
    if (!current()) return false
    problem.value = e.message
    if (recordAction && e.status === 409) {
      // Keep ScorePanel mounted so storage failures never discard live drafts.
      try { await refreshEntries() }
      catch (error) { problem.value += '。重新读取失败，' + error.message }
    }
    toast.error(e.message)
    return false
  } finally { busy.value = false }
  if (recordAction) {
    // Scores must also wait for the panel to clear its draft and pasted text.
    if (action === 'attendance' && hadTask) finishIfDone()
    return result
  }
  // The write has committed. Keep event controls locked while refreshing,
  // but allow navigation away. load() discards results after unmount.
  if (action === 'resolveRegistration') {
    const entry = rows.value.find(row => row.id === payload.entryId)
    const message = (entry?.number || '') + ' 号报名已处理，出场号和现场记录已保留'
    await load(tab.value)
    if (current() && generation === started + 1) {
      if (problem.value) problem.value = message + '。刷新失败，请点击刷新，无需重复处理。' + problem.value
      else {
        toast.success(message)
        if (hadTask && task.value?.id === 'changed') finishIfDone()
      }
    }
    return result
  }
  const afterPlan = task.value?.id === 'unscheduled' ? 'plan' : route.query.tab === 'program' ? 'program' : 'attendance'
  await load(['plan', 'append'].includes(action) ? afterPlan : 'results')
  if (generation === started + 1 && hadTask && task.value?.id === 'unscheduled') finishIfDone()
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
