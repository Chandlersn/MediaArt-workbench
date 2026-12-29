<template>
  <header class="app-header" :inert="drawer">
    <button ref="menuButton" class="wb-control" :title="toggleLabel" :aria-label="toggleLabel"
      aria-controls="wb-navigation" :aria-expanded="narrow ? drawer : !compact" @click="toggle">
      <WorkspaceIcon name="panel" :size="20" />
    </button>
    <div class="wb-location">
      <span>{{ location?.section || '工作台' }}</span><WorkspaceIcon name="next" :size="14" />
      <strong>{{ route.meta.title || location?.title }}</strong>
    </div>
    <GlobalSearch v-if="loggedIn" />
    <span v-else class="wb-fill"></span>
    <span v-if="route.path !== '/'" class="current-date">{{ date }}</span>
    <button class="wb-control wb-theme" :title="dark ? '切换浅色模式' : '切换深色模式'" :aria-pressed="dark" @click="toggleTheme">
      <WorkspaceIcon :key="dark" :name="dark ? 'sun' : 'moon'" :size="19" />
    </button>
    <button class="wb-control notification-bell" aria-label="通知中心" :aria-expanded="notifications" @click="emit('notifications')">
      <WorkspaceIcon name="bell" :size="19" />
      <span class="notification-badge" v-if="count > 0">{{ count > 99 ? '99+' : count }}</span>
    </button>
    <div class="user-info">
      <span class="wb-avatar" v-if="loggedIn" aria-hidden="true">{{ username.slice(0, 1).toUpperCase() }}</span>
      <span id="currentUsername" :title="username">{{ username }}</span>
      <button v-if="!loggedIn" class="btn-primary btn-sm" @click="emit('login')">登录</button>
      <button v-else class="wb-control" aria-label="退出" title="退出登录" @click="emit('logout')">
        <WorkspaceIcon name="exit" />
      </button>
    </div>
  </header>

  <Transition name="wb-shade">
    <div class="wb-overlay" v-if="drawer" @click="closeDrawer"></div>
  </Transition>
  <nav id="wb-navigation" class="sidebar" :class="{ 'wb-open': drawer }" ref="rail" :inert="narrow && !drawer"
    aria-label="主导航" @keydown.esc.stop="closeDrawer" @keydown.tab="keepFocus">
    <div class="wb-brand">
      <img src="/images/mediaart.png" width="36" height="36" alt="">
      <h1>媒体艺术智能工作台</h1>
      <button v-if="narrow" class="wb-control" aria-label="关闭导航" @click="closeDrawer"><WorkspaceIcon name="close" /></button>
    </div>
    <div class="wb-nav-mode" role="group" aria-label="导航范围">
      <button :aria-pressed="mode === 'common'" title="常用导航，按办赛流程排列" @click="setMode('common')">常用</button>
      <button :aria-pressed="mode === 'all'" title="全部导航，包含运营、归档管理和系统设置" @click="setMode('all')">全部</button>
    </div>
    <div class="wb-nav-scroll">
      <section v-for="group in groups" :key="group.label" class="wb-nav-group" :aria-label="group.label">
        <h2>{{ group.label }}</h2>
        <RouterLink v-for="(item, index) in group.items" :key="item.route" :to="destination(item.route)" class="wb-nav-link"
          :title="item.title" :aria-label="item.title" :aria-current="item === location ? 'page' : undefined"
          :class="{ active: item === location }" @click="closeDrawer">
          <WorkspaceIcon :name="item.icon" /><span>{{ item.title }}</span>
          <span v-if="group.steps" class="wb-step" aria-hidden="true">{{ index + 1 }}</span>
        </RouterLink>
      </section>
    </div>
  </nav>
</template>

<script setup>
import { computed, inject, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import WorkspaceIcon from './WorkspaceIcon.vue'
import GlobalSearch from './GlobalSearch.vue'
import { destinations, initialNavigationMode, NAV_MODE_KEY, sidebarNavigation } from '../utils/navigation.js'
import { STORAGE_KEYS } from '../utils/auth-constants.js'

const props = defineProps({
  username: String, loggedIn: Boolean, count: Number, notifications: Boolean, date: String,
  drawer: Boolean, compact: Boolean
})
const emit = defineEmits(['login', 'logout', 'notifications', 'update:drawer', 'update:compact'])
const route = useRoute()
const project = inject('workspaceProject')
function destination(path) {
  if (path === '/sheets' && route.path === path) return route.fullPath
  if (project.value && (path === '/reports' || path === '/' || path === '/sheets')) {
    return { path, query: { project: project.value } }
  }
  return path
}
const location = computed(() => destinations.find(item =>
  route.path === item.route || route.path.startsWith(item.route + '/')))
const mode = ref(initialNavigationMode(localStorage))
const groups = computed(() => sidebarNavigation(mode.value, location.value))
const rail = ref(null)
const menuButton = ref(null)
const breakpoint = window.matchMedia('(max-width: 900px)')
const narrow = ref(breakpoint.matches)
const dark = ref(document.documentElement.dataset.theme === 'dark')
const toggleLabel = computed(() => narrow.value ? '打开导航' : props.compact ? '展开侧栏' : '收起侧栏')

function setTheme(value) {
  dark.value = value === 'dark'
  document.documentElement.dataset.theme = dark.value ? 'dark' : 'light'
}
function toggleTheme() {
  setTheme(dark.value ? 'light' : 'dark')
  localStorage.setItem(STORAGE_KEYS.THEME, document.documentElement.dataset.theme)
}
function setMode(value) {
  mode.value = value
  try {
    localStorage.setItem(NAV_MODE_KEY, value)
  } catch {
    // The in-memory setting still works if persistence is disabled.
  }
}
function syncPreferences(event) {
  if (event.key === STORAGE_KEYS.THEME) setTheme(event.newValue)
  if (event.key === NAV_MODE_KEY) mode.value = initialNavigationMode(localStorage)
}
function toggle() {
  if (!narrow.value) {
    localStorage.setItem('workbench_compact_nav', props.compact ? '0' : '1')
    emit('update:compact', !props.compact)
    return
  }
  emit('update:drawer', true)
  nextTick(() => (rail.value?.querySelector('.active') || rail.value?.querySelector('button'))?.focus())
}
function closeDrawer() {
  if (!props.drawer) return
  emit('update:drawer', false)
  nextTick(() => menuButton.value?.focus())
}
function keepFocus(event) {
  if (!props.drawer) return
  const links = rail.value.querySelectorAll('button, a')
  const first = links[0]
  const last = links[links.length - 1]
  if (event.shiftKey ? event.target === first : event.target === last) {
    event.preventDefault()
    const target = event.shiftKey ? last : first
    target.focus()
  }
}
function resize() {
  narrow.value = breakpoint.matches
  closeDrawer()
}
function revealCurrent() {
  const link = rail.value?.querySelector('.active')
  if (link && (!narrow.value || props.drawer)) link.scrollIntoView({ block: 'nearest' })
}
watch([() => route.path, mode], revealCurrent, { flush: 'post' })
onMounted(() => {
  // Navigation density is independent of the overview preference.
  if (!localStorage.getItem(NAV_MODE_KEY)) setMode(mode.value)
  breakpoint.addEventListener('change', resize)
  window.addEventListener('storage', syncPreferences)
  revealCurrent()
})
onUnmounted(() => {
  breakpoint.removeEventListener('change', resize)
  window.removeEventListener('storage', syncPreferences)
})
</script>
