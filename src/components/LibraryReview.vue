<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { get } from '../services/http.js'
import { finishedProject } from '../utils/homeGuide.js'
import { fillReview, reviewFacts } from '../utils/libraryWriting.js'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({
  library: Object,
  links: Array,
  values: Object,
  canLink: Boolean,
  auto: Boolean,
  count: Number
})
const emit = defineEmits(['select', 'fill', 'undo', 'inspect'])
const linked = computed(() => props.links.filter(l => l?.type === 'project'))
const project = computed(() => (linked.value.length === 1 ? linked.value[0] : null))
const choices = shallowRef([])
const facts = shallowRef(null)
const busy = ref(false)
defineExpose({ busy })
const failure = ref('')
const notice = ref('')
let version = 0

async function refresh(fill) {
  const request = ++version
  failure.value = notice.value = ''
  busy.value = true
  const id = project.value?.id
  try {
    if (!id) {
      const { data } = await get('/api/data/load?sections=projects')
      if (request !== version) return
      choices.value = data.projects
        .filter(p => finishedProject(p.status))
        .map(p => ({
          id: String(p.id),
          name: p.name,
          date: p.startDate
        }))
      return
    }
    const result = await get('/api/data/project-report?' + new URLSearchParams({ projectId: id }))
    if (request !== version || project.value?.id !== id) return
    const source = result.projects?.find(p => String(p.id) === String(id))
    if (
      !source ||
      String(result.projectId) !== String(id) ||
      !finishedProject(source.status) ||
      !result.report
    ) {
      failure.value = '项目已变更或尚未结项，未带入数据。'
      return
    }
    facts.value = reviewFacts(source, result.report)
    if (fill) {
      const changes = fillReview(props.library, props.values, facts.value)
      if (Object.keys(changes).length) emit('fill', { id, changes })
      else notice.value = '没有可补充的空白项，已保留现有内容。'
    }
  } catch {
    if (request === version) failure.value = '项目数据暂时不可用，可继续手写或重新读取。'
  } finally {
    if (request === version) busy.value = false
  }
}
watch(
  [() => project.value?.id, () => linked.value.length, () => props.canLink],
  () => {
    version++
    busy.value = false
    facts.value = null
    failure.value = notice.value = ''
    if (props.canLink && linked.value.length < 2) refresh(props.auto)
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  version++
})
function select(event) {
  const choice = choices.value.find(c => c.id === event.target.value)
  if (choice) emit('select', choice)
  event.target.value = ''
}
</script>

<template>
  <section class="source" aria-label="项目数据" :aria-busy="busy">
    <div class="heading">
      <WorkspaceIcon name="chart" :size="17" />
      <strong>{{ project && canLink ? project.name || '已关联项目' : '从项目看板带入' }}</strong>
      <span class="small" v-if="busy" role="status">正在读取…</span>
      <button v-else-if="failure" type="button" class="btn-text" @click="refresh(true)">
        重新读取
      </button>
      <button v-else-if="facts" type="button" class="btn-text" @click="refresh(true)">
        补齐空白项
      </button>
    </div>
    <p v-if="!canLink">暂无项目查看权限，可以直接填写下方内容。</p>
    <p v-else-if="failure" role="status">{{ failure }}</p>
    <p v-else-if="linked.length > 1">已关联多个项目，为避免混用数据，请保留一个项目或自行填写。</p>
    <template v-else-if="!project && choices.length">
      <select class="form-input" aria-label="选择结项项目" value="" @change="select">
        <option value="" disabled>选一个已结项的项目，自动整理可用数据</option>
        <option v-for="item in choices" :value="item.id" :key="item.id">
          {{ item.name }} · {{ item.date || item.id }}
        </option>
      </select>
    </template>
    <p v-else-if="!project && !busy">暂无已结项的项目，可以直接填写。</p>
    <template v-if="facts">
      <div class="metrics">
        <span v-for="[name, value, unit] in facts.metrics" :key="name"
          >{{ name }} <b>{{ value }}</b> {{ unit }}</span
        >
      </div>
      <div class="actions">
        <span class="small">看板数据 · {{ facts.time }}</span>
        <button type="button" class="btn-text" @click="emit('inspect')">
          {{ count ? '查看已带入的 ' + count + ' 项' : '查看填写内容' }}
        </button>
        <button v-if="count" type="button" class="btn-text" @click="emit('undo')">撤回带入</button>
      </div>
      <p v-if="notice" role="status">{{ notice }}</p>
    </template>
  </section>
</template>

<style scoped>
.source {
  padding: 14px 18px;
  display: grid;
  gap: 10px;
  background: var(--accent-light);
  border-radius: 12px;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
}
.heading,
.metrics,
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
}
.heading {
  color: var(--accent);
  font-size: 14px;
}
.heading strong,
.actions .small {
  margin-right: auto;
}
.metrics {
  gap: 8px 26px;
}
.metrics span,
.source p {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}
.metrics b {
  font-size: 20px;
  font-weight: 650;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  margin-left: 3px;
}
.small {
  color: var(--text-secondary);
  font-size: 12px;
}
.source .btn-text:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.source .btn-text {
  cursor: pointer;
  background: transparent;
  border: 0;
  font: inherit;
  font-weight: 500;
  color: var(--accent);
  font-size: 13px;
  padding: 0;
  min-height: 24px;
}
select {
  min-width: 0;
}
</style>
