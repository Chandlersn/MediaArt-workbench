<template>
  <section ref="panel" class="duplicate-review" aria-label="重复报名对比" :aria-busy="busy">
    <div class="review-toolbar">
      <strong>疑似重复报名</strong>
      <span v-if="review?.groups.length">{{ review.duplicateCardGroups + review.sameNameGroups }} 组 · 点击姓名查看选手详情</span>
      <button class="btn-secondary btn-sm" :disabled="busy" @click="load">刷新对比</button>
      <template v-if="review?.pages > 1">
        <button class="btn-secondary btn-sm" :disabled="review.page <= 1" @click="emit('page', review.page - 1)">上一页</button>
        <span>第 {{ review.page }} / {{ review.pages }} 页</span>
        <button class="btn-secondary btn-sm" :disabled="review.page >= review.pages" @click="emit('page', review.page + 1)">下一页</button>
      </template>
    </div>
    <p v-if="busy" role="status">正在核对报名记录…</p>
    <p v-else-if="failed" role="alert">读取对比名单失败，请检查权限并刷新对比。</p>
    <p v-else-if="!review?.groups.length" role="status">当前项目没有需要核对的重复报名。</p>
    <div v-else class="review-list" tabindex="0" aria-label="疑似重复报名分组">
      <section v-for="group in review.groups" :key="group.index" class="duplicate-group">
        <h4>
          第 {{ group.index }} 组 · {{ group.kind === 'card' ? '证件号重复' : '同机构同名且证件不全' }}
          <span v-if="group.count > group.members.length">
            本页第 {{ group.offset + 1 }}–{{ group.offset + group.members.length }} 条 / 共 {{ group.count }} 条
          </span>
          <span v-else>{{ group.count }} 条</span>
        </h4>
        <ul>
          <li v-for="row in group.members" :key="row.playerId">
            <RouterLink :to="duplicatePlayerTarget(row.playerId, project, review.page)">{{ row.name || '未填姓名' }}</RouterLink>
            <span>{{ row.orgName || '未分配机构' }}</span>
            <span>{{ [row.category, row.level].filter(Boolean).join(' · ') || '未填类别和等级' }}</span>
            <span>{{ row.stage || '未指定赛段' }}</span>
            <span :class="{ missing: !row.hasCard }">{{ row.hasCard ? '已填证件' : '缺证件号' }}</span>
          </li>
        </ul>
      </section>
    </div>
  </section>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { get } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { duplicatePlayerTarget } from '../utils/duplicateReview.js'

const props = defineProps({ project: { type: String, required: true }, page: { type: Number, required: true } })
const emit = defineEmits(['page', 'counts'])
const panel = ref(null)
const review = ref(null)
const busy = ref(false)
const failed = ref(false)
let active = true
onBeforeUnmount(() => { active = false })
onMounted(load)
async function load() {
  if (busy.value) return
  const session = getAuthSession()
  const params = new URLSearchParams({ projectId: props.project, view: 'duplicates', page: String(props.page) })
  review.value = null
  busy.value = true
  failed.value = false
  try {
    const data = await get('/api/data/project-risks?' + params)
    if (!active || getAuthSession() !== session) return
    if (!data.success || data.projectId !== props.project || !Array.isArray(data.groups)) throw new Error()
    review.value = data
    emit('counts', data)
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
  await nextTick()
  panel.value?.scrollIntoView({ block: 'nearest' })
}
</script>

<style scoped>
.duplicate-review { border:1px solid var(--border); border-radius:12px; padding:12px 14px; }
.review-toolbar,h4 { display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px; }
.review-toolbar strong,h4 { color:var(--text-primary); font-size:14px; }
.review-toolbar button:first-of-type { margin-left:auto; }
.review-list { margin-top:10px; max-height:min(52vh, 520px); overflow:auto; }
h4 { font-size:13px; border-radius:7px; margin:0; padding:8px 10px; background:var(--bg-secondary); }
h4 span { font-weight:400; color:var(--text-secondary); }
ul { padding:0; margin:0; list-style:none; }
li { display:grid; grid-template-columns:1fr 1.4fr 1.2fr 1fr 6em; gap:4px 12px; padding:9px 10px; overflow-wrap:anywhere; }
li + li { border-top:1px solid var(--border); }
.duplicate-group + .duplicate-group { margin-top:6px; }
a { color:var(--accent); font-weight:600; }
.missing,[role=alert] { color:var(--warning); }
@media(max-width:760px) {
  li { grid-template-columns:1fr 1fr; }
  a { grid-column:1 / -1; }
}
</style>
