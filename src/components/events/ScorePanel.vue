<template>
  <div @keydown.ctrl.enter.prevent="save">
    <div class="ev-line">
      <h3>成绩录入</h3>
      <input type="search" v-model.trim="keyword" placeholder="出场号、姓名或机构" aria-label="搜索成绩选手">
      <label><input type="checkbox" v-model="remaining">仅看待记分</label>
      <div v-if="editable" class="ev-line ev-right">
        <button class="btn-secondary" :disabled="busy" @click="showPaste = !showPaste">{{ showPaste ? '收起粘贴区' : '从 Excel 粘贴' }}</button>
        <button class="btn-secondary" :disabled="busy || !drafts.size" @click="discard">放弃修改</button>
        <button class="btn-primary" :disabled="busy || !drafts.size || !!invalid.length" @click="save">保存成绩（{{ drafts.size }}）</button>
      </div>
    </div>
    <p class="ev-caution" v-if="!showPaste && pasteText.trim()">还有未载入的粘贴内容，保存成绩仅提交已载入的草稿。</p>
    <p class="ev-sub">满分 100，最多两位小数。0 分是有效成绩，清空已有分数会要求确认。回车移到下一位，Ctrl + 回车保存所有分页的修改。</p>
    <div v-if="showPaste" class="ev-toolbar">
      <p>请从 Excel 复制「出场号、姓名、成绩」三列，也可只复制「出场号、成绩」两列。按全场出场号匹配。先载入草稿，再核对并保存。</p>
      <textarea v-model="pasteText" :disabled="busy" rows="4" aria-label="粘贴成绩" placeholder="在此粘贴 Excel 单元格" />
      <div v-if="pasted.errors.length" class="ev-warn" role="alert">
        <b>{{ pasted.errors.length }} 行需要修正，本次暂不载入</b>
        <div v-for="message in pasted.errors.slice(0, 5)" :key="message">{{ message }}</div>
      </div>
      <div v-else-if="pasted.items.length" class="ev-preview">
        <span v-for="p in pasted.items" :key="p.id">{{ p.number }} · {{ p.name }} · {{ scoreText(p.score) }} 分</span>
      </div>
      <button class="btn-primary btn-sm" :disabled="busy || !!pasted.errors.length || !pasted.items.length" @click="applyPaste">载入草稿（{{ pasted.items.length }}）</button>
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
                placeholder="0 – 100" class="ev-score" :disabled="busy" :aria-label="r.number + ' 号成绩'"
                :aria-invalid="parseScore(valueOf(r)) === undefined"
                :class="{ modified: drafts.has(r.id) }" :value="valueOf(r)" @input="update(r, $event)"
                @keydown.enter.exact.prevent="next(r)" @focus="selectAll">
              <span v-else>{{ scoreText(r.score) || '—' }}</span>
              <small v-if="r.advancedTo">已晋级 · {{ r.advancedTo }}</small>
              <small v-else-if="r.changed">名单有变化</small>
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
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { matchesEntry, pastedScores, parseScore, scoreText, attendanceNames } from '../../utils/eventDay.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'
import PageStrip from '../intake/PageStrip.vue'

const props = defineProps({ rows: Array, editable: Boolean, busy: Boolean, submit: Function })
const emit = defineEmits(['dirty'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const drafts = reactive(new Map())
const showPaste = ref(false)
const pasteText = ref('')
const pasted = computed(() => pastedScores(pasteText.value, props.rows))
const inputs = new Map()
const keyword = ref('')
const remaining = ref(false)
const page = ref(1)
const size = 30
const canScore = r => props.editable && r.attendance === 'present' && !r.changed && !r.advancedTo
const filtered = computed(() => props.rows.filter(row => matchesEntry(row, keyword.value) &&
  (!remaining.value || (row.score == null && row.attendance === 'present' && !row.changed))))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const invalid = computed(() => props.rows.filter(r => drafts.has(r.id) && parseScore(drafts.get(r.id)) === undefined))
const valueOf = r => drafts.get(r.id) ?? scoreText(r.score)
watch([keyword, remaining], () => { page.value = 1 })
watch(() => !!drafts.size || !!pasteText.value.trim(), dirty => emit('dirty', dirty), { flush: 'sync' })
async function applyPaste() {
  const { items, errors } = pasted.value
  if (!items.length || errors.length || props.busy) return
  const previous = new Map(props.rows.map(r => [r.id, valueOf(r)]))
  const replaced = items.filter(p => previous.get(p.id) && parseScore(previous.get(p.id)) !== p.score)
  if (replaced.length && !await confirm({ title: '核对已有成绩',
    message: '将替换 ' + replaced.length + ' 个已有分数或草稿。确认后仍需保存成绩。', confirmText: '替换到草稿' })) return
  for (const p of items) drafts.set(p.id, scoreText(p.score))
  pasteText.value = ''
  showPaste.value = false
  remaining.value = false
  keyword.value = ''
  page.value = 1
}

function remember(id, el) {
  if (el) inputs.set(id, el)
  else inputs.delete(id)
}
function selectAll(e) { e.target.select() }
function update(row, e) {
  const text = e.target.value
  if (text === scoreText(row.score)) drafts.delete(row.id)
  else drafts.set(row.id, text)
}
async function next(row) {
  const index = filtered.value.indexOf(row)
  const nextIndex = filtered.value.findIndex((r, i) => i > index && canScore(r))
  if (nextIndex < 0) return
  page.value = Math.floor(nextIndex / size) + 1
  await nextTick()
  inputs.get(filtered.value[nextIndex]?.id)?.focus()
}
async function discard() {
  if (await confirm({ title: '放弃修改', message: '将恢复本场上次保存的成绩。', confirmText: '放弃修改' })) drafts.clear()
}
async function save() {
  if (props.busy || !drafts.size || invalid.value.length) return
  const changes = [...drafts].map(([id, text]) => ({ id, score: parseScore(text) }))
  const clearing = props.rows.filter(r => r.score != null && drafts.has(r.id) && parseScore(drafts.get(r.id)) === null)
  if (clearing.length && !await confirm({ title: '确认清空成绩', confirmText: '清空并保存',
    message: '以下出场号的成绩将清空，' + clearing.map(r => r.number).join('、') })) return
  if (await props.submit('scores', { changes })) {
    drafts.clear()
    toast.success('已保存 ' + changes.length + ' 人的成绩')
  }
}
</script>
<style scoped>
textarea { background:var(--ev-bg); border:1px solid var(--ev-line); border-radius:8px; box-sizing:border-box; color:inherit; width:100%; padding:10px 14px; margin-bottom:10px; font:inherit; tab-size:12; }
.ev-preview { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); line-height:1.8; margin-bottom:10px; overflow:auto; max-height:150px; }
</style>
