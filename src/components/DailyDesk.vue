<template>
  <section class="daily" aria-label="每日工作中心">
    <nav v-if="day" aria-label="日常操作">
      <RouterLink v-for="item in shortcuts" :key="item.route" :to="item.route">
        <WorkspaceIcon :name="item.icon" :size="19" />
        <span>{{ item.label }}</span>
        <small v-if="item.count" class="notice"> · {{ item.count }} 单待签收</small>
        <WorkspaceIcon name="next" :size="14" />
      </RouterLink>
    </nav>
    <div class="desk-loading" v-else-if="!failure" role="status">正在加载待办和日程…</div>
    <p v-if="failure" role="alert">{{ failure }} <button class="btn-secondary btn-sm" @click="refresh">重试</button></p>
    <div v-if="day" class="desk-body">
      <section>
        <div class="line">
          <h3>个人待办</h3>
          <span class="overdue" v-if="late">{{ late }} 项逾期</span>
          <span>今日 {{ todayCount }} 项 · 待处理 {{ pending.length }} 项</span>
        </div>
        <form @submit.prevent="add">
          <input v-model.trim="title" maxlength="300" required placeholder="新增一条待办" aria-label="待办内容">
          <input v-model="dueDate" type="date" aria-label="待办日期">
          <button class="btn-primary btn-sm" :disabled="busy || !title"><WorkspaceIcon name="plus" :size="15" />添加</button>
        </form>
        <TransitionGroup name="task" class="scroll" tag="div">
          <div class="item" v-for="item in shown" :key="item.id">
            <input type="checkbox" :disabled="busy" :checked="!!item.done" :aria-label="'完成 ' + item.title"
              @click.prevent="change({ action: 'toggle', id: item.id, done: !item.done })">
            <RouterLink v-if="item.kind === 'followup'" :to="{ path: '/intake', query: {
              tab: 'reminders', org: item.orgId, project: item.projectId, stage: item.stage } }">跟进 · {{ item.title }}</RouterLink>
            <span v-else :class="{ done: item.done }">{{ item.title }}</span>
            <time :class="{ overdue: !item.done && item.dueDate && item.dueDate < day.today }">{{ item.dueDate || '未定' }}</time>
            <button v-if="item.kind === 'task'" :disabled="busy" class="remove" title="删除待办" @click="remove(item)">删除</button>
          </div>
        </TransitionGroup>
        <p class="desk-empty" v-if="!shown.length"><WorkspaceIcon name="check" :size="20" />暂无待办，机构跟进提醒也会显示在这里。</p>
        <button v-if="finished.length" class="remove" @click="expanded = !expanded">
          {{ expanded ? '收起' : '查看' }}已完成待办（{{ finished.length }}）
        </button>
      </section>
      <section>
        <div class="line"><h3>项目日程</h3><span>未来 14 天</span></div>
        <div class="scroll agenda">
          <RouterLink class="item" v-for="event in agenda" :key="event.key" :to="event.to">
            <time :class="{ today: event.date === day.today }">{{ event.date === day.today ? '今天' : event.date.slice(5) }} {{ event.time }}</time>
            <span>{{ event.title }}</span>
            <small>{{ event.label }}</small>
            <WorkspaceIcon name="next" :size="14" />
          </RouterLink>
        </div>
        <p class="desk-empty" v-if="!agenda.length"><WorkspaceIcon name="calendar" :size="20" />近期没有场次或项目日程。</p>
      </section>
    </div>
  </section>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { get, post } from '../services/http.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'

const { confirm } = useConfirmDialog()
const toast = useToast()
const day = ref(null)
const props = defineProps({ project: { type: String, default: '' } })
function scoped(path) {
  if (!props.project) return path
  return path + (path.includes('?') ? '&' : '?') + new URLSearchParams({ project: props.project })
}
const shortcuts = computed(() => {
  const { canImport, canUpload, canFollow, canViewEvents, pendingDeliveries: count } = day.value
  return [
    canImport && { route: scoped('/intake'), label: '合并报名表', icon: 'upload' },
    canUpload && { route: '/intake?tab=files', label: '整理资料', icon: 'archive' },
    canFollow && { route: scoped('/intake?tab=reminders'), label: '机构催收', icon: 'bell' },
    canViewEvents && { route: scoped('/events'), label: '赛事现场', icon: 'stage' },
    count != null && { route: count ? '/delivery?pending=1' : '/delivery', label: '证书交付', icon: 'parcel', count }
  ].filter(Boolean)
})
const agenda = computed(() => [
  ...day.value.sessions.map(s => ({
    key: JSON.stringify([s.projectId, s.stage]), date: s.startsAt.slice(0, 10), time: s.startsAt.slice(11),
    title: [s.name, s.stage, s.venue].join(' · '), label: '签到',
    to: { path: '/events', query: { project: s.projectId, stage: s.stage } }
  })),
  ...day.value.upcoming.map(e => ({
    key: e.id + e.label, date: e.date, time: '', title: e.name,
    label: e.label, to: '/projects/' + encodeURIComponent(e.id)
  }))
].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)))
const title = ref('')
const dueDate = ref('')
const busy = ref(false)
const expanded = ref(false)
const failure = ref('')
const pending = computed(() => [...day.value.tasks.filter(t => !t.done), ...day.value.followups]
  .sort((a, b) => (a.dueDate || 'z').localeCompare(b.dueDate || 'z')))
