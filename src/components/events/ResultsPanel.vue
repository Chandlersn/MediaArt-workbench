<template>
  <div>
    <div class="ev-line">
      <h3>排名与晋级</h3>
      <select v-model="group" aria-label="排名分组">
        <option value="">全部组别</option>
        <option v-for="[key, name] in groups" :key="key" :value="key">{{ name }}</option>
      </select>
      <span class="ev-sub">并列同名次，下一名跳号。按名次勾选时包含同分选手。</span>
    </div>
    <p v-if="incomplete" class="ev-warn">还有 {{ incomplete }} 人待签到或待记分，当前名次可能变化。请核对后再晋级。</p>
    <div class="ev-line ev-toolbar" v-if="editable">
      <label>各组前 <input type="number" v-model.number="limit" min="1" step="1" class="ev-limit" :disabled="busy"> 名</label>
      <button class="btn-secondary btn-sm" :disabled="busy || !Number.isInteger(limit) || limit < 1" @click="pick">按名次勾选</button>
      <button class="ev-link" :disabled="busy || !selected.length" @click="selected = []">清空勾选</button>
      <label class="ev-right">晋级至
        <input type="text" v-model.trim="target" maxlength="50" list="event-stage-options" class="ev-target" placeholder="目标赛段" :disabled="busy">
      </label>
      <datalist id="event-stage-options"><option v-for="s in stages" :key="s" :value="s" /></datalist>
      <button class="btn-primary" :disabled="busy || !selected.length || !target || target === run.stage" @click="advance">晋级所选 {{ selected.length }} 人</button>
    </div>
    <div class="ev-table">
      <table>
        <thead><tr><th v-if="editable">选择</th><th>艺术类别</th><th>专业等级</th><th>名次</th><th>姓名</th><th>选送机构</th><th>出场号</th><th>成绩</th><th>状态</th></tr></thead>
        <tbody>
          <tr v-for="r in visible" :key="r.id">
            <td v-if="editable"><input type="checkbox" v-model="selected" :value="r.id" :disabled="busy || !eligible(r)" :aria-label="'选择 ' + r.number + ' 号晋级'"></td>
            <td>{{ r.category || '—' }}</td><td>{{ r.level || '—' }}</td><td><b class="ev-rank" :class="{ leader: r.rank === 1 }">{{ r.rank ?? '—' }}</b></td>
            <td>{{ r.name }}</td><td>{{ r.orgName || '—' }}</td>
            <td>{{ r.number }}</td><td class="ev-no">{{ scoreText(r.score) || '—' }}</td>
            <td>
              <span v-if="r.advancedTo" class="ev-tag present">晋级 · {{ r.advancedTo }}</span>
              <button v-else-if="r.changed" :disabled="busy" type="button" class="ev-link ev-review" :aria-label="'核对 ' + r.number + ' 号报名'" @click="emit('review', r.id)">核对报名</button>
              <span v-else>{{ eligible(r) ? '已记分' : r.attendance === 'present' ? '待记分' : attendanceNames[r.attendance] }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <PageStrip v-model:page="page" :count="filtered.length" :size="size" />
    <details v-if="batches.size" class="ev-batches">
      <summary>已晋级批次（{{ batches.size }}）</summary>
      <div v-for="[key, batch] in batches" :key="key" class="ev-line">
        <b>{{ batch[0].advancedTo }} · {{ batch.length }} 人</b>
        <span>{{ names(batch) }}</span>
        <button v-if="editable" class="ev-link ev-right" :disabled="busy" @click="undo(key, batch)">撤销本批晋级</button>
      </div>
    </details>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import PageStrip from '../intake/PageStrip.vue'
import { attendanceNames, eligible, leaders, rankings, scoreText } from '../../utils/eventDay.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'
import { nextStage, stageError, stageKey } from '../../utils/stages.js'

const emit = defineEmits(['review'])
const props = defineProps({ run: Object, rows: Array, submit: Function, busy: Boolean, editable: Boolean, stageNames: Array })
const { confirm } = useConfirmDialog()
const toast = useToast()
const group = ref('')
const selected = ref([])
const limit = ref(3)
const target = ref(nextStage(props.stageNames, props.run.stage))
const page = ref(1)
const size = 30
const stages = computed(() => props.stageNames.filter(name => name !== props.run.stage))
const ranked = computed(() => rankings(props.rows))
const groups = computed(() => new Map(ranked.value.map(row => [row.groupKey, row.group])))
const filtered = computed(() => ranked.value.filter(r => !group.value || r.groupKey === group.value))
const incomplete = computed(() => filtered.value.filter(r => r.attendance !== 'absent' && r.score == null).length)
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const batches = computed(() => {
  const result = new Map()
  for (const row of ranked.value) {
    if (!row.advanceBatch) continue
    if (!result.has(row.advanceBatch)) result.set(row.advanceBatch, [])
    result.get(row.advanceBatch).push(row)
  }
  return result
})
watch(group, () => { selected.value = []; page.value = 1 })
function pick() { selected.value = leaders(filtered.value, limit.value) }
function names(rows) {
  return rows.slice(0, 12).map(r => r.number + ' ' + r.name).join('、') + (rows.length > 12 ? ' 等' : '')
}
async function advance() {
  if (stageError(target.value)) return toast.warning(stageError(target.value))
  if (stageKey(target.value) === stageKey(props.run.stage)) return toast.warning('请选择其他阶段')
  const ids = new Set(selected.value)
  const list = filtered.value.filter(r => ids.has(r.id) && eligible(r))
  if (list.length !== ids.size || !list.length) return
  const message = props.run.stage + ' → ' + target.value + '，共 ' + list.length + ' 人。' + names(list) +
    '。将更新选手赛段和晋级历史。' + (incomplete.value ? '当前范围仍有选手待签到或待记分。' : '')
  if (!await confirm({ title: '核对晋级名单', message, confirmText: '确认晋级' })) return
  if (await props.submit('advance', { ids: [...ids], nextStage: target.value })) {
    toast.success('已晋级 ' + list.length + ' 人')
  }
}
async function undo(batch, rows) {
  const message = names(rows) + '，共 ' + rows.length + ' 人将恢复到' + props.run.stage +
    '，保留原场成绩。若已排入下一场或晋级历史已变化，整批操作会取消。'
  if (!await confirm({ title: '撤销本批晋级', message, confirmText: '确认撤销' })) return
  if (await props.submit('undo', { batch })) toast.success('本批晋级已撤销')
}
</script>
