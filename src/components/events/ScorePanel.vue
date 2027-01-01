<template>
  <div @keydown.ctrl.enter.prevent="save">
    <div class="ev-line">
      <h3>成绩录入</h3>
      <input type="search" v-model.trim="keyword" placeholder="出场号、姓名或机构" aria-label="搜索成绩选手">
      <label><input type="checkbox" v-model="remaining">仅看待记分</label>
      <div v-if="editable" class="ev-line ev-right">
        <button class="btn-secondary" :disabled="busy || !!pending" @click="showPaste = !showPaste">{{ showPaste ? '收起粘贴区' : '从 Excel 粘贴' }}</button>
        <button class="btn-secondary" :disabled="busy || !drafts.size" @click="discard">放弃修改</button>
        <button class="btn-primary" :disabled="blocked" @click="save">保存成绩（{{ drafts.size }}）</button>
      </div>
    </div>
    <div v-if="pending && editable" class="ev-line ev-hint" role="status">
      <strong>本场有 {{ pending.length }} 条未保存的成绩草稿</strong>
      <span>恢复后请核对，再手动保存。</span>
      <button class="btn-secondary ev-right" :disabled="busy" @click="discard">丢弃草稿</button>
      <button class="btn-primary" :disabled="busy" @click="restore">恢复成绩草稿</button>
    </div>
    <p v-if="warning" class="ev-warn" role="alert">{{ warning }}</p>
    <p v-else-if="retained" class="ev-sub" role="status">已在本标签页暂存 {{ drafts.size }} 条成绩。退出登录或关闭标签页后清除。</p>
    <section v-if="conflicts.size" class="ev-warn" role="alert">
      <strong>请核对 {{ conflicts.size }} 条现场变化</strong>
      <span> 其他草稿已保留。选择草稿后仍需保存成绩。</span>
      <div class="ev-table conflict-list">
        <table aria-label="成绩冲突核对">
          <thead><tr><th>出场号</th><th>当前记录</th><th>原分</th><th>现场最新</th><th>我的草稿</th><th>处理</th></tr></thead>
          <tbody>
            <tr v-for="{ draft, row, reason, usable } in conflicts.values()" :key="draft.id">
              <td class="ev-no">{{ draft.number }}</td><td>{{ row?.name }}<small>{{ reason }}</small></td>
              <td>{{ scoreText(draft.score) || '未记分' }}</td><td>{{ scoreText(row?.score) || '—' }}</td>
              <td>{{ draft.text.trim() || '清空' }}</td>
              <td>
                <button class="ev-link" :disabled="busy" @click="drafts.delete(draft.id)">放弃此条草稿</button>
                <button v-if="usable" class="btn-secondary btn-sm" :disabled="busy" @click="setScore(row, draft.text)">使用我的草稿</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <ScoreImpacts v-if="review" :impacts="review.impacts" @cancel="review = null" @confirm="commit(review)" />
    <p class="ev-caution" v-if="!showPaste && pasteText.trim()">还有未载入的粘贴内容，保存成绩仅提交已载入的草稿。</p>
    <p class="ev-sub">满分 100，最多两位小数。0 分是有效成绩，清空已有分数会要求确认。回车移到下一位，Ctrl + 回车保存所有分页的修改。</p>
    <div v-if="showPaste" class="ev-toolbar">
      <p>请从 Excel 复制「出场号、姓名、成绩」三列，也可只复制「出场号、成绩」两列。按全场出场号匹配。载入草稿后才会暂存。</p>
      <textarea v-model="pasteText" :disabled="busy" rows="4" aria-label="粘贴成绩" placeholder="在此粘贴 Excel 单元格" />
      <div v-if="pasted.errors.length" class="ev-warn" role="alert">
        <b>{{ pasted.errors.length }} 行需要修正，本次暂不载入</b>
        <div v-for="message in pasted.errors.slice(0, 5)" :key="message">{{ message }}</div>
      </div>
      <div v-else-if="pasted.items.length" class="ev-preview">
        <span v-for="p in pasted.items" :key="p.id">{{ p.number }} · {{ p.name }} · {{ scoreText(p.score) }} 分</span>
      </div>
      <button class="btn-primary btn-sm" :disabled="busy || !!conflicts.size || !!pasted.errors.length || !pasted.items.length" @click="applyPaste">载入草稿（{{ pasted.items.length }}）</button>
    </div>
    <p v-if="invalid.length" class="ev-warn" role="alert">请检查出场号 {{ invalid.map(r => r.number).join('、') }} 的分数。</p>
    <div class="ev-table">
      <table>
        <thead><tr><th>出场号</th><th>姓名</th><th>选送机构</th><th>艺术类别</th><th>专业等级</th><th>签到</th><th>最终成绩</th></tr></thead>
        <tbody>
          <tr v-for="r in visible" :key="r.id">
            <td class="ev-no">{{ r.number }}</td><td>{{ r.name }}</td><td>{{ r.orgName || '—' }}</td>
            <td>{{ r.category || '—' }}</td><td>{{ r.level || '—' }}</td><td>{{ attendanceNames[r.attendance] }}</td>
            <td>
              <input v-if="canScore(r)" :ref="el => remember(r.id, el)" type="text" inputmode="decimal"
                placeholder="0 – 100" class="ev-score" :disabled="busy || !!pending || conflicts.has(r.id)" :aria-label="r.number + ' 号成绩'"
                :aria-invalid="parseScore(valueOf(r)) === undefined"
                :class="{ modified: drafts.has(r.id) }" :value="valueOf(r)" @input="update(r, $event)"
                @keydown.enter.exact.prevent="next(r)" @focus="selectAll">
              <span v-else>{{ scoreText(r.score) || '—' }}</span>
              <small v-if="r.advancedTo">已晋级 · {{ r.advancedTo }}</small>
              <button v-else-if="r.changed" :disabled="busy" type="button" class="ev-link ev-review" :aria-label="'核对 ' + r.number + ' 号报名'" @click="emit('review', r.id)">核对报名</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!filtered.length" class="ev-empty">当前范围没有可显示的选手。</p>
    </div>
    <PageStrip v-model:page="page" :count="filtered.length" :size="size" />
  </div>
