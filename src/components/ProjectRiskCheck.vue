<template>
  <div class="risk-check">
    <button class="action" :disabled="busy" :aria-expanded="!!result" @click="toggle">
      {{ busy ? '正在核对…' : result ? '收起预检' : '报名与成绩预检' }}
    </button>
    <span v-if="failed" role="alert">预检失败，请核对权限和项目后重试。</span>
    <div v-if="result" class="summary" role="status">
      <strong>{{ result.registered }} 人报名 · {{ result.scheduled }} 人次已编排</strong>
      <div>
        证件号重复 {{ result.duplicateCardGroups }} 组 · 同机构同名且证件不全 {{ result.sameNameGroups }} 组
        <button v-if="page || result.duplicateCardGroups || result.sameNameGroups" class="action compare"
          :aria-expanded="!!page" @click="setPage(page ? 0 : 1)">
          {{ page ? '收起对比' : '对比重复报名' }}
        </button>
      </div>
      <div>已到场待记分 {{ result.unscored }} 人次 · 晋级记录待核对 {{ result.promotionConflicts }} 人次</div>
      <div v-for="stage in flagged" :key="stage.name">
        {{ stage.name }}
        <RouterLink v-if="stage.unscored" :to="taskLink(stageTarget(project, stage.name, 'scores', 'unscored'), 'desk')">
          补录 {{ stage.unscored }} 人次成绩
        </RouterLink>
        <RouterLink v-if="stage.promotionConflicts" :to="stageTarget(project, stage.name, 'results')">
          核实 {{ stage.promotionConflicts }} 人次晋级
        </RouterLink>
      </div>
      <small>疑似重复的组可能重叠，请核对后再处理。预检不会修改名单或成绩。</small>
    </div>
    <DuplicateRegistrations v-if="result && page" :key="page" :project="project" :page="page"
      @page="setPage" @counts="updateCounts" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { get } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { stageTarget } from '../utils/projectReport.js'
import { taskLink } from '../utils/taskNavigation.js'
import { duplicatePage } from '../utils/duplicateReview.js'
import DuplicateRegistrations from './DuplicateRegistrations.vue'

const props = defineProps({ project: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
const page = computed(() => duplicatePage(route.query, props.project))
const busy = ref(false)
const failed = ref(false)
const result = ref(null)
const flagged = computed(() => result.value?.stages.filter(s => s.unscored || s.promotionConflicts) || [])
let active = true
onBeforeUnmount(() => { active = false })
watch(page, n => { if (n && !result.value) toggle() }, { immediate: true })

function setPage(n) {
  const query = { ...route.query, project: props.project, duplicatePage: n ? String(n) : undefined }
  router.replace({ path: '/', query })
}

function updateCounts({ registered, duplicateCardGroups, sameNameGroups }) {
  if (result.value) Object.assign(result.value, { registered, duplicateCardGroups, sameNameGroups })
}

async function toggle() {
  if (busy.value) return
  if (result.value) {
    if (page.value) setPage(0)
    result.value = null
    return
  }
  const projectId = props.project
  const session = getAuthSession()
  busy.value = true
  failed.value = false
  try {
    const data = await get('/api/data/project-risks?' + new URLSearchParams({ projectId }))
    if (!active || props.project !== projectId || getAuthSession() !== session) return
    if (!data.success || data.projectId !== projectId || !Array.isArray(data.stages)) throw new Error()
    result.value = data
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.risk-check { margin-top:8px; font-size:13px; color:var(--text-secondary); }
.action,a { background:none; border:0; padding:0; cursor:pointer; font:inherit; color:var(--accent); }
a,.compare,[role=alert] { margin-left:8px; }
.summary { margin:8px 0; line-height:1.9; padding:12px 16px; border-radius:10px; background:var(--bg-secondary); }
.summary strong { color:var(--text-primary); }
.summary small { font-size:12px; }
</style>
