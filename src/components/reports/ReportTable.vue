<template>
  <section ref="section" class="breakdown" aria-label="项目明细">
    <div class="tabline">
      <nav aria-label="看板分类">
        <button v-for="item in tables" :key="item.id" :aria-pressed="item.id === table.id" @click="select(item.id)">
          {{ item.title }}<span v-if="item.id === 'tasks'">{{ item.rows.length }}</span>
        </button>
      </nav>
      <label class="find">
        <WorkspaceIcon name="search" :size="16" />
        <input v-model.trim="keyword" type="search" aria-label="筛选当前表格" :placeholder="placeholder" @keydown.esc="keyword = ''" />
      </label>
    </div>
    <div :key="table.id" class="contents">
      <div v-if="table.id === 'finance'" class="money-totals">
        <div v-for="item in totals" :key="item.name">{{ item.name }} <strong>{{ item.amount }}</strong></div>
        <RouterLink :to="{ path: '/finance/costs', query: { project } }">成本与结算 →</RouterLink>
      </div>
      <div v-if="rows.length" class="scroll" tabindex="0" :aria-label="table.title" role="region">
        <table :class="table.id">
          <thead>
            <tr>
              <th v-for="[key, title] in columns" :key="key" scope="col">{{ title }}</th>
              <th v-if="hasLink" scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in rows" :key="index" :class="{ clickable: hasLink }" @click="openRow($event, row)">
              <template v-if="table.id === 'tasks'">
                <td><span class="badge" :class="{ cert: row.type === '证书' }">{{ row.type }}</span></td>
                <td class="title">{{ row.scope }}</td>
                <td :class="{ attention: row.attention }">{{ row.name }}</td>
                <td><b>{{ number(row.value) }}</b> <small>{{ row.unit }}</small></td>
              </template>
              <template v-else>
                <td v-for="[key] in columns" :key="key" :class="{ title: key === 'name', muted: row[key] === 0 }">
                  <template v-if="key === 'name'">
                    {{ row.name || '未填赛段' }}
                    <small v-if="row.startsAt" class="when">{{ reportTime(row.startsAt) }} · {{ row.venue }}</small>
                  </template>
                  <template v-else-if="key === 'net'">{{ money(row.income - row.expense) }}</template>
                  <template v-else-if="key === 'income' || key === 'expense'">{{ money(row[key]) }}</template>
                  <template v-else>{{ number(row[key]) }}</template>
                </td>
              </template>
              <td v-if="hasLink" class="action">
                <RouterLink :to="link(row)">
                  {{ row.label || (table.id === 'batches' ? '查看证书' : row.name ? '赛事现场' : '查看选手') }}
                  <WorkspaceIcon name="arrow" :size="15" />
                </RouterLink>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="empty" role="status">
        <WorkspaceIcon :name="keyword ? 'search' : table.id === 'tasks' ? 'done' : 'chart'" :size="26" />
        <span v-if="keyword">没有符合筛选条件的记录</span>
        <span v-else-if="table.id === 'tasks'">暂无待处理事项</span>
        <span v-else>当前项目暂无{{ table.title }}记录</span>
        <button v-if="keyword" class="btn-secondary btn-sm" @click="keyword = ''">清除筛选</button>
      </div>
      <PageStrip v-if="filtered.length > size" v-model:page="page" :size="size" :count="filtered.length" />
      <p class="note"><WorkspaceIcon name="help" :size="15" />{{ table.note }}</p>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { batchTarget, reportSections, reportTime, stageTarget } from '../../utils/projectReport.js'
import { taskLink } from '../../utils/taskNavigation.js'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import PageStrip from '../intake/PageStrip.vue'

