<template>
  <div>
    <div class="ev-line">
      <h3>{{ appending ? '追加新报名选手' : editing ? '编排出场顺序' : task ? task.name + '名单' : '出场表' }}</h3>
      <span class="ev-sub">{{ summary }}</span>
      <div class="ev-line ev-right" v-if="editable">
        <template v-if="!editing && run">
          <button v-if="!task && canReplace" class="btn-secondary" :disabled="busy" @click="start(false)">重新编排</button>
          <button v-if="extra.length && (!task || task.id === 'unscheduled')" class="btn-primary" :disabled="busy" @click="start(true)">追加 {{ extra.length }} 人</button>
        </template>
        <template v-if="editing">
          <button v-if="run" class="btn-secondary" :disabled="busy" @click="reset">取消编辑</button>
          <button class="btn-primary" :disabled="busy || !valid" @click="save">{{ appending ? '确认追加' : '保存编排' }}</button>
        </template>
      </div>
    </div>
    <p v-if="!editable && !run" class="ev-sub">本赛段还未编排，请联系项目负责人。</p>
    <template v-if="editable || run || task">
      <div v-if="editing" class="ev-settings">
        <label>开场日期和时间<input type="datetime-local" v-model="form.startsAt" :disabled="appending || busy"></label>
        <label>场地<input v-model.trim="form.venue" maxlength="100" placeholder="如 一楼音乐厅" :disabled="appending || busy"></label>
        <label>每人分钟数<input type="number" min="1" max="240" v-model.number="form.slotMinutes" :disabled="appending || busy"></label>
        <label>每几人休息<input type="number" min="0" max="10000" v-model.number="form.breakEvery" :disabled="appending || busy"></label>
        <label>休息分钟数<input type="number" min="0" max="240" v-model.number="form.breakMinutes" :disabled="appending || busy || !form.breakEvery"></label>
        <label>排名分组
          <select v-model="form.groupMode" :disabled="appending || busy">
            <option v-for="(name, id) in groupNames" :key="id" :value="id">{{ name }}</option>
          </select>
        </label>
        <label>组内顺序
          <select v-model="mode" :disabled="busy">
            <option value="spread">尽量错开机构</option>
            <option value="name">姓名顺序</option>
            <option value="draw">随机抽签</option>
          </select>
        </label>
        <button class="btn-secondary" :disabled="busy" @click="prepare">{{ mode === 'draw' ? '重新抽签' : '重置顺序' }}</button>
      </div>
      <p v-if="editing" class="ev-sub">
        {{ appending ? '追加到原出场表末尾，保持已有编号和现场记录。' : '更改分组或组内顺序会重新排序。每几人休息填 0 表示不休息。开始签到后只允许追加选手。' }}
      </p>
      <p v-else-if="run && !task" class="ev-sub">{{ groupNames[run.groupMode] }} · 每人 {{ run.slotMinutes }} 分钟
        <span v-if="run.breakEvery && run.breakMinutes"> · 每 {{ run.breakEvery }} 人休息 {{ run.breakMinutes }} 分钟</span>
        <span v-if="!canReplace"> · 已有现场记录，出场号已固定</span>
      </p>
      <p v-if="editing && !valid" class="ev-hint">请填写场地、开场时间和有效的整数时长。每人 1 至 240 分钟。</p>
      <div class="ev-table">
        <table>
          <thead><tr><th>出场号</th><th>预计时间</th><th>艺术类别</th><th>专业等级</th><th>姓名</th><th>机构</th><th v-if="editing">调整顺序</th></tr></thead>
          <tbody>
            <tr v-for="r in visible" :key="r.playerId">
              <td class="ev-no">{{ r.number || '待编排' }}</td><td>{{ r.time || '—' }}</td><td>{{ r.category || '—' }}</td><td>{{ r.level || '—' }}</td><td>{{ r.name }}<button v-if="!editing && r.changed" :disabled="busy" type="button" class="ev-link ev-review" :aria-label="'核对 ' + r.number + ' 号报名'" @click="emit('review', r.id)">核对报名</button></td><td>{{ r.orgName || '—' }}</td>
              <td v-if="editing">
                <button class="ev-link" :disabled="busy || r.position === offset + 1" @click="move(r, -1)">上移</button>
                <button class="ev-link" :disabled="busy || r.position === offset + rows.length" @click="move(r, 1)">下移</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <PageStrip v-model:page="page" :size="size" :count="rows.length" />
    </template>
  </div>
