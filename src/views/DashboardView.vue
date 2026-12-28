<template>
  <div id="dashboard" class="dashboard-page">
    <header class="desk-banner">
      <DashboardArt />
      <div class="desk-intro">
        <div class="desk-day"><WorkspaceIcon name="calendar" :size="16" />{{ today }} <LocalApps /></div>
        <h2>{{ authenticated ? '工作概览' : '媒体艺术智能工作台' }}</h2>
        <div class="desk-actions" v-if="authenticated">
          <RouterLink v-for="item in actions" :key="item.path" :to="item.path === '/players/new' && activeProject ? { path: item.path, query: { project: activeProject } } : item.path"
            :class="item.icon === 'plus' ? 'btn-primary' : 'btn-secondary'">
            <WorkspaceIcon :name="item.icon" :size="16" />{{ item.label }}
          </RouterLink>
        </div>
        <p v-else>登录后查看项目、选手和待办数据。请点击右上角“登录”。</p>
      </div>
    </header>

    <template v-if="authenticated">
      <ProjectDesk v-if="summary?.projectCount" @scope="setActiveProject" />
      <p v-if="failed" role="alert">
        概览数据加载失败
        <button class="btn-secondary btn-sm" @click="loadDashboardData">重试</button>
      </p>
      <div class="stats-grid" :aria-busy="!summary && !failed">
        <RouterLink v-for="metric in metrics" :key="metric.key" class="desk-metric" :to="metric.path">
          <span class="metric-icon"><WorkspaceIcon :name="metric.icon" :size="23" /></span>
          <span>
            <span class="metric-label">{{ metric.label }}</span>
            <b class="stat-value">{{ summary?.[metric.key] ?? '—' }}</b>
          </span>
          <WorkspaceIcon class="metric-go" name="next" :size="15" />
        </RouterLink>
      </div>

      <DailyDesk :project="activeProject" />
      <section v-if="summary?.recentProjects" class="recent-section">
        <header>
          <h3>最近项目</h3>
          <RouterLink to="/projects">全部项目 <WorkspaceIcon name="arrow" :size="16" /></RouterLink>
        </header>
        <p v-if="summary.recentProjects.length === 0">暂无项目。点击上方「新建项目」开始安排活动。</p>
        <RouterLink v-for="project in summary.recentProjects" :key="project.id" class="desk-project"
          :to="'/projects/' + encodeURIComponent(project.id)">
          <WorkspaceIcon name="folder" />
          <strong>{{ project.name }}</strong>
          <span>{{ project.type }}</span>
          <span class="project-state" :class="{ live: project.status === '进行中' }">{{ project.status || '未设置状态' }}</span>
          <WorkspaceIcon name="next" :size="15" />
        </RouterLink>
      </section>
    </template>
  </div>
</template>

<script setup>
import { ref, onMounted, inject } from 'vue'
import LocalApps from '../components/LocalApps.vue'
import ProjectDesk from '../components/ProjectDesk.vue'
import DailyDesk from '../components/DailyDesk.vue'
import DashboardArt from '../components/DashboardArt.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { loadDashboard } from '../services/dashboard'
import { isAuthenticated } from '../services/auth'

const actions = [
  { path: '/projects/new', icon: 'plus', label: '新建项目' },
  { path: '/players/new', icon: 'team', label: '添加选手' },
  { path: '/organizations/new', icon: 'building', label: '添加机构' },
  { path: '/material-config', icon: 'sliders', label: '资料配置' }
]
const metrics = [
  { path: '/projects', icon: 'folder', key: 'projectCount', label: '项目总数' },
  { path: '/organizations', icon: 'building', key: 'organizationCount', label: '合作机构' },
  { path: '/players', icon: 'team', key: 'playerCount', label: '选手总数' },
  { path: '/projects?status=筹备中', icon: 'clock', key: 'preparingCount', label: '筹备中' }
]
const authenticated = isAuthenticated()
const summary = ref(null)
const activeProject = ref('')
function setActiveProject(id) { activeProject.value = id }
const failed = ref(false)
const today = inject('workspaceDate')
async function loadDashboardData() {
  if (!authenticated) return
  failed.value = false
  try { summary.value = await loadDashboard() }
  catch { failed.value = true }
}

onMounted(loadDashboardData)
</script>

