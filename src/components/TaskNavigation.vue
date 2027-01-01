<template>
  <nav v-if="context" class="task-nav" aria-label="待办导航" :aria-busy="busy">
    <RouterLink :to="context.back" replace>
      <WorkspaceIcon name="back" :size="16" />{{ context.desk ? '返回项目待办' : '返回项目看板' }}
    </RouterLink>
    <span v-if="context.category">{{ context.category }}</span>
    <button type="button" :disabled="busy" @click="advance(false)">
      {{ busy ? '正在核对进度…' : '处理下一项' }}<WorkspaceIcon name="next" :size="15" />
    </button>
  </nav>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useToast } from '../composables/useToast.js'
import { get } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { taskContext, taskProgress } from '../utils/taskNavigation.js'
import WorkspaceIcon from './WorkspaceIcon.vue'

// App gives each route and login its own instance.
const router = useRouter()
const route = router.currentRoute.value
const context = taskContext(route)
const session = getAuthSession()
const toast = useToast()
const busy = ref(false)
const controller = new AbortController()
const current = () => !controller.signal.aborted && getAuthSession() === session && router.currentRoute.value === route
onBeforeUnmount(() => controller.abort())

async function advance(completed) {
  if (!context || busy.value || !current()) return
  busy.value = true
  try {
    const params = new URLSearchParams({ projectId: context.project })
    const data = await get('/api/data/project-tasks?' + params, { signal: controller.signal })
    if (!current()) return
    const progress = taskProgress(route, data)
    if (progress.current && (completed || !progress.next)) {
      const { name, value, unit } = progress.current
      toast.info(name + '还剩 ' + value + ' ' + unit + (completed ? '，请刷新核对。' : '，当前范围没有其他待办。'))
      return
    }
    const back = completed || !progress.next
    if (!await router.replace(back ? context.back : progress.next) && back && session === getAuthSession()) {
      toast.success('本项已完成，已返回' + (context.desk ? '项目待办' : '项目看板'))
    }
  } catch {
    if (current()) toast.warning('暂时无法核对项目进度，请返回原项目查看最新待办。')
  } finally {
    busy.value = false
  }
}

defineExpose({ finish: () => advance(true) })
</script>

<style scoped>
.task-nav {
  max-width:1460px; margin:0 auto; padding:10px clamp(6px, 2vw, 24px) 0; font-size:13px;
  display:flex; flex-wrap:wrap; align-items:center; gap:10px; color:var(--text-secondary);
}
.task-nav a,.task-nav button {
  display:inline-flex; align-items:center; gap:5px; text-decoration:none; color:var(--accent);
  background:none; border:none; padding:5px 0; font:inherit; font-weight:600; cursor:pointer;
}
.task-nav a:hover,.task-nav button:hover { text-decoration:underline; }
.task-nav button { margin-left:auto; }
.task-nav button:disabled { cursor:wait; opacity:.7; }
</style>
