<template>
  <section class="daily" aria-label="每日工作中心">
    <header>
      <h3>每日工作中心 <small>{{ day?.today }}</small></h3>
      <nav v-if="day">
        <RouterLink v-if="day.canImport" to="/intake">合并报名表</RouterLink>
        <RouterLink v-if="day.canUpload" to="/intake?tab=files">整理资料</RouterLink>
        <RouterLink v-if="day.canFollow" to="/intake?tab=reminders">机构催收</RouterLink>
        <RouterLink v-if="day.canViewEvents" to="/events">赛事现场</RouterLink>
      </nav>
    </header>
    <p v-if="failure" role="alert">{{ failure }} <button class="btn-secondary btn-sm" @click="refresh">重试</button></p>
    <div v-if="day" class="desk-body">
      <div>
        <div class="line">
          <strong>个人待办</strong>
          <span class="overdue" v-if="late">{{ late }} 项逾期</span>
          <span>今日 {{ todayCount }} 项 · 待处理 {{ pending.length }} 项</span>
        </div>
        <form @submit.prevent="add">
          <input v-model.trim="title" maxlength="300" required placeholder="新增一条待办" aria-label="待办内容">
          <input v-model="dueDate" type="date" aria-label="待办日期">
          <button class="btn-primary btn-sm" :disabled="busy || !title">添加</button>
        </form>
        <div class="scroll">
          <div class="item" v-for="item in shown" :key="item.id">
            <input type="checkbox" :disabled="busy" :checked="!!item.done" :aria-label="'完成 ' + item.title"
              @click.prevent="change({ action: 'toggle', id: item.id, done: !item.done })">
            <RouterLink v-if="item.kind === 'followup'" :to="{ path: '/intake', query: {
              tab: 'reminders', org: item.orgId, project: item.projectId, stage: item.stage } }">跟进 · {{ item.title }}</RouterLink>
            <span v-else :class="{ done: item.done }">{{ item.title }}</span>
            <time :class="{ overdue: !item.done && item.dueDate && item.dueDate < day.today }">{{ item.dueDate || '未定' }}</time>
            <button v-if="item.kind === 'task'" :disabled="busy" class="remove" title="删除待办" @click="remove(item)">删除</button>
          </div>
        </div>
        <p v-if="!shown.length">待办已清空。安排下次机构跟进后，提醒会出现在这里。</p>
        <button v-if="finished.length" class="remove" @click="expanded = !expanded">
          {{ expanded ? '收起' : '查看' }}已完成待办（{{ finished.length }}）
        </button>
      </div>
      <div>
        <strong>项目日程 · 未来 14 天</strong>
        <div class="scroll">
          <RouterLink class="item" v-for="event in day.sessions" :key="JSON.stringify([event.projectId,event.stage])"
            :to="{ path: '/events', query: { project: event.projectId, stage: event.stage } }">
            <time>{{ event.startsAt.slice(0, 10) === day.today ? '今天' : event.startsAt.slice(5, 10) }} {{ event.startsAt.slice(11) }}</time>
            <span>{{ event.name }} · {{ event.stage }} · {{ event.venue }}</span><small>签到</small>
          </RouterLink>
          <RouterLink class="item" v-for="event in day.upcoming" :key="event.id + event.label" :to="'/projects/' + encodeURIComponent(event.id)">
            <time>{{ event.date === day.today ? '今天' : event.date.slice(5) }}</time>
            <span>{{ event.name }}</span><small>{{ event.label }}</small>
          </RouterLink>
        </div>
        <p v-if="!day.upcoming.length && !day.sessions?.length">近期没有项目开始或截止。</p>
      </div>
    </div>
  </section>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { get, post } from '../services/http.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'

const { confirm } = useConfirmDialog()
const toast = useToast()
const day = ref(null)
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
.daily { background: var(--bg-primary,white); padding: 20px 22px; border: 1px solid var(--border-color,#ddd); border-radius: 12px; margin-bottom: 28px; font-size: 14px; color: var(--text-primary,#222); }
header, nav, .line, .item, form { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
header { justify-content:space-between; margin-bottom:18px; }
h3 { font-size:17px; margin:0; }
small, time, p, .line span, .remove { color:var(--text-secondary,#686d77); font-size:13px; font-weight:400; }
small { margin-left:6px; }
a, .remove:hover { color:var(--accent,#3263ad); text-decoration:none; }
a:hover { text-decoration:underline; }
.desk-body { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); gap:26px; }
.desk-body>div+div { border-left:1px solid var(--border-color,#ddd); padding-left:24px; }
form { margin:12px 0; gap:8px; }
form input { min-width:0; border-radius:7px; padding:8px; border:1px solid var(--border-color,#ddd); color:inherit; background:var(--bg-primary,white); font:inherit; }
form input:first-child { flex:1 1 160px; }
.scroll { max-height:222px; overflow:auto; margin-top:8px; }
.item { flex-wrap:nowrap; border-bottom:1px solid var(--border-color,#ddd); padding:10px 0; }
.item span,.item a { flex:1; overflow-wrap:anywhere; }
time, .remove { white-space:nowrap; }
.remove { background:none; border:0; padding:4px; cursor:pointer; }
.overdue, .line .overdue { color:var(--danger,#c24130); }
.done { opacity:.65; text-decoration:line-through; }
@media(max-width:1000px) {
  .desk-body { grid-template-columns:1fr; gap:16px; }
  .desk-body>div+div { border:0; padding:0; }
}
</style>