const props = defineProps({ report: { type: Object, required: true }, project: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
const section = ref(null)
onMounted(() => {
  if (route.query.sheet === 'tasks') section.value.scrollIntoView({ block: 'start' })
})
const keyword = ref('')
const page = ref(1)
const size = 20
const tables = computed(() => reportSections(props.project, props.report))
const table = computed(() => tables.value.find(t => t.id === route.query.sheet) || tables.value[0])
const hasLink = computed(() => ['tasks', 'stages', 'batches'].includes(table.value.id))
const columns = computed(() => table.value.columns.filter(([key]) => !['unit', 'startsAt', 'venue'].includes(key)))
const placeholder = computed(() => ({
  tasks: '搜索赛段、批次或事项', stages: '搜索赛段或场地', batches: '搜索批次',
  awards: '搜索奖项', orgs: '搜索机构', finance: '搜索分类'
})[table.value.id])
const filtered = computed(() => {
  const key = keyword.value.toLowerCase()
  if (!key) return table.value.rows
  return table.value.rows.filter(row =>
    [row.name || '未填赛段', row.scope, row.type, row.venue, row.label].some(s => s?.toLowerCase().includes(key)))
})
const rows = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const number = n => n.toLocaleString('zh-CN')
const currency = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
const money = cents => currency.format(cents / 100)
const totals = computed(() => {
  const f = props.report.finance
  return [{ name: '收入', amount: money(f.income) }, { name: '支出', amount: money(f.expense) },
    { name: '结余', amount: money(f.income - f.expense) }]
})

function link(row) {
  if (table.value.id === 'batches') return batchTarget(props.project, row.id)
  return row.target ? taskLink(row.target, 'report') : stageTarget(props.project, row.name)
}

function openRow(event, row) {
  if (!hasLink.value || event.target.closest('a') || window.getSelection()?.toString()) return
  router.push(link(row))
}

function select(id) {
  if (id === table.value.id) return
  router.replace({ path: '/reports', query: { project: props.project, sheet: id === 'tasks' ? undefined : id } })
}

watch(() => table.value.id, () => {
  keyword.value = ''
  page.value = 1
})

watch(keyword, () => { page.value = 1 })
watch(filtered, list => { if ((page.value - 1) * size >= list.length) page.value = 1 })
</script>

<style scoped>
.breakdown { scroll-margin-top:calc(var(--bar) + 16px); border-radius:16px; border:1px solid var(--border); background:var(--surface); box-shadow:var(--shadow-sm); overflow:hidden; }
.tabline,nav,nav button,.find,.action a,.note,.money-totals,.empty,:deep(.strip) { display:flex; align-items:center; }
.tabline { justify-content:space-between; gap:10px; flex-wrap:wrap; padding:0 20px; }
nav { gap:23px; flex-wrap:wrap; }
nav button {
  position:relative; background:none; color:var(--text-secondary); border:0; padding:18px 0; font-size:14px;
  font-weight:600; gap:6px; transition:color .16s; cursor:pointer;
}
nav button::after { content:""; position:absolute; inset:auto 0 0; height:3px; border-radius:4px 4px 0 0; background:currentColor; transform:scaleX(0); transition:transform .22s var(--wb-ease); }
nav button[aria-pressed=true],nav button:hover { color:var(--accent); }
nav button[aria-pressed=true]::after { transform:scaleX(1); }
nav button span { color:var(--accent); background:var(--accent-light); border-radius:6px; padding:2px 6px; font-size:12px; }
.find { position:relative; max-width:100%; }
.find svg { position:absolute; left:10px; color:var(--text-secondary); }
.find input { width:210px; min-width:0; font-size:13px; background:var(--bg-primary); border-radius:9px; border:1px solid var(--border); color:var(--text-primary); padding:8px 10px 8px 33px; }
.contents { animation:wb-rise .2s var(--wb-ease); }
.scroll { overflow-x:auto; }
.scroll:focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
table { width:100%; border-spacing:0; border-collapse:collapse; font-size:14px; }
th,td { border-top:1px solid var(--border); padding:14px; text-align:right; white-space:nowrap; }
th { background:var(--bg-primary); font-weight:500; font-size:13px; color:var(--text-secondary); padding-block:11px; }
th:first-child,td:first-child { padding-left:21px; text-align:left; }
th:last-child,td:last-child { padding-right:21px; }
.tasks :is(th,td):nth-child(-n+3) { text-align:left; }
.tasks :is(th,td):first-child { width:12%; }
.tasks :is(th,td):nth-child(2) { width:30%; }
.title { font-weight:600; white-space:normal; overflow-wrap:anywhere; min-width:120px; max-width:340px; }
.muted,small,.note,.empty,:deep(.strip) { color:var(--text-secondary); }
.when { display:block; margin-top:5px; font-weight:400; }
.badge { background:var(--accent-light); color:var(--accent); font-size:12px; border-radius:6px; padding:4px 9px; font-weight:600; }
.cert { background:color-mix(in srgb,#149b82 11%,var(--surface)); color:var(--success); }
.attention { color:var(--warning); }
[data-theme="dark"] .cert { color:var(--success); }
[data-theme="dark"] .attention { color:var(--warning); }
tr { transition:background-color .16s; }
tbody tr:hover { background:color-mix(in srgb,var(--accent-light) 55%,var(--surface)); }
.clickable { cursor:pointer; }
.action a { display:inline-flex; color:var(--accent); text-decoration:none; gap:6px; font-weight:600; font-size:13px; }
.action svg { transition:transform .2s var(--wb-ease); }
.clickable:hover svg { transform:translateX(3px); }
.action a:hover { text-decoration:underline; }
.money-totals { gap:15px 32px; padding:16px 21px; flex-wrap:wrap; font-size:14px; border-top:1px solid var(--border); }
.money-totals strong { margin-left:5px; font-size:18px; overflow-wrap:anywhere; }
.empty { flex-direction:column; justify-content:center; gap:10px; min-height:160px; border-top:1px solid var(--border); font-size:14px; }
:deep(.strip) { flex-wrap:wrap; gap:10px; padding:12px 20px; justify-content:flex-end; font-size:13px; border-top:1px solid var(--border); }
.note { border-top:1px solid var(--border); margin:0; gap:7px; padding:14px 20px; font-size:12px; line-height:1.6; }
@media(max-width:1100px) {
  .tabline { padding:0 15px 12px; }
  nav { gap:0 15px; }
  nav button { padding:13px 0; }
}
@media(max-width:650px) {
  .find,.find input { width:100%; }
  nav { display:grid; grid-template-columns:repeat(3,1fr); width:100%; gap:0 8px; }
  nav button { justify-content:center; font-size:13px; }
  .tasks,.tasks tbody { display:block; }
  .tasks thead { display:none; }
  .tasks tr { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:10px; border-top:1px solid var(--border); padding:14px; }
  .tasks tr td:nth-child(n) { width:auto; padding:0; border:0; }
  .tasks .title { min-width:0; }
  .tasks td:nth-child(3) { grid-column:1/3; color:var(--text-secondary); font-size:13px; }
  .tasks td:nth-child(4) { grid-area:1/3; }
  .note { padding:12px 14px; align-items:flex-start; }
  .note svg { margin-top:2px; }
}
</style>
