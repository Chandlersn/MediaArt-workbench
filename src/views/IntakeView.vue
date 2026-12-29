<template>
  <main class="intake desk-page">
    <PageHeader title="报名与资料">
      <template v-if="context" #description>{{ context.players.length }} 位选手 · {{ context.organizations.length }} 家机构</template>
      <template #actions>
        <button class="btn-secondary" :disabled="loading || busy" @click="load"><WorkspaceIcon name="refresh" :size="16" />刷新名单</button>
      </template>
    </PageHeader>
    <div class="intake-tabs" aria-label="工作步骤">
      <button v-for="tab in tabs" :key="tab.id" :disabled="busy" :aria-pressed="active === tab.id"
        @click="$router.replace({ path: '/intake', query: { ...route.query, tab: tab.id } })">
        {{ tab.name }}
      </button>
    </div>
    <p v-if="error" role="alert" class="warn">{{ error }}，请刷新名单。</p>
    <p v-if="loading" role="status">正在加载名单和资料要求…</p>
    <section v-if="context" class="intake-card">
      <RegistrationPanel v-show="active === 'registration'" :context="context" :offer-project="offerProject"
        @busy="setBusy" @imported="load" />
      <FileOrganizer v-show="active === 'files'" :context="context" @busy="setBusy" />
      <ReminderPanel v-if="active === 'reminders' && !loading" :key="route.fullPath" :context="context" />
    </section>
  </main>
</template>
<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute } from 'vue-router'
import * as dataService from '../services/dataService.js'
import { stagesFor, withHistory } from '../utils/stages.js'
import { get } from '../services/http.js'
import { usePlayerStore } from '../stores/player.js'
import { useUserStore } from '../stores/user.js'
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
const users = useUserStore()
// A missing or permission-filtered projects section also reads as [].
const firstProject = computed(() => active.value === 'registration' && !loading.value && !error.value &&
  context.value?.permissions.canImport && context.value.projectsVisible && context.value.projects.length === 0)
watch(firstProject, eligible => {
  if (eligible && !users.permissions) users.loadPermissions()
})
const offerProject = computed(() => firstProject.value && users.can('projects', 'view') &&
  users.can('projects', 'edit') && users.can('players', 'view') && users.can('players', 'edit'))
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
    const [ok, permissions] = await Promise.all([
      store.loadPlayers(), get('/api/data/workday')
    ])
    if (!ok || !dataService.isLoaded('players')) throw new Error(store.error || '无法读取选手')
    const organizations = dataService.getData('organizations')
    const projects = dataService.getData('projects')
    const players = dataService.getData('players')
    const config = dataService.getData('config')
    const types = dataService.getData('materialTypes')
    const stageMaterials = config.stageMaterials || {}
    const commonStages = stagesFor(null, config.stages)
    context.value = {
      players, organizations, projects, permissions, stageMaterials, types,
      projectsVisible: dataService.isLoaded('projects') && !!dataService.getRevision('projects'),
      orgNames: new Map(organizations.map(v => [v.id, v.name])),
      projectNames: new Map(projects.map(v => [v.id, v.name])),
      commonStages,
      stages: withHistory(commonStages, [...projects.flatMap(p => p.stageNames || []),
        ...Object.keys(stageMaterials), ...players.map(v => v.stage)])
    }
  } catch (e) { error.value = e.message }
  finally { loading.value = false }
}
onMounted(load)
</script>
<style>
.intake .bar { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
.intake h2, .intake h3, .intake h4 { margin:0; }
.intake h3 { font-size:17px; }
.intake p { line-height:1.65; margin:6px 0 12px; }
.intake .muted, .intake small { color:var(--text-secondary,#626c7e); font-size:13px; }
.intake .warn { color:var(--warning-text,#ad600c); }
.intake-card { padding:24px; margin-top:14px; background: var(--bg-primary,#fff); border-radius:12px; border:1px solid var(--border-color,#e5e7ed); }
.intake .bar { margin:14px 0; }
.intake .bar label { display:flex; align-items:center; gap:6px; }
.intake .bar .push { margin-left:auto; }
.intake :is(input:not([type=checkbox],[type=file]),select,textarea) { min-width:0; max-width:100%; background-color:var(--bg-primary,#fff); color:inherit; border:1px solid var(--border-color,#dbe0e8); padding:8px 10px; border-radius:7px; font:inherit; }
.intake :is(select,input) { accent-color:var(--accent,#336dd8); }
.intake select { padding-right:32px!important; min-width:100px!important; }
.intake td input[list] { width:100%; box-sizing:border-box; }
.intake .good { color:var(--success); }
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
  .intake table { min-width:720px; }
}
</style>
