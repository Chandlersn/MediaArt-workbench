<template>
  <div class="app-container" :class="{ 'public-route': isPublicRoute }">
    <header class="app-header" v-if="!isPublicRoute">
      <div class="logo">
        <div class="logo-icon">M</div>
        <h1>媒体艺术智能工作台</h1>
      </div>
      <div class="header-actions">
        <GlobalSearch :key="sessionId" />
        <span class="current-date">{{ currentDateStr }}</span>
        <button class="theme-toggle" @click="toggleTheme" title="切换主题">
          <span class="theme-icon-light">☀️</span>
          <span class="theme-icon-dark">🌙</span>
        </button>
        <div class="notification-bell" @click="toggleNotifications">
          🔔
          <span class="notification-badge" v-if="notificationCount > 0">{{ notificationCount }}</span>
        </div>
        <div class="user-info">
          <span id="currentUsername">{{ currentUsername }}</span>
          <button
            v-if="!loggedIn"
            class="btn-secondary btn-sm"
            @click="showLogin = true"
          >登录</button>
          <button
            v-else
            class="btn-secondary btn-sm"
            @click="handleLogout"
          >退出</button>
        </div>
      </div>
    </header>

    <nav class="sidebar" v-if="!isPublicRoute">
      <div class="nav-section">
        <div class="nav-title">核心功能</div>
        <ul class="nav-menu">
          <li
            class="nav-item"
            :class="{ active: $route.path === '/' }"
            @click="navigateTo('/')"
          >
            <span>概览</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/projects') }"
            @click="navigateTo('/projects')"
          >
            <span>项目</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/organizations') }"
            @click="navigateTo('/organizations')"
          >
            <span>机构</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/players') }"
            @click="navigateTo('/players')"
          >
            <span>选手</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path === '/intake' }"
            @click="navigateTo('/intake')"
          >
            <span>报名与资料</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path === '/events' }"
            @click="navigateTo('/events')"
          >
            <span>赛事现场</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/finance') }"
            @click="navigateTo('/finance')"
          >
            <span>运营</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/certificates') }"
            @click="navigateTo('/certificates')"
          >
            <span>证书管理</span>
          </li>
        </ul>
      </div>
      <div class="nav-section">
        <div class="nav-title">资源中心</div>
        <ul class="nav-menu">
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/knowledge') }"
            @click="navigateTo('/knowledge')"
          >
            <span>知识库</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/resources') }"
            @click="navigateTo('/resources')"
          >
            <span>资源中心</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/templates') }"
            @click="navigateTo('/templates')"
          >
            <span>模板管理</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/print') }"
            @click="navigateTo('/print')"
          >
            <span>打印中心</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/archive') }"
            @click="navigateTo('/archive')"
          >
            <span>归档管理</span>
          </li>
        </ul>
      </div>
      <div class="nav-section">
        <div class="nav-title">工具</div>
        <ul class="nav-menu">
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/checklists') }"
            @click="navigateTo('/checklists')"
          >
            <span>检查清单</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/material-config') }"
            @click="navigateTo('/material-config')"
          >
            <span>资料配置</span>
          </li>
        </ul>
      </div>
      <div class="nav-section">
        <div class="nav-title">系统</div>
        <ul class="nav-menu">
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/users') }"
            @click="navigateTo('/users')"
          >
            <span>用户管理</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/audit-logs') }"
            @click="navigateTo('/audit-logs')"
          >
            <span>操作日志</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/settings') }"
            @click="navigateTo('/settings')"
          >
            <span>设置</span>
          </li>
          <li
            class="nav-item"
            :class="{ active: $route.path.startsWith('/guide') }"
            @click="navigateTo('/guide')"
          >
            <span>使用说明</span>
          </li>
        </ul>
      </div>
    </nav>

    <main class="main-content">
      <router-view v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component v-if="loggedIn || !route.meta.requiresAuth" :is="Component" :key="sessionId" />
        </transition>
      </router-view>
    </main>

    <LoginModal v-if="!isPublicRoute" v-model="showLogin" @login-success="handleLoginSuccess" />
    <!-- 安装后首次使用的一次性引导（仅全新部署且未看过时出现，不属于任何页面内容） -->
    <OnboardingGuide v-if="!isPublicRoute" :active="loggedIn" />
    <Toast />
    <ConfirmDialog />
    <Message />
    <NotificationPanel
      :key="sessionId"
      v-if="!isPublicRoute && loggedIn"
      :visible="showNotifications"
      @close="showNotifications = false"
      @navigate="handleNotificationNavigate"
      @update:unreadCount="updateUnreadCount"
      ref="notificationPanelRef"
    />
  </div>
</template>

<script setup>
import { getActivePinia } from 'pinia'
import { cancelSessionDialogs } from './composables/useConfirmDialog.js'
import { STORAGE_KEYS, getAuthSession } from './utils/auth-constants.js'
import { clearSessionStores } from './stores/session.js'
import { clearData } from './services/dataService.js'
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import LoginModal from './components/LoginModal.vue'
import OnboardingGuide from './components/OnboardingGuide.vue'
import Toast from './components/Toast.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import Message from './components/Message.vue'
import NotificationPanel from './components/NotificationPanel.vue'
import { notificationService } from './services/notificationService.js'
import GlobalSearch from './components/GlobalSearch.vue'
import { useToast } from './composables/useToast'

import { getCurrentUser, isAuthenticated, logout } from './services/auth'
import { setLoginCallback } from './router'

const pinia = getActivePinia()
const sessionId = ref(0)
let activeSession = getAuthSession()
const resetSession = () => {
  activeSession = getAuthSession()
  cancelSessionDialogs()
  toasts.value = []
  clearData()
  clearSessionStores(pinia)
  sessionId.value++
  showNotifications.value = false
  notificationCount.value = 0
}

