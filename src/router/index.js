import { shallowRef } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import { isAuthenticated } from '../services/auth'

const routes = [
  {
    path: '/',
    name: 'Dashboard',
    component: () => import('../views/DashboardView.vue'),
    meta: { title: '首页', guest: true }
  },
  {
    path: '/guide',
    name: 'Guide',
    component: () => import('../views/GuideView.vue'),
    meta: { title: '使用指南', guest: true }
  },
  {
    // 免登录资料提交页：选手/机构凭链接里的 token 打开。
    // ⚠️ 已暂缓（2026-09-30）：面向多设备协作，与「个人本地使用」定位不符，
    // 管理端入口已移除；路由保留，将来做线上时直接加回入口即可。
    // 刻意不加 requiresAuth（守卫只拦该标记），并用 meta.public 让 App.vue 隐藏后台外壳。
    path: '/submit/:token',
    name: 'PublicSubmit',
    component: () => import('../views/SubmitView.vue'),
    meta: { title: '资料提交', public: true }
  },
  {
    path: '/projects',
    name: 'Projects',
    component: () => import('../views/ProjectsView.vue'),
    meta: { title: '项目管理', requiresAuth: true }
  },
  {
    path: '/reports',
    name: 'ProjectReport',
    component: () => import('../views/ProjectReportView.vue'),
    meta: { title: '项目看板', requiresAuth: true }
  },
  {
    path: '/projects/new',
    name: 'ProjectNew',
    component: () => import('../views/ProjectFormView.vue'),
    meta: { title: '新建项目', requiresAuth: true }
  },
  {
    path: '/projects/:id',
    name: 'ProjectDetail',
    component: () => import('../views/ProjectDetailView.vue'),
    meta: { title: '项目详情', requiresAuth: true }
  },
  {
    path: '/projects/:id/edit',
    name: 'ProjectEdit',
    component: () => import('../views/ProjectFormView.vue'),
    meta: { title: '编辑项目', requiresAuth: true }
  },
  {
    path: '/organizations',
    name: 'Organizations',
    component: () => import('../views/OrganizationsView.vue'),
    meta: { title: '机构管理', requiresAuth: true }
  },
  {
    path: '/organizations/new',
    name: 'OrganizationNew',
    component: () => import('../views/OrganizationFormView.vue'),
    meta: { title: '新建机构', requiresAuth: true }
  },
  {
    path: '/organizations/:id',
    name: 'OrganizationDetail',
    component: () => import('../views/OrganizationDetailView.vue'),
    meta: { title: '机构详情', requiresAuth: true }
  },
  {
    path: '/organizations/:id/edit',
    name: 'OrganizationEdit',
    component: () => import('../views/OrganizationFormView.vue'),
    meta: { title: '编辑机构', requiresAuth: true }
  },
  {
    path: '/events',
    name: 'Events',
    component: () => import('../views/EventsView.vue'),
    meta: { title: '赛事现场', requiresAuth: true }
  },
  {
    path: '/intake',
    name: 'Intake',
    component: () => import('../views/IntakeView.vue'),
    meta: { title: '报名与资料', requiresAuth: true }
  },
  {
    path: '/players',
    name: 'Players',
    component: () => import('../views/PlayersView.vue'),
    meta: { title: '选手管理', requiresAuth: true }
  },
  {
    path: '/players/new',
    name: 'PlayerNew',
    component: () => import('../views/PlayerFormView.vue'),
    meta: { title: '添加选手', requiresAuth: true }
  },
  {
    path: '/players/:id',
    name: 'PlayerDetail',
    component: () => import('../views/PlayerDetailView.vue'),
    meta: { title: '选手详情', requiresAuth: true }
  },
  {
    path: '/players/:id/edit',
    name: 'PlayerEdit',
    component: () => import('../views/PlayerFormView.vue'),
    meta: { title: '编辑选手', requiresAuth: true }
  },
  {
    path: '/finance',
    name: 'Finance',
    component: () => import('../views/FinanceView.vue'),
    meta: { title: '财务管理', requiresAuth: true }
  },
  {
    path: '/delivery',
    name: 'Delivery',
    component: () => import('../views/DeliveryView.vue'),
    meta: { title: '证书交付', requiresAuth: true }
  },
  {
    path: '/certificates',
    name: 'Certificates',
    component: () => import('../views/CertificatesView.vue'),
    meta: { title: '证书管理', requiresAuth: true }
  },
  {
    path: '/finance/costs',
    name: 'FinanceCosts',
    component: () => import('../views/CostView.vue'),
    meta: { title: '成本与结算', requiresAuth: true }
  },
  {
    path: '/finance/new',
    name: 'FinanceNew',
    component: () => import('../views/FinanceFormView.vue'),
    meta: { title: '添加记录', requiresAuth: true }
  },
  {
    path: '/finance/:id/edit',
    name: 'FinanceEdit',
    component: () => import('../views/FinanceFormView.vue'),
    meta: { title: '编辑记录', requiresAuth: true }
  },
  {
    path: '/libraries',
    name: 'Libraries',
    component: () => import('../views/LibrariesView.vue'),
    meta: { title: '业务资料库', requiresAuth: true }
  },
  {
    path: '/libraries/:libraryId',
    name: 'Library',
    component: () => import('../views/LibraryView.vue'),
    meta: { title: '管理资料', requiresAuth: true }
  },
  {
    path: '/libraries/new',
    name: 'LibraryNew',
    component: () => import('../views/LibraryFormView.vue'),
    meta: { title: '新增资料', requiresAuth: true }
  },
  {
    path: '/libraries/records/:id',
    name: 'LibraryRecord',
    component: () => import('../views/LibraryRecordView.vue'),
    meta: { title: '资料详情', requiresAuth: true }
  },
  {
    path: '/libraries/records/:id/edit',
    name: 'LibraryEdit',
    component: () => import('../views/LibraryFormView.vue'),
    meta: { title: '编辑资料', requiresAuth: true }
  },
  // Retain saved links and associations while all new links use the library routes.
  { path: '/knowledge', redirect: '/libraries' },
  { path: '/knowledge/new', redirect: to => ({
    name: 'LibraryNew',
    query: { ...to.query, type: undefined, library: to.query.linkType === 'project' ? 'lib_reviews' : to.query.linkType ? 'lib_contacts' : undefined }
  }) },
  { path: '/knowledge/:id', redirect: { name: 'LibraryRecord' } },
  { path: '/knowledge/:id/edit', redirect: { name: 'LibraryEdit' } },
  {
    path: '/resources',
    name: 'Resources',
    component: () => import('../views/ResourcesView.vue'),
    meta: { title: '素材库', requiresAuth: true }
  },
  {
    path: '/sheets',
    name: 'Sheets',
    component: () => import('../views/SheetsView.vue'),
    meta: { title: '物料清单', requiresAuth: true }
  },
  { path: '/templates', redirect: '/sheets' },
  { path: '/print', redirect: '/sheets' },
  {
    path: '/archive',
    name: 'Archive',
    component: () => import('../views/ArchiveView.vue'),
    meta: { title: '归档管理', requiresAuth: true }
  },
  {
    path: '/material-config',
    name: 'MaterialConfig',
    component: () => import('../views/MaterialConfigView.vue'),
    meta: { title: '资料配置', requiresAuth: true }
  },
  {
    path: '/checklists',
    name: 'Checklists',
    component: () => import('../views/ChecklistsView.vue'),
    meta: { title: '检查清单', requiresAuth: true }
  },
  {
    path: '/settings',
    name: 'Settings',
    component: () => import('../views/SettingsView.vue'),
    meta: { title: '系统设置', requiresAuth: true }
  },
  {
    path: '/users',
    name: 'Users',
    component: () => import('../views/UsersView.vue'),
    meta: { title: '用户管理', requiresAuth: true }
  },
  {
    path: '/audit-logs',
    name: 'AuditLogs',
    component: () => import('../views/AuditLogsView.vue'),
    meta: { title: '操作日志', requiresAuth: true }
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
]

const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior(to, from, saved) {
    if (saved) return saved
    return to.path === from.path ? false : { top: 0, left: 0 }
  },
  routes
})

