<template>
  <div>
    <div class="ev-line">
      <h3>现场签到</h3>
      <input ref="search" class="ev-search" type="search" v-model.trim="keyword" aria-label="查找签到选手"
        placeholder="输入出场号、姓名或机构" @keydown.enter.prevent="enter">
      <select v-model="filter" aria-label="筛选签到状态">
        <option value="">全部状态</option>
        <option v-for="(title, key) in attendanceNames" :key="key" :value="key">{{ title }}</option>
      </select>
      <button v-if="editable" class="btn-secondary ev-right" :disabled="busy || !pending.length" @click="absent">
        剩余标缺席（{{ pending.length }}）
      </button>
    </div>
    <p v-if="editable" class="ev-sub">输入出场号后按回车即可签到。只有唯一匹配时才会执行。批量标缺席仅处理当前筛选范围内的待签到选手。</p>
    <div v-if="feedback" role="status" class="ev-hint">{{ feedback }}</div>
    <div class="ev-table">
      <table>
        <thead><tr><th>出场号</th><th>预计时间</th><th>姓名</th><th>选送机构</th><th>艺术类别</th><th>专业等级</th><th>状态</th><th v-if="editable">操作</th></tr></thead>
        <tbody>
          <tr v-for="r in visible" :key="r.id">
            <td class="ev-no">{{ r.number }}</td><td>{{ r.time }}</td>
            <td><template v-if="r.changed">{{ r.name }}</template><RouterLink v-else :to="'/players/' + encodeURIComponent(r.playerId)">{{ r.name }}</RouterLink></td><td>{{ r.orgName || '—' }}</td>
            <td>{{ r.category || '—' }}</td><td>{{ r.level || '—' }}</td>
            <td>
              <span class="ev-tag" :class="r.attendance">{{ attendanceNames[r.attendance] }}</span>
              <small v-if="r.checkedAt">{{ r.checkedAt.slice(11, 19) }}</small>
            </td>
            <td v-if="editable">
              <span v-if="r.advancedTo">已晋级 · {{ r.advancedTo }}</span>
              <button v-else-if="r.changed" :disabled="busy" type="button" class="ev-link ev-review" :aria-label="'核对 ' + r.number + ' 号报名'" @click="emit('review', r.id)">核对报名</button>
              <span v-else-if="r.score != null" class="ev-sub">已记分</span>
              <template v-else>
                <button v-if="r.attendance !== 'present'" :disabled="busy" class="btn-primary btn-sm" @click="mark(r, 'present')">签到</button>
                <button v-if="r.attendance === 'pending'" :disabled="busy" class="ev-link" @click="mark(r, 'absent')">缺席</button>
                <button v-else :disabled="busy" class="ev-link" @click="mark(r, 'pending')">{{ r.attendance === 'absent' ? '撤销缺席' : '撤销签到' }}</button>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!filtered.length" class="ev-empty">当前筛选范围没有选手。</p>
    </div>
    <PageStrip v-model:page="page" :size="size" :count="filtered.length" />
  </div>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { attendanceNames, matchesEntry } from '../../utils/eventDay.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import PageStrip from '../intake/PageStrip.vue'

const emit = defineEmits(['review'])
const props = defineProps({ rows: Array, task: Object, editable: Boolean, busy: Boolean, submit: Function })
const { confirm } = useConfirmDialog()
const search = ref(null)
const keyword = ref('')
const feedback = ref('')
const filter = ref(props.task ? 'pending' : '')
const page = ref(1)
const size = 30
const filtered = computed(() => {
  if (props.task && filter.value === 'pending') return props.task.rows.filter(row => matchesEntry(row, keyword.value))
  return props.rows.filter(row => (!filter.value || filter.value === row.attendance) && matchesEntry(row, keyword.value))
})
const pending = computed(() => filtered.value.filter(r => !r.changed && r.attendance === 'pending'))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([keyword, filter], () => { page.value = 1 })
function enter(e) {
  if (!props.editable || props.busy || !keyword.value || e.isComposing || e.repeat) return
  const matches = props.rows.filter(r => matchesEntry(r, keyword.value))
  if (matches.length !== 1 || filtered.value.length !== 1) {
    feedback.value = '请核对筛选范围和姓名。重名时可输入出场号，或逐行签到。'
    return
  }
  const row = matches[0]
  if (row.changed) {
    emit('review', row.id)
    return
  }
  if (row.attendance !== 'pending') {
    feedback.value = '该选手的名单或签到状态已变化，请核对后手动操作。'
    return
  }
  mark(row, 'present', true)
}
async function mark(row, state, byKeyboard = false) {
  const reply = await props.submit('attendance', { ids: [row.id], attendance: state })
  if (!reply) return
  feedback.value = [row.number, row.name, row.orgName, attendanceNames[state], reply.checkedAt?.slice(11)].filter(Boolean).join(' · ')
  if (byKeyboard || (props.task && filter.value === 'pending' && keyword.value && !filtered.value.length)) {
    keyword.value = ''
    await nextTick()
    search.value?.focus()
  }
}
async function absent() {
  const ids = pending.value.map(r => r.id)
  if (!ids.length || !await confirm({ title: '批量标记缺席', confirmText: '确认缺席',
    message: '将当前筛选范围内全部 ' + ids.length + ' 位待签到选手标为缺席，包含其他分页。可逐人撤销。' })) return
  if (await props.submit('attendance', { ids, attendance: 'absent' })) {
    feedback.value = '已标记 ' + ids.length + ' 人缺席'
    if (props.task && filter.value === 'pending' && !filtered.value.length) keyword.value = ''
  }
}
</script>