</template>
<script setup>
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { matchesEntry, pastedScores, parseScore, scoreText, attendanceNames } from '../../utils/eventDay.js'
import { nextScoreIndex } from '../../utils/eventTasks.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'
import { useScoreDraft } from '../../composables/useScoreDraft.js'
import PageStrip from '../intake/PageStrip.vue'
import ScoreImpacts from './ScoreImpacts.vue'

const props = defineProps({ rows: Array, task: Object, run: Object, versions: Object, editable: Boolean, busy: Boolean, submit: Function })
const emit = defineEmits(['dirty', 'review', 'saved'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const { drafts, pending, conflicts, invalid, retained, warning, canScore, setScore, restore: restoreDraft, discard: clear, byId } = useScoreDraft(props)
const review = shallowRef(null)
const blocked = computed(() => !props.editable || props.busy || !!review.value || !drafts.size || !!invalid.value.length || !!conflicts.value.size)
const showPaste = ref(false)
const pasteText = ref('')
const hasPaste = computed(() => !!pasteText.value.trim())
defineExpose({ retained, hasPaste })
const pasted = computed(() => pastedScores(pasteText.value, props.rows))
const inputs = new Map()
const keyword = ref('')
const remaining = ref(!!props.task)
const page = ref(1)
const size = 30
const filtered = computed(() => {
  if (props.task && remaining.value) return props.task.rows.filter(row => matchesEntry(row, keyword.value))
  return props.rows.filter(row => matchesEntry(row, keyword.value) &&
    (!remaining.value || (row.score == null && row.attendance === 'present' && !row.changed)))
})
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const valueOf = r => drafts.get(r.id)?.text ?? scoreText(r.score)
watch([keyword, remaining], () => { page.value = 1 })
watch(() => !!drafts.size || !!pasteText.value.trim(), dirty => emit('dirty', dirty), { flush: 'sync' })
function showTaskDrafts() {
  // Drafts are stored per run. Never hide a previously scored row restored
  // from the full score sheet behind the task's default filter.
  const ids = new Set(props.task.rows.map(r => r.id))
  if ([...drafts.keys()].some(id => !ids.has(id))) remaining.value = false
  keyword.value = ''
  page.value = 1
}
function restore() {
  restoreDraft()
  if (props.task) showTaskDrafts()
}
async function applyPaste() {
  const { items, errors } = pasted.value
  if (!items.length || errors.length || props.busy || pending.value || conflicts.value.size) return
  const previous = new Map(props.rows.map(r => [r.id, valueOf(r)]))
  const replaced = items.filter(p => previous.get(p.id) && parseScore(previous.get(p.id)) !== p.score)
  if (replaced.length && !await confirm({ title: '核对已有成绩',
    message: '将替换 ' + replaced.length + ' 个已有分数或草稿。确认后仍需保存成绩。', confirmText: '替换到草稿' })) return
  for (const p of items) setScore(byId.value.get(p.id), scoreText(p.score))
  pasteText.value = ''
  showPaste.value = false
  if (props.task) showTaskDrafts()
  else {
    remaining.value = false
    keyword.value = ''
    page.value = 1
  }
}

function remember(id, el) {
  if (el) inputs.set(id, el)
  else inputs.delete(id)
}
function selectAll(e) { e.target.select() }
function update(row, e) {
  setScore(row, e.target.value)
}
async function next(row) {
  const index = filtered.value.indexOf(row)
  const nextIndex = filtered.value.findIndex((r, i) => i > index && canScore(r) && !conflicts.value.has(r.id))
  await focusScore(nextIndex)
}
async function focusScore(nextIndex) {
  if (nextIndex < 0) return
  page.value = Math.floor(nextIndex / size) + 1
  await nextTick()
  inputs.get(filtered.value[nextIndex]?.id)?.focus()
}
async function discard() {
  if (await confirm({ title: '放弃修改', message: '将清除当前标签页的本场成绩草稿，保留现场已保存的成绩。', confirmText: '放弃修改' })) clear()
}
async function save() {
  if (blocked.value) return
  const changes = [...drafts.values()].map(({ id, text }) => ({ id, score: parseScore(text) }))
  const clearing = [...drafts.values()].filter(r => r.score != null && parseScore(r.text) === null)
  if (clearing.length && !await confirm({ title: '确认清空成绩', confirmText: '清空并保存',
    message: '以下出场号的成绩将清空，' + clearing.map(r => r.number).join('、') })) return
  if (!props.versions) return commit({ changes })
  const preview = await props.submit('scorePreview', { changes })
  if (!preview) return
  const request = { changes, impactVersion: preview.impactVersion }
  if (preview.impacts.length) review.value = { ...request, impacts: preview.impacts }
  else await commit(request)
}
async function commit({ changes, impactVersion }) {
  review.value = null
  if (blocked.value) return
  const hadTask = !!props.task?.rows.length
  const position = byId.value.get(changes.at(-1).id).position
  if (await props.submit('scores', { changes, impactVersion })) {
    clear()
    toast.success('已保存 ' + changes.length + ' 人的成绩')
    if (!hadTask || hasPaste.value || warning.value) return
    if (!props.task.rows.length) emit('saved')
    else if (remaining.value) {
      if (keyword.value && !filtered.value.length) {
        keyword.value = ''
        await nextTick()
      }
      await focusScore(nextScoreIndex(filtered.value, position, canScore))
    }
  }
}
</script>
<style scoped>
textarea { background:var(--ev-bg); border:1px solid var(--ev-line); border-radius:8px; box-sizing:border-box; color:inherit; width:100%; padding:10px 14px; margin-bottom:10px; font:inherit; tab-size:12; }
.ev-preview { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); line-height:1.8; margin-bottom:10px; overflow:auto; max-height:150px; }
.conflict-list { background:var(--ev-bg); color:var(--ev-text); max-height:32vh; }
</style>