</template>

<script setup>
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { arrange, finishTime, groupNames, timetable } from '../../utils/eventDay.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'
import PageStrip from '../intake/PageStrip.vue'

const props = defineProps({
  detail: Object, extra: Array, task: Object, project: Object, stage: String, today: String, submit: Function, busy: Boolean, editable: Boolean
})
const emit = defineEmits(['dirty', 'review'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const run = props.detail.run
const editing = ref(!run && props.editable)
const appending = ref(false)
const form = reactive(defaults())
const mode = ref('spread')
const order = shallowRef([])
const page = ref(1)
const size = 30
const offset = computed(() => appending.value ? (props.detail.entries.at(-1)?.position || 0) : 0)
const canReplace = computed(() => props.detail.entries.every(r => r.attendance === 'pending'))
const rows = computed(() => editing.value ? timetable(order.value, form, offset.value) : props.task?.rows ?? props.detail.entries)
const visible = computed(() => rows.value.slice((page.value - 1) * size, page.value * size))
const summary = computed(() => {
  const end = !editing.value && props.task ? '' : finishTime(editing.value ? form : run || form, rows.value.at(-1)?.position || 0)
  return rows.value.length + ' 人' + (end ? ' · 预计结束 ' + end : '')
})
const within = (number, min, max) => Number.isInteger(number) && number >= min && number <= max
const valid = computed(() => order.value.length && form.venue.trim() && form.startsAt &&
  within(form.slotMinutes, 1, 240) && within(form.breakEvery, 0, 10000) && within(form.breakMinutes, 0, 240))

function defaults() {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(props.project.startDate) ? props.project.startDate : props.today
  return run ? { ...run } : { startsAt: day + 'T09:00', venue: '', groupMode: 'categoryLevel',
    slotMinutes: 5, breakEvery: 10, breakMinutes: 10 }
}
function prepare() {
  order.value = arrange(appending.value ? props.extra : props.detail.roster, form.groupMode, mode.value)
  page.value = 1
  emit('dirty', true)
}
function start(append) {
  appending.value = append
  editing.value = true
  Object.assign(form, defaults())
  prepare()
}
function reset() {
  editing.value = false
  appending.value = false
  page.value = 1
  emit('dirty', false)
}
function move(row, delta) {
  const index = row.position - offset.value - 1
  const list = [...order.value]
  list.splice(index + delta, 0, ...list.splice(index, 1))
  order.value = list
  page.value = Math.floor((index + delta) / size) + 1
  emit('dirty', true)
}
async function save() {
  if (!valid.value || props.busy) return
  const action = appending.value ? 'append' : 'plan'
  const message = [props.project.name, props.stage, form.venue, summary.value].join(' · ') +
    (run && !appending.value ? '。将替换尚未签到的原编排。' : '')
  if (!await confirm({ title: '确认出场表', message, confirmText: '确认保存' })) return
  const reply = await props.submit(action, { ...form, order: order.value.map(p => p.playerId) })
  if (reply) toast.success('已保存 ' + reply.count + ' 人的出场顺序')
}
if (editing.value) order.value = arrange(props.detail.roster, form.groupMode, mode.value)
watch([mode, () => form.groupMode], () => { if (editing.value) prepare() })
watch(form, () => { if (editing.value) emit('dirty', true) })
</script>
