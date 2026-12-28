<template>
  <div class="app-container" :class="{ 'public-route': isPublicRoute, 'wb-compact': compact, 'wb-mobile-open': drawer }">
    <WorkspaceShell v-if="!isPublicRoute" :key="sessionId" v-model:drawer="drawer" v-model:compact="compact"
      :logged-in="loggedIn" :username="currentUsername" :date="currentDateStr"
      :count="notificationCount" :notifications="showNotifications"
      @notifications="toggleNotifications" @login="showLogin = true" @logout="handleLogout" />
    <main class="main-content" :inert="drawer && !isPublicRoute">
      <router-view v-slot="{ Component }">
        <transition name="wb-page" mode="out-in">
          <component v-if="loggedIn || !route.meta.requiresAuth" :is="Component" :key="sessionId" />
        </transition>
      </router-view>
    </main>

    <ExternalTools v-if="hasConnector" :key="sessionId" :enabled="loggedIn && !isPublicRoute" />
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
import { ref, onMounted, onUnmounted, computed, provide } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import ExternalTools from './components/ExternalTools.vue'
import LoginModal from './components/LoginModal.vue'
import OnboardingGuide from './components/OnboardingGuide.vue'
import Toast from './components/Toast.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import Message from './components/Message.vue'
import NotificationPanel from './components/NotificationPanel.vue'
import { notificationService } from './services/notificationService.js'
import WorkspaceShell from './components/WorkspaceShell.vue'
import { useToast } from './composables/useToast'

import { getCurrentUser, isAuthenticated, logout } from './services/auth'
import { setLoginCallback } from './router'

const hasConnector = typeof window.electronAPI?.onExternalTool === 'function'
const pinia = getActivePinia()
const sessionId = ref(0)
const drawer = ref(false)
const compact = ref(localStorage.getItem('workbench_compact_nav') === '1')
let activeSession = getAuthSession()
const resetSession = () => {
  activeSession = getAuthSession()
  cancelSessionDialogs()
  toasts.value = []
  clearData()
  clearSessionStores(pinia)
  drawer.value = false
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
provide('workspaceDate', currentDateStr)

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
