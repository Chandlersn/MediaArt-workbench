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
    <div class="wb-nav-scroll">
      <section v-for="group in navigation" :key="group.label" class="wb-nav-group" :aria-label="group.label">
        <h2>{{ group.label }}</h2>
        <RouterLink v-for="item in group.items" :key="item.route" :to="item.route" class="wb-nav-link"
          :title="item.title" :aria-label="item.title" :aria-current="item === location ? 'page' : undefined"
          :class="{ active: item === location }" @click="closeDrawer">
          <WorkspaceIcon :name="item.icon" /><span>{{ item.title }}</span>
        </RouterLink>
      </section>
    </div>
  </nav>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import WorkspaceIcon from './WorkspaceIcon.vue'
import GlobalSearch from './GlobalSearch.vue'
import { navigation, destinations } from '../utils/navigation.js'
import { STORAGE_KEYS } from '../utils/auth-constants.js'

const props = defineProps({
  username: String, loggedIn: Boolean, count: Number, notifications: Boolean, date: String,
  drawer: Boolean, compact: Boolean
})
const emit = defineEmits(['login', 'logout', 'notifications', 'update:drawer', 'update:compact'])
const route = useRoute()
const location = computed(() => destinations.find(item =>
  route.path === item.route || route.path.startsWith(item.route + '/')))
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
function syncTheme(event) {
  if (event.key === STORAGE_KEYS.THEME) setTheme(event.newValue)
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
  if (link && !narrow.value) link.scrollIntoView({ block: 'nearest' })
}
watch(() => route.path, revealCurrent, { flush: 'post' })
onMounted(() => {
  breakpoint.addEventListener('change', resize)
  window.addEventListener('storage', syncTheme)
  revealCurrent()
})
onUnmounted(() => {
  breakpoint.removeEventListener('change', resize)
  window.removeEventListener('storage', syncTheme)
})
</script>
