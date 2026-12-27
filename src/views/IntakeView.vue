<template>
  <main class="intake">
    <header class="page-header">
      <div><h2>报名与资料</h2><p v-if="context" class="muted">{{ context.players.length }} 位选手 · {{ context.organizations.length }} 家机构</p></div>
      <button class="btn-secondary" :disabled="loading || busy" @click="load">刷新名单</button>
    </header>
    <div class="intake-tabs" aria-label="工作步骤">
      <button v-for="tab in tabs" :key="tab.id" :disabled="busy" :aria-pressed="active === tab.id"
        @click="$router.replace({ path: '/intake', query: { ...route.query, tab: tab.id } })">
        {{ tab.name }}
      </button>
    </div>
    <p v-if="error" role="alert" class="warn">{{ error }}，请刷新名单。</p>
    <p v-if="loading" role="status">正在加载名单和资料要求…</p>
    <section v-if="context" class="intake-card">
      <RegistrationPanel v-show="active === 'registration'" :context="context"
        @busy="setBusy" @imported="load" />
      <FileOrganizer v-show="active === 'files'" :context="context" @busy="setBusy" />
      <ReminderPanel v-if="active === 'reminders' && !loading" :key="route.fullPath" :context="context" />
    </section>
  </main>
</template>
<script setup>
import { computed, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router'
import * as dataService from '../services/dataService.js'
import { get } from '../services/http.js'
import { usePlayerStore } from '../stores/player.js'
import { useToast } from '../composables/useToast.js'
import RegistrationPanel from '../components/intake/RegistrationPanel.vue'
import FileOrganizer from '../components/intake/FileOrganizer.vue'
import ReminderPanel from '../components/intake/ReminderPanel.vue'

const tabs = [{ id: 'registration', name: '合并报名表' }, { id: 'files', name: '整理资料' }, { id: 'reminders', name: '机构催收' }]
const route = useRoute()
const active = computed(() => tabs.find(t => t.id === route.query.tab)?.id || 'registration')
const context = shallowRef(null)
const loading = ref(false)
const busy = ref(false)
function setBusy(value) { busy.value = value }
const error = ref('')
const store = usePlayerStore()
const toast = useToast()
function canLeave() {
  if (busy.value) toast.warning('正在处理文件，请等本次请求结束后再离开')
  return !busy.value
}
onBeforeRouteLeave(canLeave)
onBeforeRouteUpdate(canLeave)
async function load() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const [ok, permissions] = await Promise.all([store.loadPlayers(), get('/api/data/workday')])
    if (!ok || !dataService.isLoaded('players')) throw new Error(store.error || '无法读取选手')
    const organizations = dataService.getData('organizations')
    const projects = dataService.getData('projects')
    const players = dataService.getData('players')
    const config = dataService.getData('config')
    const types = dataService.getData('materialTypes')
    const stageMaterials = config.stageMaterials || {}
    context.value = {
      players, organizations, projects, permissions, stageMaterials, types,
      orgNames: new Map(organizations.map(v => [v.id, v.name])),
      projectNames: new Map(projects.map(v => [v.id, v.name])),
      revision: dataService.getRevision('players'),
      stages: [...new Set(['初赛', '复赛', '市赛', '省赛', '国赛', '半决赛', '决赛',
        ...Object.keys(stageMaterials), ...players.map(v => v.stage).filter(Boolean)])]
    }
  } catch (e) { error.value = e.message }
  finally { loading.value = false }
}
onMounted(load)
</script>
<style>
.intake { max-width:1440px; margin:auto; padding:24px; color:var(--text-primary,#202631); font-size:14px; }
.intake .page-header, .intake .bar, .intake .intake-tabs { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
.intake .page-header { justify-content:space-between; margin:0 0 14px; }
.intake h2, .intake h3, .intake h4 { margin:0; }
.intake h3 { font-size:17px; }
.intake p { line-height:1.65; margin:6px 0 12px; }
.intake .muted, .intake small { color:var(--text-secondary,#626c7e); font-size:13px; }
.intake .warn { color:var(--warning-text,#ad600c); }
.intake .intake-tabs { gap:24px; }
.intake .intake-tabs button { border:none; background:none; cursor:pointer; color:var(--text-secondary,#626c7e); font:inherit; font-weight:600; border-bottom:3px solid transparent; padding:12px 2px; }
.intake .intake-tabs button[aria-pressed=true] { border-color:currentColor; color:var(--accent,#336dd8); }
.intake-card { padding:24px; margin-top:14px; background: var(--bg-primary,#fff); border-radius:12px; border:1px solid var(--border-color,#e5e7ed); }
.intake .bar { margin:14px 0; }
.intake .bar label { display:flex; align-items:center; gap:6px; }
.intake .bar .push { margin-left:auto; }
.intake :is(input:not([type=checkbox],[type=file]),select,textarea) { min-width:0; max-width:100%; background-color:var(--bg-primary,#fff); color:inherit; border:1px solid var(--border-color,#dbe0e8); padding:8px 10px; border-radius:7px; font:inherit; }
.intake :is(select,input) { accent-color:var(--accent,#336dd8); }
.intake select { padding-right:32px!important; min-width:100px!important; }
.intake td input[list] { width:100%; box-sizing:border-box; }
.intake .good { color:var(--intake-ready,#15734f); }
.intake button:disabled { cursor:not-allowed; opacity:.52; }
.intake .table-box { overflow:auto; max-height: min(62vh,720px); border:1px solid var(--border-color,#e5e7ed); border-radius:9px; }
.intake table { width:100%; border-collapse:collapse; font-size:13px; text-align:left; }
.intake th { position:sticky; top:0; background:var(--bg-secondary,#f4f6fa); z-index:1; }
.intake th,.intake td { padding:11px 10px; border-bottom:1px solid var(--border-color,#e5e7ed); max-width:300px; overflow-wrap:anywhere; }
.intake td small { display:block; margin-top:4px; }
.intake .note { border-left:3px solid var(--accent,#336dd8); padding:10px 14px; background:var(--bg-secondary,#f6f8fb); margin:14px 0; max-height:180px; overflow:auto; overflow-wrap:anywhere; line-height:1.7; }
.intake .note summary { cursor:pointer; }
.intake .strip { justify-content:flex-end; }
.intake .strip span:first-child { margin-right:auto; }
@media(max-width:780px) {
  .intake,.intake-card { padding:12px; }
  .intake .intake-tabs { gap:15px; }
  .intake table { min-width:720px; }
}
</style>
