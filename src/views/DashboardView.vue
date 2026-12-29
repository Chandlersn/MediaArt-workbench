<template>
  <div id="dashboard" class="dashboard-page desk-page">
    <PageHeader :title="authenticated ? '工作概览' : '媒体艺术智能工作台'">
      <template #eyebrow>
        <WorkspaceIcon name="calendar" :size="16" />{{ today }} <LocalApps />
      </template>
      <template #actions>
        <template v-if="authenticated">
          <div v-if="summary" role="group" aria-label="概览模式" class="mode">
            <button :aria-pressed="guided" @click="setMode('guided')">上手模式</button>
            <button :aria-pressed="!guided" @click="setMode('full')">完整概览</button>
          </div>
          <RouterLink
            v-for="item in actions"
            :key="item.label"
            :to="item.to"
            :class="item.icon === 'plus' && !guided ? 'btn-primary' : 'btn-secondary'"
          >
            <WorkspaceIcon :name="item.icon" :size="16" />{{ item.label }}
          </RouterLink>
        </template>
        <p v-else>登录后查看项目、选手和待办数据。请点击右上角“登录”。</p>
      </template>
    </PageHeader>

    <template v-if="authenticated">
      <ProjectDesk v-if="summary?.projectCount" :guided="guided" @scope="setActiveProject" />
      <p v-if="failed" role="alert">
        概览数据加载失败
        <button class="btn-secondary btn-sm" @click="loadDashboardData">重试</button>
      </p>
      <p v-else-if="!summary" role="status">正在读取工作概览…</p>
      <OnboardingGuide
        v-else-if="guided"
        :empty="summary.projectCount === 0"
        :project="activeProject"
        :scope="projectScope"
        :create="canCreate"
        :can-import="canImport"
      />
      <template v-else>
        <div class="stats-grid desk-metrics">
          <DeskMetric
            v-for="metric in metrics"
            :key="metric.key"
            :to="metric.path"
            :icon="metric.icon"
            :label="metric.label"
            :value="summary?.[metric.key] ?? '—'"
          />
        </div>

        <DailyDesk :project="activeProject" />
        <section v-if="summary?.recentProjects" class="recent-section">
          <header>
            <h3>最近项目</h3>
            <RouterLink to="/projects"
              >全部项目 <WorkspaceIcon name="arrow" :size="16"
            /></RouterLink>
          </header>
          <p v-if="summary.recentProjects.length === 0">
            暂无项目。{{ canCreate ? '点击上方「新建项目」开始安排活动。' : '' }}
          </p>
          <RouterLink
            v-for="project in summary.recentProjects"
            :key="project.id"
            class="desk-project"
            :to="'/projects/' + encodeURIComponent(project.id)"
          >
            <WorkspaceIcon name="folder" />
            <strong>{{ project.name }}</strong>
            <span>{{ project.type }}</span>
            <span class="project-state" :class="{ live: project.status === '进行中' }">{{
              project.status || '未设置状态'
            }}</span>
            <WorkspaceIcon name="next" :size="15" />
          </RouterLink>
        </section>
      </template>
    </template>
  </div>
</template>

<script setup>
import DeskMetric from '../components/DeskMetric.vue'
import { ref, onMounted, inject, computed, onBeforeUnmount } from 'vue'
import OnboardingGuide from '../components/OnboardingGuide.vue'
import { useUserStore } from '../stores/user.js'
import { getUserInfo } from '../utils/auth-constants.js'
import { overviewMode } from '../utils/homeGuide.js'
import LocalApps from '../components/LocalApps.vue'
import ProjectDesk from '../components/ProjectDesk.vue'
import DailyDesk from '../components/DailyDesk.vue'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { loadDashboard } from '../services/dashboard'
import { isAuthenticated } from '../services/auth'

