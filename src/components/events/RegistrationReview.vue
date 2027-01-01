<template>
  <dialog ref="dialog" class="review" aria-labelledby="review-title" @cancel.prevent="close">
    <header>
      <h2 id="review-title">核对报名</h2>
      <button type="button" class="ev-link" :disabled="busy" aria-label="关闭报名核对" @click="close">关闭</button>
    </header>
    <section>
      <div class="ev-line identity">
        <select v-if="entries.length > 1" v-model="selected" aria-label="待核对选手" :disabled="busy">
          <option v-for="row in entries" :key="row.id" :value="row.id">{{ row.number }} 号 · {{ row.name }}</option>
        </select>
        <strong v-else>{{ entry.number }} 号 · {{ entry.name }}</strong>
        <span class="ev-tag" :class="entry.attendance">{{ attendanceNames[entry.attendance] }}</span>
        <strong v-if="entry.score != null">{{ scoreText(entry.score) }} 分</strong>
        <RouterLink v-if="report?.current && !busy && !dirty" class="ev-right" :to="'/players/' + encodeURIComponent(report.playerId)">选手详情</RouterLink>
      </div>
      <p v-if="loading" role="status">正在核对原编排和当前报名…</p>
      <p v-else-if="error" class="ev-warn" role="alert">{{ error }}</p>
      <template v-else-if="report">
        <p v-if="!report.current" class="ev-warn">已找不到原选手档案。系统不会按同名选手自动关联。</p>
        <p v-else-if="report.others.length" class="ev-warn">
          这份档案还关联了其他场次。直接改回原报名会影响另一场。
          <strong v-for="other in report.others" :key="other.projectId + '/' + other.stage">
            {{ other.projectName }} · {{ other.stage }} · {{ number(other.position) }} 号（{{ attendanceNames[other.attendance] }}）
            <RouterLink v-if="!busy && !dirty" :to="{ path: '/events', query: { project: other.projectId, stage: other.stage } }">
              查看该场
            </RouterLink>
          </strong>
        </p>
        <p v-else>请核对标记的差异，再选择要保留的信息。</p>
        <table aria-label="原编排与当前报名对比">
          <thead><tr><th scope="col">字段</th><th scope="col">本场原编排</th><th scope="col">当前报名</th></tr></thead>
          <tbody>
            <tr v-for="[key, label] in fields" :key="key" :class="{ different: report.changes.includes(key) }">
              <th scope="row">{{ label }}</th>
              <td>{{ display(report.original, key) }}</td>
              <td>{{ display(report.current, key) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="report.hasCertificate || report.rankLocked" class="ev-caution">
          已有证书或晋级记录，受影响的分组和已发证书不会自动改写。
        </p>
        <p v-if="!editable || !report.canEdit" class="ev-hint">当前为只读，请联系有项目和选手编辑权限的工作人员处理。</p>
        <p v-else-if="!report.methods.length" class="ev-hint">
          当前档案关联了晋级或证书记录，无法直接拆分。请打开关联场次，核对原晋级批次与证书，再由项目管理员处理。
          <RouterLink v-if="!dirty" to="/certificates">查看证书台账</RouterLink>
        </p>
        <template v-else>
          <fieldset :disabled="busy">
            <legend>怎样处理这份报名？</legend>
            <label v-for="method in report.methods" :key="method" :class="{ chosen: choice === method }">
              <input v-model="choice" type="radio" name="registration-method" :value="method">
              <span><b>{{ options[method].title }}</b><small>{{ options[method].description }}</small></span>
            </label>
          </fieldset>
          <p class="ev-sub">本场出场号、签到、成绩和已发证书保持不变。</p>
          <p v-if="report.orgMissing && choice && choice !== 'adopt'" class="ev-warn">
            原机构已删除，恢复后本场机构将留空。可在选手详情重新指定。
          </p>
          <p v-if="dirty" class="ev-warn" role="alert">当前页面有未保存的内容。请先关闭窗口保存修改，或
            <button type="button" class="ev-link" @click="emit('refresh')">放弃修改并刷新现场</button>
          </p>
          <label v-if="choice === 'retract'" class="consent">
            <input v-model="confirmed" type="checkbox" :disabled="busy">确认从另一场移除这一个未签到的出场号
          </label>
        </template>
      </template>
    </section>
    <footer>
      <button type="button" class="btn-secondary" :disabled="busy" @click="close">取消</button>
      <button v-if="error" class="btn-secondary" @click="read">重新核对</button>
      <button v-if="error && !dirty" class="btn-primary" @click="emit('refresh')">刷新现场</button>
      <button v-else-if="!error && editable && report?.canEdit && report.methods.length" class="btn-primary"
        :disabled="blocked" @click="save">{{ busy ? '正在处理…' : options[choice]?.button || '确认处理' }}</button>
    </footer>
  </dialog>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { get } from '../../services/http.js'
import { attendanceNames, scoreText } from '../../utils/eventDay.js'

const props = defineProps({
  entries: Array, initial: String, run: Object, editable: Boolean, busy: Boolean, dirty: Boolean, submit: Function, problem: String
})
const emit = defineEmits(['close', 'refresh'])
const fields = [['projectId', '所属项目'], ['stage', '赛段'], ['name', '姓名'], ['orgId', '选送机构'],
  ['category', '艺术类别'], ['level', '专业等级']]
const number = position => String(position).padStart(3, '0')
const selected = ref(props.initial)
const entry = computed(() => props.entries.find(row => row.id === selected.value))
const dialog = ref(null)
const report = shallowRef(null)
const error = ref('')
const choice = ref('')
const confirmed = ref(false)
const loading = ref(false)
const blocked = computed(() => !report.value || !choice.value || props.busy || props.dirty ||
  !props.editable || !report.value.canEdit || (choice.value === 'retract' && !confirmed.value))
let generation = 0

const options = computed(() => {
  const other = report.value?.others[0]
  return {
    restore: { title: '报名改错了，恢复原报名', button: '确认恢复原报名',
      description: '只把有差异的字段改回本场原值，保留作品、老师和其他选手资料。' },
    adopt: { title: '当前报名正确，更新本场信息', button: '确认更新本场',
      description: '按当前报名更新出场表。' + (report.value?.changesRank ? '分组变化后会重新计算名次，请复核评奖。' : '其他场次不变。') },
    separate: { title: '保留两边的报名', button: '确认分开报名',
      description: '按原编排为本场新建一份独立报名，其他场次和原档案不变。' +
        (report.value?.scopedFields ? '带回明确属于本场的作品名和老师。' : '不复制其他场次的作品和老师。') +
        '不复制联系方式、证件或历史。' },
    recreate: { title: '补回已移除的报名', button: '确认补回报名',
      description: '按原选手编号和出场表恢复基本资料，缺失的联系方式和作品需另行补录。' },
    retract: { title: '另一场是误排，撤回误转', button: '撤回误转并恢复原报名',
      description: other ? '移除尚未开始的「' + other.projectName + '」' + other.stage + '末位 ' +
        number(other.position) + ' 号，将原档案改回本场。其他人不改号。' : '' }
  }
})
function display(row, key) {
  if (!row) return '—'
  const label = { projectId: 'projectName', orgId: 'orgName' }[key]
  if (label && row[key]) {
    const { current, original, changes } = report.value
    const sameName = current && original[label] === current[label]
    if (changes.includes(key) && sameName) return (row[label] || '未命名') + '（' + row[key] + '）'
    return row[label] || '已移除'
  }
  return row[key] || '未填写'
}
function close() {
  if (!props.busy) emit('close')
}
async function read() {
  const id = ++generation
  report.value = null
  error.value = choice.value = ''
  confirmed.value = false
  loading.value = true
  const query = new URLSearchParams({ view: 'registration', runId: props.run.id,
    revision: props.run.revision, entryId: selected.value })
  try {
    const data = await get('/api/data/events?' + query)
    if (id !== generation) return
    if (data.entryId !== selected.value || data.playerId !== entry.value.playerId ||
        !data.reviewVersion || !Array.isArray(data.methods) || !data.methods.every(m => Object.hasOwn(options.value, m))) {
      throw new Error('核对信息不匹配，请刷新现场或检查工作台版本。')
    }
    report.value = data
    if (data.methods.length === 1 && data.methods[0] !== 'retract') choice.value = data.methods[0]
  } catch (e) {
    if (id === generation) error.value = e.message
  } finally {
    if (id === generation) loading.value = false
  }
}
async function save() {
  if (blocked.value) return
  const { entryId, reviewVersion } = report.value
  const payload = { entryId, reviewVersion, method: choice.value }
  if (choice.value === 'retract') payload.retractEntryId = report.value.retractEntryId
  const result = await props.submit('resolveRegistration', payload)
  if (!result) error.value = props.problem || '处理失败，请重新核对。如场次已变化，请刷新现场。'
}
watch(choice, () => { confirmed.value = false })
watch(selected, read)
onMounted(() => { dialog.value.showModal(); read() })
onBeforeUnmount(() => { generation++; dialog.value?.close() })
</script>

<style scoped>
.review {
  width: min(680px, 94vw); max-height: 90dvh; margin: auto; padding: 0; color: var(--ev-text);
  background: var(--ev-bg); border: 1px solid var(--ev-line); border-radius: 16px; box-shadow: var(--shadow-xl);
}
.review[open] { display: flex; flex-direction: column; }
.review::backdrop { background: var(--overlay, rgb(15 23 42 / .48)); }
header, footer { display: flex; align-items: center; gap: 10px; padding: 12px 20px; }
header { justify-content: space-between; border-bottom: 1px solid var(--ev-line); }
h2 { font-size: 18px; }
footer { justify-content: flex-end; flex-wrap: wrap; border-top: 1px solid var(--ev-line); }
section { overflow: auto; padding: 16px 20px 6px; font-size: 14px; }
.identity { font-size: 15px; overflow-wrap: anywhere; }
.identity select { max-width: 100%; }
.ev-warn strong { display: block; }
.review table { min-width: 0; table-layout: fixed; border: 1px solid var(--ev-line); border-radius: 10px; overflow: hidden; }
.review table :is(td, th) { padding: 8px 10px; position: static; white-space: normal; text-align: left; }
th:first-child { width: 90px; }
.review tbody th { color: var(--ev-muted); font-weight: 500; background: transparent; }
.review .different :is(td, th) { background: var(--warning-light); }
.different td { font-weight: 600; }
fieldset { margin: 16px 0 0; border: none; padding: 0; min-width: 0; }
legend { font-weight: 600; }
fieldset label {
  border: 1px solid var(--ev-line); border-radius: 10px; padding: 10px 12px; margin-top: 8px;
  cursor: pointer; display: grid; grid-template-columns: 18px 1fr; align-items: start;
}
fieldset label.chosen { border-color: var(--ev-accent); background: var(--accent-light); }
fieldset label small { display: block; margin-top: 2px; }
.review input[type=radio] { margin: 3px 0; accent-color: var(--ev-accent); }
.consent { padding-block: 8px; }
@media (max-width: 540px) {
  section, header, footer { padding-inline: 12px; }
  .review table :is(td, th) { padding: 7px 5px; font-size: 13px; }
  th:first-child { width: 70px; }
}
</style>