const late = computed(() => pending.value.filter(t => t.dueDate && t.dueDate < day.value.today).length)
const todayCount = computed(() => pending.value.filter(t => t.dueDate === day.value.today).length)
const finished = computed(() => day.value.tasks.filter(t => t.done))
const shown = computed(() => expanded.value ? [...pending.value, ...finished.value] : pending.value)

async function refresh() {
  try {
    const result = await get('/api/data/workday')
    if (!day.value) dueDate.value = result.today
    day.value = result
    failure.value = ''
  } catch (e) { failure.value = '待办加载失败，' + e.message }
}
async function change(data) {
  if (busy.value) return
  busy.value = true
  try {
    await post('/api/data/workday', data)
    if (data.action === 'add') { title.value = ''; dueDate.value = day.value.today }
    await refresh()
  } catch (e) { toast.error(e.message) }
  finally { busy.value = false }
}
function add() {
  if (title.value.trim()) change({ action: 'add', title: title.value, dueDate: dueDate.value })
}
async function remove(item) {
  if (await confirm({ title: '删除待办', message: item.title, confirmText: '删除' })) {
    await change({ action: 'remove', id: item.id })
  }
}
onMounted(refresh)
</script>
<style scoped>
.daily { margin-bottom:var(--desk-gap); }
nav,section:not(.daily),.desk-loading {
  border:1px solid var(--border); border-radius:16px; background:var(--surface);
  box-shadow:var(--shadow-sm); min-width:0;
}
nav,.line,.item,form,nav a,.desk-empty { display:flex; align-items:center; gap:10px; }
nav { margin-bottom:var(--desk-gap); padding:10px; flex-wrap:wrap; gap:0; }
nav:empty { display:none; }
nav a { flex:1 1 auto; padding:9px 14px; color:var(--text-primary); font-weight:500; transition:background .15s; border-radius:9px; }
nav a:hover { color:var(--accent); background:var(--accent-light); }
nav a svg:first-child { color:var(--accent); }
nav a svg:last-child { margin-left:auto; color:var(--text-tertiary); transition:transform .2s; }
nav a:hover svg:last-child { transform:translateX(3px); color:var(--accent); }
a { text-decoration:none; color:var(--accent); }
.desk-body { display:grid; grid-template-columns:minmax(0,1.14fr) minmax(0,1fr); gap:var(--desk-gap); }
.desk-body section,.desk-loading { padding:18px 22px; }
.line,form { flex-wrap:wrap; }
.line span:last-child { margin-left:auto; }
h3 { font-size:17px; margin:0; }
small,time,.line span,.remove,.desk-empty,.desk-loading { color:var(--text-secondary); font-size:13px; font-weight:400; }
form { margin-top:14px; gap:8px; }
form input { min-width:0; border-radius:8px; padding:8px 10px; border:1px solid var(--border); color:inherit; background:var(--surface); font:inherit; height:37px; box-sizing:border-box; }
form input:focus-visible { outline:none; box-shadow:var(--wb-outline); border-color:var(--accent); }
form input:first-child { flex:1 1 140px; }
form button { height:37px; gap:5px; }
.scroll { max-height:208px; overflow:auto; margin-top:10px; }
.item { padding:12px 3px; line-height:1.5; border-bottom:1px solid var(--border); }
.item:last-child { border:0; }
.item input { width:16px; height:16px; accent-color:var(--accent); cursor:pointer; flex-shrink:0; }
.item span,.item a { flex:1; overflow-wrap:anywhere; }
.agenda .item { color:var(--text-primary); }
.agenda .item:hover,.item a:hover { color:var(--accent); }
.agenda .item svg { color:var(--text-tertiary); }
.agenda time { background:var(--bg-secondary); padding:4px 7px; font-size:12px; border-radius:6px; font-variant-numeric:tabular-nums; }
.agenda time.today { color:var(--accent); background:var(--accent-light); }
time,.remove { white-space:nowrap; }
.remove { background:none; border:0; padding:4px; cursor:pointer; }
.overdue,.line .overdue,.remove:hover,.notice { color:var(--danger); }
.done { opacity:.65; text-decoration:line-through; }
.desk-empty { text-align:center; justify-content:center; padding:20px 0; }
.task-enter-active,.task-leave-active,.task-move { transition:opacity .15s,transform .2s var(--wb-ease); }
.task-enter-from,.task-leave-to { opacity:0; transform:translateY(-5px); }
@media(max-width:1050px) {
  .desk-body { grid-template-columns:1fr; }
  nav a { padding:9px; }
}
@media(max-width:720px) {
  .desk-body section { padding:16px; }
  nav { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); }
  nav a { font-size:13px; gap:6px; }
  nav a:last-child { grid-column:1/-1; }
  form input:first-child { flex-basis:100%; }
  form input[type=date] { flex:1; }
  .item { gap:6px; }
}
</style>