const users = useUserStore()
const editable = key => users.can(key, 'view') && users.can(key, 'edit')
const canCreate = computed(() => editable('projects') && users.can('organizations', 'view'))
const canImport = computed(
  () => editable('players') && users.can('projects', 'view') && users.can('organizations', 'view')
)
const actions = computed(() => {
  if (!summary.value) return []
  const items = []
  if (canCreate.value && (!guided.value || summary.value.projectCount)) {
    items.push({
      to: guided.value ? '/projects/new?next=guide' : '/projects/new',
      icon: 'plus',
      label: '新建项目'
    })
  }
  if (guided.value) return items
  if (canImport.value)
    items.push({
      to: { path: '/players/new', query: { project: activeProject.value || undefined } },
      icon: 'team',
      label: '添加选手'
    })
  if (editable('organizations'))
    items.push({ to: '/organizations/new', icon: 'building', label: '添加机构' })
  if (users.can('settings', 'view'))
    items.push({ to: '/material-config', icon: 'sliders', label: '资料配置' })
  return items
})
const metrics = [
  { path: '/projects', icon: 'folder', key: 'projectCount', label: '项目总数' },
  { path: '/organizations', icon: 'building', key: 'organizationCount', label: '合作机构' },
  { path: '/players', icon: 'team', key: 'playerCount', label: '选手总数' },
  { path: '/projects?status=筹备中', icon: 'clock', key: 'preparingCount', label: '筹备中' }
]
const authenticated = isAuthenticated()
const summary = ref(null)
const activeProject = inject('workspaceProject')
const projectScope = ref({})
function setActiveProject(id, scope = {}) {
  activeProject.value = id
  projectScope.value = scope
}
const guided = ref(false)
const user = authenticated ? getUserInfo() : null
const modeKey = 'workbench_home_mode:' + (user?.id || user?.username || '')
function setMode(mode) {
  guided.value = mode === 'guided'
  try {
    localStorage.setItem(modeKey, mode)
  } catch {
    /* allow temporary choices */
  }
}
let current = true
onBeforeUnmount(() => {
  current = false
})
const failed = ref(false)
const today = inject('workspaceDate')
async function loadDashboardData() {
  if (!authenticated) return
  failed.value = false
  try {
    const [data] = await Promise.all([loadDashboard(), users.loadPermissions()])
    if (!current) return
    summary.value = data
    try {
      if (overviewMode(localStorage, modeKey, data, canCreate.value) === 'guided') setMode('guided')
    } catch {
      /* use the full overview when storage is unavailable */
    }
  } catch {
    failed.value = true
  }
}

onMounted(loadDashboardData)
</script>

<style scoped>
.dashboard-page a {
  text-decoration: none;
}
.mode {
  display: inline-flex;
  gap: 3px;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 11px;
  background: var(--surface);
}
.mode button {
  padding: 7px 13px;
  border: 0;
  border-radius: 8px;
  color: var(--text-secondary);
  background: transparent;
  font-size: 13px;
  cursor: pointer;
}
.mode button[aria-pressed='true'] {
  background: var(--accent);
  color: white;
  font-weight: 600;
}
.recent-section {
  border: 1px solid var(--border);
  border-radius: var(--desk-radius);
  background: var(--surface);
}
.recent-section header,
.desk-project,
.recent-section header a {
  display: flex;
  align-items: center;
  gap: 10px;
}
.recent-section p {
  color: var(--text-secondary);
  font-size: 13px;
}
.recent-section {
  padding: 18px 22px 10px;
  box-shadow: var(--shadow-sm);
}
.recent-section header {
  justify-content: space-between;
  margin-bottom: 10px;
}
.recent-section h3 {
  font-size: 17px;
  margin: 0;
}
.recent-section header a {
  font-size: 13px;
  color: var(--accent);
  gap: 5px;
}
.desk-project {
  border-top: 1px solid var(--border);
  padding: 13px 4px;
  gap: 14px;
  color: var(--text-secondary);
  font-size: 13px;
}
.desk-project strong {
  flex: 1;
  font-weight: 500;
  color: var(--text-primary);
  font-size: 14px;
  overflow-wrap: anywhere;
}
.desk-project:hover strong,
.desk-project svg:first-child {
  color: var(--accent);
}
.project-state {
  color: var(--accent);
  background: var(--accent-light);
  border-radius: 6px;
  padding: 3px 10px;
}
.project-state.live {
  color: var(--success);
  background: var(--success-light);
}
@media (max-width: 780px) {
  .desk-project span:not(.project-state) {
    display: none;
  }
}
</style>