const router = useRouter()
const route = useRoute()
const { success, info, toasts } = useToast()

// 公开路由（免登录资料提交页）不渲染后台外壳：无侧边栏、无顶栏、无登录框。
// 由路由 meta.public 标记，见 src/router/index.js 的 /submit/:token。
const isPublicRoute = computed(() => !!route.meta.public)

const showLogin = ref(false)
const currentUsername = ref('未登录')
// 是否已登录：登录后按钮变「退出」
const loggedIn = ref(isAuthenticated())
const notificationCount = ref(0)
const showNotifications = ref(false)
const notificationPanelRef = ref(null)

setLoginCallback(() => {
  showLogin.value = true
})

const navigateTo = (path) => {
  router.push(path)
}

const toggleTheme = () => {
  const current = document.documentElement.getAttribute('data-theme')
  const newTheme = current === 'dark' ? 'light' : 'dark'
  document.documentElement.setAttribute('data-theme', newTheme)
  localStorage.setItem('theme', newTheme)
}

const toggleNotifications = () => {
  if (!loggedIn.value) { showLogin.value = true; return }
  // 打开面板时列表接口会一并返回未读数。
  showNotifications.value = !showNotifications.value
}

const closeNotifications = () => {
  showNotifications.value = false
}

// 点击页面其他地方关闭通知面板
const handleClickOutside = (event) => {
  const notificationBell = event.target.closest('.notification-bell')
  const panel = event.target.closest('.notification-panel')

  if (!notificationBell && !panel && showNotifications.value) {
    closeNotifications()
  }
}

let unreadRequest = 0
const updateUnreadCount = (count) => {
  // 面板操作已刷新计数时，丢弃先前轮询中尚未返回的结果。
  unreadRequest++
  notificationCount.value = count
}

const handleNotificationNavigate = (path) => {
  if (path && router) {
    router.push(path)
  }
}

let _lastNotificationFetch = 0
const NOTIFICATION_DEBOUNCE_MS = 10000

const loadUnreadCount = async (force = false) => {
  if (!loggedIn.value || isPublicRoute.value || document.hidden) return
  const now = Date.now()
  if (!force && now - _lastNotificationFetch < NOTIFICATION_DEBOUNCE_MS) return

  const request = ++unreadRequest
  try {
    const session = sessionId.value
    const count = await notificationService.getUnreadCount()
    if (session !== sessionId.value) return
    if (request !== unreadRequest || !loggedIn.value) return
    _lastNotificationFetch = now
    if (count === notificationCount.value) return
    notificationCount.value = count
    if (showNotifications.value) notificationPanelRef.value?.refresh()
  } catch (e) {
    console.error('加载未读通知数失败:', e)
  }
}

const handleLoginSuccess = (user) => {
  resetSession()
  currentUsername.value = user?.username || '未知用户'
  loggedIn.value = true
  loadUnreadCount(true)
  success('登录成功')
}

const currentDateStr = ref('')

const updateCurrentDate = () => {
  const now = new Date()
  currentDateStr.value = now.toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long'
  })
}

/**
 * 同步顶部用户区状态（挂载时、登录后、退出后调用）
 */
const updateUserInfo = () => {
  loggedIn.value = isAuthenticated()
  if (loggedIn.value) {
    const user = getCurrentUser()
    currentUsername.value = user?.username || '已登录'
  } else {
    currentUsername.value = '未登录'
  }
}

/**
 * 退出登录：清除本地凭证并把顶部按钮切回「登录」
 */
const handleLogout = () => {
  void logout()
  resetSession()
  updateUserInfo()
  info('已退出登录')
  // 当前页面若需要登录态，退回首页，避免停留在无法刷新的页面
  if (router.currentRoute.value.meta?.requiresAuth) {
    router.push('/')
  }
}

// 定时器与可见性处理放在模块作用域。
let dateInterval = null
let notificationInterval = null

function stopTimers() {
  if (dateInterval) clearInterval(dateInterval)
  if (notificationInterval) clearInterval(notificationInterval)
  dateInterval = null
  notificationInterval = null
}

function startTimers() {
  stopTimers()
  dateInterval = setInterval(updateCurrentDate, 60000)
  notificationInterval = setInterval(loadUnreadCount, 30000)
}

function handleVisibilityChange() {
  if (document.hidden) {
    stopTimers()
  } else {
    updateCurrentDate()
    loadUnreadCount()
    startTimers()
  }
}

// 其他标签页切换账号时清除旧会话，正常刷新同一用户的令牌无需重新挂载页面。
const handleStorage = event => {
  if (isPublicRoute.value || ![STORAGE_KEYS.USER_INFO, STORAGE_KEYS.SESSION, null].includes(event.key)) return
  if (activeSession === getAuthSession()) return
  resetSession()
  updateUserInfo()
  showLogin.value = false
  if (route.meta.requiresAuth) router.push('/')
  loadUnreadCount(true)
}

const handleAuthRequired = () => {
  resetSession()
  updateUserInfo()
  showLogin.value = true
}

onMounted(() => {
  updateCurrentDate()
  updateUserInfo()
  loadUnreadCount()

  startTimers()

  document.addEventListener('visibilitychange', handleVisibilityChange)

  // 监听认证过期事件，显示登录弹窗
  window.addEventListener('storage', handleStorage)
  window.addEventListener('auth:required', handleAuthRequired)

  // 点击外部关闭通知面板
  document.addEventListener('click', handleClickOutside)
})

onUnmounted(() => {
  stopTimers()
  document.removeEventListener('click', handleClickOutside)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('storage', handleStorage)
  window.removeEventListener('auth:required', handleAuthRequired)
})
</script>

<style>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
