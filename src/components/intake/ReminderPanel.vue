<template>
  <div>
    <div class="bar">
      <h3>机构催收</h3>
      <select v-model="project" aria-label="筛选催收项目">
        <option value="">全部项目</option><option v-for="p in context.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
      <select v-model="stage" aria-label="筛选催收赛段">
        <option value="">全部赛段</option><option v-for="s in context.stages" :key="s">{{ s }}</option>
      </select>
      <button class="btn-secondary push" :disabled="loading || saving" @click="scan">重新核对</button>
    </div>
    <p class="muted">按当前赛段要求核对磁盘文件。未配置要求、扫描失败或重名且有旧档的选手列入待核对，不进入催收内容。<RouterLink to="/material-config">查看资料配置</RouterLink></p>
    <p class="warn" role="alert" v-if="error">{{ error }}</p>
    <p v-if="loading" role="status">正在核对 {{ context.players.length }} 位选手的资料…</p>
    <p v-else-if="!groups.length">当前范围暂无选手。</p>
    <div v-else class="reminder-grid">
      <aside>
        <input v-model.trim="search" placeholder="搜索机构" aria-label="搜索机构">
        <div class="org-list">
          <button v-for="g in available" :key="g.id" :class="{ chosen: group?.id === g.id }" @click="org = g.id">
            <b>{{ g.name }}</b><small>齐全 {{ g.ready }}/{{ g.total }} 人 · 缺 {{ g.count }} 项 · 待核对 {{ g.unknown.length }} 人</small>
            <progress :max="g.total" :value="g.ready" />
          </button>
        </div>
      </aside>
      <div v-if="group" class="reminder-detail">
        <h3>{{ group.name }}</h3>
        <p>{{ group.missing.length }} 人待补交，共 {{ group.count }} 项 <span v-if="contact"> · 联系人 {{ contact }}</span></p>
        <details v-if="group.unknown.length" class="note">
          <summary>待核对 {{ group.unknown.length }} 人</summary>
          <div v-for="p in group.unknown" :key="p.id">
            <RouterLink :to="'/players/' + encodeURIComponent(p.id)">{{ p.name }}</RouterLink> · {{ p.stage }} ·
            {{ p.scanState === 'failed' ? '扫描失败' : p.scanState === 'ambiguous' ? '同名旧档' : '未配置要求' }}
          </div>
        </details>
        <p v-if="!group.id" class="warn">请先在选手详情中分配机构。</p>
        <template v-else-if="group.missing.length">
          <div class="bar">
            <label>补交截止 <input type="date" v-model="deadline"></label>
            <button class="btn-secondary" @click="download">导出缺项清单</button>
            <button class="btn-primary" @click="copy">复制催收文案</button>
          </div>
          <textarea aria-label="催收文案" ref="preview" readonly :value="message" rows="7" />
          <small>仅生成文案，复制后请自行发送。</small>
        </template>
        <p v-else-if="!group.unknown.length" class="good">当前范围资料已齐全。</p>
        <template v-if="group.id && context.permissions.canFollow">
          <h4>跟进记录 · {{ history.length }} 条</h4>
          <p class="muted">按当前机构、项目和赛段保存。设置日期后会在首页提醒，留空会结束本范围上一次提醒。</p>
          <form class="bar" @submit.prevent="record">
            <input v-model.trim="note" maxlength="200" placeholder="记录联系情况或机构回复" aria-label="跟进备注">
            <label>下次跟进 <input type="date" v-model="next"></label>
            <button class="btn-secondary" :disabled="saving || loading">记录跟进</button>
          </form>
          <div class="history">
            <p v-for="item in history" :key="item.id">
              <small>{{ item.createdAt.slice(0, 16).replace('T', ' ') }} · {{ item.done ? '已结束' : item.dueDate + ' 跟进' }}</small><br>
              {{ item.title }}
            </p>
          </div>
        </template>
      </div>
      <p v-else>没有匹配的机构。</p>
    </div>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { get, post } from '../../services/http.js'
import { useToast } from '../../composables/useToast.js'
import { usePlayerStore } from '../../stores/player.js'
import { groupReminders, reminderText } from '../../utils/intake.js'

