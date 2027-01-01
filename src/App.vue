<template>
  <div class="app-container" :class="{ 'public-route': isPublicRoute, 'wb-compact': compact, 'wb-mobile-open': drawer }">
    <WorkspaceShell v-if="!isPublicRoute" :key="sessionId" v-model:drawer="drawer" v-model:compact="compact"
      :logged-in="loggedIn" :username="currentUsername" :date="currentDateStr"
      :count="notificationCount" :notifications="showNotifications"
      @notifications="toggleNotifications" @login="showLogin = true" @logout="handleLogout" />
    <main class="main-content" :inert="drawer && !isPublicRoute">
      <TaskNavigation v-if="loggedIn && !isPublicRoute && route.query.origin" ref="taskNavigation"
        :key="sessionId + route.fullPath" />
      <router-view v-slot="{ Component }">
        <component v-if="loggedIn || !route.meta.requiresAuth" :is="Component" :key="sessionId + (route.name === 'LibraryNew' ? route.fullPath : route.path)" />
      </router-view>
    </main>

    <aside v-if="navigationNotice?.target" class="wb-route-notice" role="alert">
      <div>
        <strong>未能打开「{{ navigationNotice.title }}」</strong>
        <p>页面文件加载失败。请先保存当前内容，再重新加载工作台。</p>
      </div>
      <button class="btn-primary btn-sm" @click="reloadDestination">重新加载并打开</button>
      <button class="btn-secondary btn-sm" @click="dismissNavigationNotice">留在当前页</button>
    </aside>
    <div v-else-if="navigationNotice" class="wb-route-notice wb-route-pending" role="status">
      正在打开「{{ navigationNotice.title }}」…
    </div>

    <ExternalTools v-if="hasConnector" :key="sessionId" :enabled="loggedIn && !isPublicRoute" />
    <LoginModal v-if="!isPublicRoute" v-model="showLogin" @login-success="handleLoginSuccess" />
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
import { ref, onMounted, onUnmounted, computed, provide, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import ExternalTools from './components/ExternalTools.vue'
import LoginModal from './components/LoginModal.vue'
import Toast from './components/Toast.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import Message from './components/Message.vue'
import NotificationPanel from './components/NotificationPanel.vue'
import { notificationService } from './services/notificationService.js'
import WorkspaceShell from './components/WorkspaceShell.vue'
import TaskNavigation from './components/TaskNavigation.vue'
import { useToast } from './composables/useToast'

import { getCurrentUser, isAuthenticated, logout } from './services/auth'
import { navigationNotice, reloadDestination, setLoginCallback } from './router'

function dismissNavigationNotice() { navigationNotice.value = null }

const hasConnector = typeof window.electronAPI?.onExternalTool === 'function'
const pinia = getActivePinia()
const sessionId = ref(0)
const drawer = ref(false)
const compact = ref(localStorage.getItem('workbench_compact_nav') === '1')
let activeSession = getAuthSession()
const resetSession = () => {
  activeSession = getAuthSession()
  cancelSessionDialogs()
  navigationNotice.value = null
  toasts.value = []
  clearData()
  clearSessionStores(pinia)
  drawer.value = false
  sessionId.value++
  showNotifications.value = false
  notificationCount.value = 0
  lastNotificationFetch = 0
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

let lastNotificationFetch = 0
const loadUnreadCount = async (signal) => {
  const request = ++unreadRequest
  const session = sessionId.value
  try {
    const count = await notificationService.getUnreadCount(signal)
    if (signal.aborted || session !== sessionId.value || request !== unreadRequest || !loggedIn.value) return
    lastNotificationFetch = Date.now()
    if (count === notificationCount.value) return
    notificationCount.value = count
    if (showNotifications.value) notificationPanelRef.value?.refresh()
  } catch (e) {
    if (!signal.aborted) console.error('加载未读通知数失败:', e)
  }
}

const handleLoginSuccess = (user) => {
  resetSession()
  currentUsername.value = user?.username || '未知用户'
  loggedIn.value = true
  success('登录成功')
}

const currentDateStr = ref('')
provide('workspaceDate', currentDateStr)
// Only the active page can supply a verified project to the shell.
const workspaceProject = ref('')
provide('workspaceProject', workspaceProject)
const taskNavigation = ref(null)
provide('finishProjectTask', () => taskNavigation.value?.finish())
watch([sessionId, () => route.path], () => { workspaceProject.value = '' }, { flush: 'sync' })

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

// Visibility and account changes own both timers and the single in-flight read.
let midnightTimer, unreadTimer, pollController
function stopTimers() {
  clearTimeout(midnightTimer)
  clearTimeout(unreadTimer)
  pollController?.abort()
}

function scheduleDate() {
  updateCurrentDate()
  const midnight = new Date()
  midnight.setHours(24, 0, 0, 0)
  midnightTimer = setTimeout(scheduleDate, Math.max(1, midnight.getTime() - Date.now()))
}

function syncBackground() {
  stopTimers()
  if (document.hidden || isPublicRoute.value) return
  scheduleDate()
  if (!loggedIn.value) return
  pollController = new AbortController()
  const { signal } = pollController
  const poll = async () => {
    await loadUnreadCount(signal)
    if (!signal.aborted) unreadTimer = setTimeout(poll, 30000)
  }
  const wait = 10000 - (Date.now() - lastNotificationFetch)
  if (wait > 0) unreadTimer = setTimeout(poll, wait)
  else poll()
}
watch([loggedIn, isPublicRoute, sessionId], syncBackground)

// 其他标签页切换账号时清除旧会话，正常刷新同一用户的令牌无需重新挂载页面。
const handleStorage = event => {
  if (isPublicRoute.value || ![STORAGE_KEYS.USER_INFO, STORAGE_KEYS.SESSION, null].includes(event.key)) return
  if (activeSession === getAuthSession()) return
  resetSession()
  updateUserInfo()
  showLogin.value = false
  if (route.meta.requiresAuth) router.push('/')
}

const handleAuthRequired = () => {
  resetSession()
  updateUserInfo()
  showLogin.value = true
}

onMounted(() => {
  updateUserInfo()
  syncBackground()

  document.addEventListener('visibilitychange', syncBackground)

  // 监听认证过期事件，显示登录弹窗
  window.addEventListener('storage', handleStorage)
  window.addEventListener('auth:required', handleAuthRequired)

  // 点击外部关闭通知面板
  document.addEventListener('click', handleClickOutside)
})

onUnmounted(() => {
  stopTimers()
  document.removeEventListener('click', handleClickOutside)
  document.removeEventListener('visibilitychange', syncBackground)
  window.removeEventListener('storage', handleStorage)
  window.removeEventListener('auth:required', handleAuthRequired)
})
</script>