let globalShowLogin = null

export const setLoginCallback = (callback) => {
  globalShowLogin = callback
}

// Keep the current page usable until a lazy route has loaded. A late failure
// from an abandoned navigation must not replace a newer page's feedback.
export const navigationNotice = shallowRef(null)
let pendingRoute
let loadingTimer

function clearPending() {
  clearTimeout(loadingTimer)
  pendingRoute = null
  navigationNotice.value = null
}

router.beforeEach(to => {
  clearPending()
  if (to.path === '/sheets' && to.query.tab === 'program') {
    return { path: '/events', query: to.query, replace: true }
  }
  if (to.meta.requiresAuth && !isAuthenticated()) {
    globalShowLogin?.()
    return '/'
  }
  pendingRoute = to
  loadingTimer = setTimeout(() => {
    navigationNotice.value = { title: to.meta.title || '页面' }
  }, 180)
})

router.afterEach((to, from, failure) => {
  if (pendingRoute === to) clearPending()
  if (!failure) document.title = to.meta.title || '媒体艺术智能工作台'
})

router.onError((error, to) => {
  console.error('页面加载失败', error)
  if (pendingRoute !== to) return
  clearPending()
  navigationNotice.value = { title: to.meta.title || '页面', target: to.fullPath }
})

export function reloadDestination() {
  const target = navigationNotice.value?.target
  if (!target) return
  // A failed import can stay failed in the current document's module map.
  // Reload only after an explicit click so unsaved work remains accessible.
  const url = new URL(window.location.href)
  url.searchParams.set('retry', String(Date.now()))
  url.hash = target
  window.location.replace(url.href)
}

export default router