<style scoped>
.dashboard-page {
  max-width:1460px; margin:auto; padding:22px 24px 36px; font-size:14px;
  --desk-gap:18px;
}
.dashboard-page a { text-decoration:none; }
.desk-banner,.recent-section,.desk-metric { border:1px solid var(--border); border-radius:16px; background:var(--surface); }
.desk-banner {
  position:relative; overflow:hidden; padding:16px 24px; isolation:isolate;
  background:linear-gradient(107deg,#edf2ff 0%,#e6f1ff 59%,#dce6ff 100%);
  border-color:#d9e4fa;
}
[data-theme="dark"] .desk-banner { background:linear-gradient(118deg,#1a2a4a,#243769 75%,#283967); border-color:#304671; }
.desk-intro { position:relative; }
.desk-day,.desk-actions,.recent-section header,.desk-project,.recent-section header a { display:flex; align-items:center; gap:10px; }
.desk-day { flex-wrap:wrap; font-weight:500; font-size:13px; color:var(--text-secondary); gap:7px; }
.desk-intro h2 { font-size:28px; line-height:1.35; margin:6px 0 16px; letter-spacing:.01em; }
.desk-actions { flex-wrap:wrap; }
.desk-actions a { height:37px; padding:0 15px; font-weight:500; gap:7px; }
.stats-grid {
  display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:var(--desk-gap);
  margin:var(--desk-gap) 0;
}
.desk-metric {
  display:flex; gap:15px; align-items:center; padding:11px 18px; min-height:76px;
  color:var(--text-primary); --metric:#365ad4; box-shadow:var(--shadow-sm);
  transition:transform .2s var(--wb-ease),box-shadow .2s,border-color .2s;
}
.desk-metric:nth-child(2) { --metric:#128775; }
.desk-metric:nth-child(3) { --metric:#7855c6; }
.desk-metric:nth-child(4) { --metric:#c27012; }
.metric-icon {
  display:grid; place-items:center; flex-shrink:0; width:46px; height:46px; border-radius:14px;
  color:var(--metric); background:color-mix(in srgb,var(--metric) 10%,var(--surface));
}
[data-theme="dark"] .metric-icon { color:color-mix(in srgb,var(--metric) 44%,white); background:color-mix(in srgb,var(--metric) 20%,var(--surface)); }
.stat-value { display:block; font-size:26px; font-weight:650; line-height:1.25; font-variant-numeric:tabular-nums; margin-top:3px; }
.metric-label,.recent-section p { color:var(--text-secondary); font-size:13px; }
.metric-go { margin-left:auto; color:var(--text-tertiary); transition:transform .2s; }
.desk-metric:hover { border-color:color-mix(in srgb,var(--metric) 38%,var(--border)); transform:translateY(-2px); box-shadow:var(--shadow-md); }
.desk-metric:hover .metric-go { transform:translateX(2px); color:var(--accent); }
.desk-metric:active { transform:none; }
.recent-section { padding:18px 22px 10px; box-shadow:var(--shadow-sm); }
.recent-section header { justify-content:space-between; margin-bottom:10px; }
.recent-section h3 { font-size:17px; margin:0; }
.recent-section header a { font-size:13px; color:var(--accent); gap:5px; }
.desk-project { border-top:1px solid var(--border); padding:13px 4px; gap:14px; color:var(--text-secondary); font-size:13px; }
.desk-project strong { flex:1; font-weight:500; color:var(--text-primary); font-size:14px; overflow-wrap:anywhere; }
.desk-project:hover strong,.desk-project svg:first-child { color:var(--accent); }
.project-state { color:var(--accent); background:var(--accent-light); border-radius:6px; padding:3px 10px; }
.project-state.live { color:var(--success); background:var(--success-light); }
@media(max-width:1140px) {
  .dashboard-page { --desk-gap:12px; }
  .desk-metric { padding:14px; gap:10px; }
  .metric-icon { width:38px; height:38px; }
  .desk-actions a { padding:0 10px; }
}
@media(max-width:780px) {
  .stats-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .desk-actions { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .desk-banner { padding:18px; }
  .desk-intro h2 { font-size:23px; }
  .desk-day { font-size:12px; }
  .desk-metric { min-height:75px; padding:10px; }
  .stat-value { font-size:21px; }
  .metric-go,.desk-project span:not(.project-state) { display:none; }
}
</style>
