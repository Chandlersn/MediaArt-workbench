<script setup>
import { ref, computed, inject, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { destinations } from '../utils/navigation.js'
import { taskLinks } from '../utils/taskSearch.js'
import { useUserStore } from '../stores/user.js'
import { get } from '../services/http.js'

const router = useRouter()
const user = useUserStore()
const project = inject('workspaceProject', ref(''))
const input = ref(null)
const panel = ref(null)
const selected = ref(-1)
const filterOpen = ref(false)
const error = ref('')
const keyword = ref('')
const results = ref({})
const total = ref(0)
const open = ref(false)
const loading = ref(false)
const facets = ref({ modules: {}, types: {} })
let timer = null
let sequence = 0

// 维度筛选状态
const ALL_MODULES = ['projects', 'players', 'organizations', 'certificates', 'finances', 'knowledge', 'printLogs', 'files']
const modules = ref([...ALL_MODULES])
const typeFilter = ref('')
const entityFilter = ref('')
const dateFrom = ref('')
const dateTo = ref('')

const TYPE_LABELS = {
  projects: '项目', players: '选手', organizations: '机构', certificates: '证书',
  finances: '财务', knowledge: '业务资料', printLogs: '历史打印归档', files: '文件',
}

const hasAnyFilter = () =>
  !!typeFilter.value.trim() || !!entityFilter.value.trim() ||
  !!dateFrom.value || !!dateTo.value || modules.value.length < ALL_MODULES.length

const empty = computed(() => !keyword.value.trim() && !hasAnyFilter())
const links = computed(() => {
  if (empty.value) return destinations.filter(item => ['/projects', '/players', '/events', '/delivery', '/sheets', '/settings'].includes(item.route))
  if (hasAnyFilter() || !keyword.value.trim()) return []
  const pages = destinations.filter(item => item.title.includes(keyword.value.trim()))
  const tasks = taskLinks(keyword.value, user.can, project.value, router.currentRoute.value)
  return [...pages, ...tasks.filter(task => !pages.some(page => page.route === task.route.split('?')[0]))]
})
const items = computed(() => {
  const rows = [...links.value]
  if (!empty.value && !loading.value) {
    for (const [type, list] of Object.entries(results.value)) {
      rows.push(...list.slice(0, 6).map(item => ({ ...item, section: TYPE_LABELS[type] || type })))
    }
  }
  return rows
})
function resetResults() {
  results.value = {}
  total.value = 0
  facets.value = { modules: {}, types: {} }
  selected.value = -1
  error.value = ''
}
const search = (delay = false) => {
  clearTimeout(timer)
  const id = ++sequence
  const q = keyword.value.trim()
  resetResults()
  open.value = true
  if (!modules.value.length || empty.value) {
    loading.value = false
    return
  }
  loading.value = true
  if (delay === true) timer = setTimeout(() => loadRecords(id, q), 180)
  else loadRecords(id, q)
}

async function loadRecords(id, q) {
  try {
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (modules.value.length < ALL_MODULES.length) params.set('modules', modules.value.join(','))
    if (typeFilter.value.trim()) params.set('type', typeFilter.value.trim())
    if (entityFilter.value.trim()) params.set('entity', entityFilter.value.trim())
    if (dateFrom.value) params.set('dateFrom', dateFrom.value)
    if (dateTo.value) params.set('dateTo', dateTo.value)
    const data = await get(`/api/search?${params.toString()}`)
    if (id !== sequence) return
    results.value = (data && data.results) || {}
    total.value = (data && data.total) || 0
    facets.value = (data && data.facets) || { modules: {}, types: {} }
    open.value = true
  } catch (e) {
    if (id !== sequence) return
    error.value = e.message || '搜索失败，请重试'
    results.value = {}
    total.value = 0
  } finally {
    if (id === sequence) loading.value = false
  }
}

const onInput = () => search(true)
function onFocus() {
  if (!user.permissions) user.loadPermissions()
  onInput()
}

const toggleModule = (m) => {
  const i = modules.value.indexOf(m)
  if (i >= 0) modules.value.splice(i, 1)
  else modules.value.push(m)
  if (open.value) search()
}

const onFilterChange = () => {
  if (open.value) onInput()
}

const highlight = (text) => {
  const q = keyword.value.trim()
  const s = text == null ? '' : String(text)
  if (!q) return escapeHtml(s)
  const idx = s.toLowerCase().indexOf(q.toLowerCase())
  if (idx < 0) return escapeHtml(s)
  return escapeHtml(s.slice(0, idx)) + '<mark>' + escapeHtml(s.slice(idx, idx + q.length)) + '</mark>' + escapeHtml(s.slice(idx + q.length))
}

const formatSize = (n) => {
  if (!n) return ''
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

const close = () => {
  sequence++
  clearTimeout(timer)
  open.value = false
  loading.value = false
  selected.value = -1
}

const go = (item) => {
  if (item?.route === '/sheets' && project.value) {
    router.push({ path: '/sheets', query: { project: project.value } })
  } else if (item?.route) router.push(item.route === '/print' ? '/archive' : item.route)
  close()
  input.value?.blur()
  keyword.value = ''
}

const onClickOutside = (e) => {
  // The clicked control can disappear during this event (e.g. reset filters).
  if (!e.composedPath().includes(input.value?.parentElement)) close()
}

const escapeHtml = (s) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function resetFilters() {
  modules.value = [...ALL_MODULES]
  typeFilter.value = entityFilter.value = dateFrom.value = dateTo.value = ''
  // Focusing the input schedules the same query via onFocus.
  if (document.activeElement === input.value) search()
  else input.value?.focus()
}
function shortcut(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey ||
      !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
  if (!input.value || input.value.closest('[inert]') || document.querySelector('.modal-overlay.active, [aria-modal="true"], .confirm-dialog')) return
  event.preventDefault()
  input.value.focus()
  input.value.select()
  if (!open.value) onInput()
}
function keyboard(event) {
  if (event.isComposing) return
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    input.value?.blur()
  } else if (event.target === input.value && event.key === 'Enter' && open.value) {
    event.preventDefault()
    if (items.value.length) go(items.value[Math.max(0, selected.value)])
  } else if (event.target === input.value && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault()
    if (!open.value) onInput()
    const n = items.value.length
    if (!n) return
    const down = event.key === 'ArrowDown'
    selected.value = selected.value < 0 ? (down ? 0 : n - 1) : (selected.value + (down ? 1 : -1) + n) % n
    nextTick(() => panel.value?.querySelector('.gs-chosen')?.scrollIntoView({ block: 'nearest' }))
  }
}
function focusLeft(event) {
  if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
}
watch(() => router.currentRoute.value.fullPath, close)
onMounted(() => {
  document.addEventListener('click', onClickOutside)
  document.addEventListener('keydown', shortcut)
})
onUnmounted(() => {
  document.removeEventListener('click', onClickOutside)
  document.removeEventListener('keydown', shortcut)
  close()
})
</script>

<template>
  <div class="global-search" @keydown="keyboard" @focusout="focusLeft">
    <WorkspaceIcon name="search" class="gs-lens" />
    <input ref="input" v-model="keyword" type="text" class="gs-input" autocomplete="off" placeholder="搜功能或资料，试试「报销」"
      aria-label="全局搜索" role="combobox" aria-autocomplete="list" :aria-expanded="open" aria-controls="gs-options"
      :aria-activedescendant="selected >= 0 ? 'gs-option-' + selected : undefined" @input="onInput" @focus="onFocus" />
    <kbd v-if="!open && !keyword">Ctrl K</kbd>
    <button v-else-if="keyword" aria-label="清空搜索" class="gs-clear" @click="keyword = ''; input.focus(); onInput()">
      <WorkspaceIcon name="close" :size="16" />
    </button>
    <div v-if="open" ref="panel" class="gs-panel">
      <div class="gs-heading">
        <strong>{{ empty ? '快捷前往' : loading ? '搜索结果' : '搜索结果 · ' + (total + links.length) }}</strong>
        <button v-if="hasAnyFilter()" @click="resetFilters">重置筛选</button>
        <button :aria-expanded="filterOpen" @click="filterOpen = !filterOpen">
          <WorkspaceIcon name="sliders" :size="15" />{{ filterOpen ? '收起筛选' : hasAnyFilter() ? '已筛选' : '筛选' }}
        </button>
      </div>
      <div v-if="filterOpen" class="gs-filters">
        <div class="gs-filter-row">
          <button
            v-for="m in ALL_MODULES"
            :key="m"
            class="gs-chip"
            :class="{ active: modules.includes(m) }" :aria-pressed="modules.includes(m)"
            @click="toggleModule(m)"
          >{{ TYPE_LABELS[m] }}<span v-if="facets.modules[m]" class="gs-chip-count">{{ facets.modules[m] }}</span></button>
        </div>
        <div class="gs-filter-row">
          <input v-model="typeFilter" class="gs-field" type="text" placeholder="类型" aria-label="搜索类型" @input="onFilterChange" />
          <input v-model="entityFilter" class="gs-field" type="text" placeholder="归属实体" aria-label="归属实体" @input="onFilterChange" />
        </div>
        <div class="gs-filter-row">
          <input v-model="dateFrom" aria-label="搜索起始日期" class="gs-field" type="date" @change="onFilterChange" />
          <span class="gs-tilde">~</span>
          <input v-model="dateTo" aria-label="搜索截止日期" class="gs-field" type="date" @change="onFilterChange" />
        </div>
      </div>

      <div id="gs-options" role="listbox" aria-label="搜索结果">
        <div v-for="(item, index) in items" :id="'gs-option-' + index" :key="item.section + item.route + index"
          class="gs-item" role="option" :aria-selected="selected === index" :class="{ 'gs-chosen': selected === index }"
          @click="go(item)">
          <WorkspaceIcon v-if="item.icon" :name="item.icon" :size="16" />
          <span class="gs-name" v-html="highlight(item.title)"></span>
          <span class="gs-sub" v-if="item.sub">{{ item.sub }}</span>
          <span class="gs-meta">{{ item.section }} {{ item.kind === 'file' && item.size ? formatSize(item.size) : '' }}</span>
        </div>
      </div>
      <div v-if="loading" class="gs-empty" role="status">正在查找资料…</div>
      <div v-else-if="error" class="gs-empty" role="alert">{{ error }} <button @click="search()">重试</button></div>
      <div v-else-if="!items.length" class="gs-empty">{{ modules.length ? '未找到相关结果' : '请选择搜索范围' }}</div>
      <div class="gs-help">↑ ↓ 选择 &nbsp; Enter 打开 &nbsp; Esc 关闭</div>
    </div>
  </div>
</template>

<style scoped>
.global-search { position:relative; width:clamp(210px,27vw,390px); margin-right:8px; }
.gs-input {
  width:100%; height:38px; padding:8px 55px 8px 38px; border:1px solid var(--border); border-radius:10px;
  background:var(--bg-primary); color:var(--text-primary); font:inherit; font-size:13px; box-sizing:border-box;
  transition:box-shadow .16s,background .16s,border-color .16s;
}
.gs-input:focus { outline:none; border-color:var(--border-focus); box-shadow:var(--wb-outline); background:var(--surface); }
.gs-lens,kbd,.gs-clear { position:absolute; top:50%; transform:translateY(-50%); color:var(--text-secondary); }
.gs-lens { left:12px; pointer-events:none; }
kbd { right:10px; background:var(--surface); border:1px solid var(--border); padding:2px 6px; font:12px "Segoe UI",sans-serif; border-radius:5px; pointer-events:none; }
.gs-clear,.gs-panel button { background:none; border:0; color:var(--accent); cursor:pointer; padding:4px 6px; }
.gs-clear { right:6px; }
.gs-panel {
  position:absolute; top:calc(100% + 10px); right:0; width:480px; max-height:min(590px,calc(100vh - 96px)); overflow-y:auto;
  overscroll-behavior:contain; background:var(--surface); border:1px solid var(--border); border-radius:14px;
  box-shadow:var(--shadow-lg); z-index:1000; padding:10px; animation:wb-rise .17s var(--wb-ease);
}
.gs-heading { display:flex; align-items:center; gap:8px; padding:2px 6px 8px; font-size:13px; }
.gs-heading strong { margin-right:auto; }
.gs-heading button { display:inline-flex; align-items:center; gap:5px; }
.gs-help { padding:10px 6px 0; border-top:1px solid var(--border); margin-top:7px; font-size:12px; color:var(--text-secondary); }
@media(max-width:900px) {
  .global-search { flex:1; min-width:0; }
  .gs-panel { position:fixed; inset:60px 12px auto; width:auto; }
}
@media(max-width:580px) {
  kbd { display:none; }
  .gs-input { padding-right:25px; }
}
.gs-filters { border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 8px; }
.gs-filter-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 6px; }
.gs-filter-row:last-child { margin-bottom: 0; }
.gs-chip {
  padding: 4px 10px; border: 1px solid var(--border); border-radius: 999px;
  background: var(--surface); color: var(--text-tertiary); font-size: 12px; cursor: pointer;
  transition: all var(--transition-fast);
}
.gs-chip.active { border-color: var(--accent); color: var(--accent); background: var(--accent-light); }
.gs-chip-count { margin-left: 4px; font-size: 11px; opacity: 0.8; }
.gs-field {
  flex: 1; min-width: 90px; padding: 5px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm);
  background: var(--surface); color: var(--text-primary); font-size: 12px;
}
.gs-field:focus { outline: none; border-color: var(--border-focus); }
.gs-tilde { color: var(--text-tertiary); }
.gs-item {
  display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: var(--radius-sm);
  font-size: 14px; color: var(--text-primary); cursor: pointer; transition: background var(--transition-fast);
}
.gs-item:hover,.gs-chosen { background:var(--accent-light); color:var(--accent); }
.gs-name { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:20%; }
.gs-meta { white-space:nowrap; }
.gs-item svg { color:var(--accent); }
.gs-item :deep(mark) { background: var(--accent-light); color: var(--accent); padding: 0 2px; border-radius: 2px; }
.gs-sub { font-size: 12px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gs-meta { margin-left: auto; font-size: 11px; color: var(--text-tertiary); }
.gs-empty { padding: 16px; text-align: center; color: var(--text-tertiary); font-size: 13px; }
</style>