const props = defineProps({ context: { type: Object, required: true } })
const toast = useToast()
const store = usePlayerStore()
const route = useRoute()
const org = ref(route.query.org ?? null)
const project = ref(route.query.project || '')
const stage = ref(route.query.stage || '')
const search = ref('')
const deadline = ref('')
const next = ref('')
const note = ref('')
const saving = ref(false)
const loading = ref(false)
const players = shallowRef([])
const records = shallowRef([])
const error = ref('')
const preview = ref(null)
let alive = true
const groups = computed(() => groupReminders(players.value, props.context.orgNames, project.value, stage.value))
const available = computed(() => groups.value.filter(g => g.name.toLowerCase().includes(search.value.toLowerCase())))
const group = computed(() => available.value.find(g => g.id === org.value) ||
  (org.value === null || search.value ? available.value[0] : undefined))
const contact = computed(() => props.context.organizations.find(o => o.id === group.value?.id)?.contact || '')
const message = computed(() => reminderText(group.value, contact.value, props.context.projectNames, deadline.value))
const history = computed(() => records.value.filter(r => r.orgId === group.value?.id && r.projectId === project.value && r.stage === stage.value))
watch([project, stage], () => {
  if (!available.value.some(g => g.id === org.value)) org.value = null
})
watch([() => group.value?.id, project, stage], () => { note.value = ''; next.value = '' })
async function getHistory() {
  records.value = (await get('/api/data/workday?history=1')).followups
}
async function scan() {
  loading.value = true
  error.value = ''
  const list = props.context.players.map(p => ({ ...p }))
  try {
    await store.refreshMissingMaterials(list, () => alive)
    if (!alive) return
    const counts = new Map()
    for (const p of list) counts.set(p.name, (counts.get(p.name) || 0) + 1)
    for (const p of list) {
      if (p.scanState === 'scanned' && counts.get(p.name) > 1 && p.materials.some(m => !m.playerId)) p.scanState = 'ambiguous'
    }
    players.value = list
    await getHistory()
  } catch (e) { error.value = e.message }
  finally { loading.value = false }
}
async function record() {
  if (saving.value || !group.value?.id) return
  const g = group.value
  const title = g.name + ' · ' + (note.value || '已跟进，' + g.missing.length + ' 人待补交 ' + g.count + ' 项')
  saving.value = true
  try {
    await post('/api/data/workday', { action: 'followup', orgId: g.id, projectId: project.value, stage: stage.value,
      title, dueDate: next.value })
    toast.success('已记录跟进')
    next.value = ''
    note.value = ''
    if (alive) await getHistory()
  } catch (e) { toast.error(e.message) }
  finally { saving.value = false }
}
async function copy() {
  try { await navigator.clipboard.writeText(message.value); toast.success('催收文案已复制') }
  catch { preview.value?.select(); toast.warning('已选中文案，请按 Ctrl+C 复制') }
}
async function download() {
  const g = group.value
  const rows = [['机构', '项目', '姓名', '赛段', '缺少资料', '补交截止'], ...g.missing.map(p =>
    [g.name, props.context.projectNames.get(p.projectId) || '', p.name, p.stage, p.missingTypes.join('、'), deadline.value])]
  try {
    const { utils, writeFile } = await import('xlsx')
    if (!alive) return
    const book = utils.book_new()
    const sheet = utils.aoa_to_sheet(rows)
    sheet['!cols'] = [22, 22, 14, 12, 36, 15].map(wch => ({ wch }))
    utils.book_append_sheet(book, sheet, '待补资料')
    writeFile(book, g.name.replace(/[\\/:*?"<>|]/g, '_') + '-待补资料.xlsx')
  } catch (e) { toast.error(e.message) }
}
onMounted(scan)
onBeforeUnmount(() => { alive = false })
</script>
<style scoped>
.reminder-grid { display:grid; gap:24px; grid-template-columns:minmax(220px, 28%) minmax(0,1fr); margin-top:20px; }
aside input, textarea, progress { width:100%; box-sizing:border-box; }
.org-list, .history { overflow:auto; max-height:55vh; margin-top:10px; }
.org-list button { display:block; width:100%; padding:14px; border-radius:8px; color:inherit; border:1px solid transparent; text-align:left; background:none; cursor:pointer; overflow-wrap:anywhere; }
.org-list button:hover,.org-list .chosen { background:var(--bg-secondary,#f5f8fa); border-color:var(--accent,#3263ad); }
.org-list small { display:block; margin:5px 0; }
progress { height:8px; accent-color:var(--accent,#3263ad); }
textarea { line-height:1.8!important; resize:vertical; }
.reminder-detail h4 { margin-top:22px; padding-top:18px; border-top:1px solid var(--border-color,#ddd); }
.reminder-detail form>input { flex:1 1 180px; }
.history { max-height:230px; overflow-wrap:anywhere; }
@media(max-width:900px){ .reminder-grid{ grid-template-columns:1fr; } .org-list{ max-height:180px; } }
</style>
