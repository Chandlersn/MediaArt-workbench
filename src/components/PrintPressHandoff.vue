<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import PrintPressProgress from './PrintPressProgress.vue'
import PageStrip from './intake/PageStrip.vue'
import { post } from '../services/http.js'
import { certificateColumns as columns, certificateKeys, certificateWidths, checkedHandoff, excelLiteral } from '../utils/certificateFields.js'
import { canSendDirect, corrections } from '../composables/useCertificateHandoff.js'

const props = defineProps({
  sessionId: { type: String, required: true },
  title: { type: String, required: true },
  filtered: { type: Array, required: true },
  selected: { type: Array, required: true },
  ready: Boolean,
  direct: Boolean,
  editable: Boolean,
  initialScope: String,
  guard: { type: Object, default: null }
})
const emit = defineEmits(['close', 'checked', 'fill'])
const dialog = ref(null)
const hidden = computed(() => {
  const visible = new Set(props.filtered.map(c => c.certNumber))
  return props.selected.filter(c => !visible.has(c.certNumber)).length
})
const scope = ref(props.initialScope || (props.selected.length && !hidden.value ? 'selected' : 'filtered'))
const numbers = computed(() => props[scope.value].map(c => c.certNumber))
const preview = shallowRef(null)
const rows = computed(() => preview.value?.rows || [])
const reviewGroups = computed(() => new Set(preview.value?.reviewGroups || []))
const groupsConfirmed = ref(false)
const reviewResults = computed(() => new Set(preview.value?.reviewResults?.map(item => item.certNumber) || []))
const resultsConfirmed = ref(false)
const pendingReview = computed(() => (reviewGroups.value.size > 0 && !groupsConfirmed.value) ||
  (reviewResults.value.size > 0 && !resultsConfirmed.value))
const missingName = computed(() => rows.value.filter(row => !row[1].trim()).length)
const missingWork = computed(() => rows.value.filter(row => !row[5].trim()))
const missingTeachers = computed(() => rows.value.filter(row => !row[6].trim()).length)
const emptyColumns = computed(() => columns.filter((_, i) => !rows.value.some(row => row[i].trim())))
const page = ref(1)
const pageSize = 8
const sampleFilter = ref('')
const sample = computed(() => {
  if (sampleFilter.value === 'missing') return missingWork.value
  if (sampleFilter.value === 'results') return rows.value.filter(row => reviewResults.value.has(row[0]))
  return rows.value
})
const visible = computed(() => sample.value.slice((page.value - 1) * pageSize, page.value * pageSize))
watch(preview, () => {
  groupsConfirmed.value = resultsConfirmed.value = false
  sampleFilter.value = ''
  page.value = 1
}, { flush: 'sync' })
watch(sampleFilter, () => { page.value = 1 })
const loading = ref(false)
const working = ref('')
const notice = ref('')
const result = ref(null)
const history = ref(null)
const canCheck = computed(() => props.ready && !!window.electronAPI?.printPressHistory)
const templateNote = computed(() => {
  const check = result.value?.templateCheck
  if (!check) return ''
  if (check.state === 'matched') {
    return (check.bound ? '此名单已绑定的模板中，字段匹配「' : '字段匹配「') + check.name + '」。请在批印坊中核对版式和样张。'
  }
  if (check.state === 'columns') return '候选模板缺少可打印列，请检查「' + check.missing.join('、') + '」的列名和打印开关。'
  if (check.state === 'noMatch') return '未找到字段匹配的候选模板，请在批印坊中选用或调整模板。'
  if (check.state === 'limited') return '已检查优先级最高的 3 个候选模板，请在批印坊中核对其他模板。'
  return '本次未能核实模板，请在批印坊中检查字段。'
})
const done = computed(() => ['imported', 'reused'].includes(result.value?.state))
const blocked = computed(() => loading.value || !!working.value || !rows.value.length || !!missingName.value)
const messages = {
  busy: '批印坊的资料库正被占用。可在批印坊中导入下方单表，或退出批印坊后重试。',
  unavailable: '未找到可用的批印坊。请下载单表后手动导入。',
  invalid: '请核对编号、姓名和字段长度。名单较大时请分批交接。',
  pending: '另一份名单正在交接，请稍后重试。',
  partial: '名单已导入，部分字段尚未核验。请在批印坊核对内容和打印列。',
  conflict: '批印坊内的同源名单与本次内容不一致或存在多份。已停止交接，请核对名单。',
  check: '无法确认导入结果。请先在批印坊核对名单，避免重复导入。',
  failed: '无法读取批印坊资料库。可下载单表手动导入。'
}
let revision = 0
async function review() {
  const requested = numbers.value
  const data = await post('/api/print/handoff', {
    sessionId: props.sessionId, certNumbers: requested, ...(props.guard ? { guard: props.guard } : {})
  })
  return checkedHandoff(data, requested)
}
async function refresh() {
  const id = ++revision
  result.value = preview.value = history.value = null
  notice.value = ''
  loading.value = true
  try {
    if (!numbers.value.length) throw new Error('当前范围没有证书，请改选范围或调整筛选。')
    if (numbers.value.length > 10000) throw new Error('每次最多交接 10,000 份，请缩小范围。')
    const data = await review()
    if (revision === id) preview.value = data
  } catch (err) {
    if (revision === id) notice.value = err.message
  } finally {
    if (revision === id) {
      loading.value = false
      emit('checked', !!preview.value && !blocked.value)
    }
  }
  // A retry, a corrected record or a scope change always requires a fresh user click.
  if (id === 1 && revision === id && !blocked.value && canSendDirect(props, scope.value, preview.value, hidden.value)) {
    await proceed('send')
  }
}

async function download(data, id) {
  const { utils, writeFile } = await import('xlsx')
  if (revision !== id) return
  const workbook = utils.book_new()
  const sheet = utils.aoa_to_sheet([columns, ...data.map(row => row.map(excelLiteral))])
  sheet['!cols'] = certificateWidths
  sheet['!autofilter'] = { ref: sheet['!ref'] }
  utils.book_append_sheet(workbook, sheet, '证书名单')
  const title = props.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60)
  writeFile(workbook, '批印坊-' + title + '-' + data.length + '份.xlsx')
  notice.value = '名单已下载。在批印坊中导入这张表，选择模板后预览。'
}

async function proceed(action) {
  if (blocked.value || (action !== 'history' && pendingReview.value)) return
  const id = revision
  working.value = action
  notice.value = ''
  history.value = null
  if (action !== 'history') result.value = null
  try {
    const latest = await review()
    if (id !== revision) return
    const resultsChanged = JSON.stringify(latest.reviewResults) !== JSON.stringify(preview.value.reviewResults)
    if (resultsChanged || JSON.stringify([latest.rows, latest.withdrawn, latest.reviewGroups]) !== JSON.stringify([rows.value, preview.value.withdrawn, preview.value.reviewGroups])) {
      result.value = null
      preview.value = latest
      notice.value = resultsChanged ? '现场复核信息有变化，已更新预览。请重新确认后继续。' : '核对期间台账有变化，已更新预览。请重新确认后继续。'
      return
    }
    if (action === 'download') {
      await download(latest.rows, id)
      return
    }
    const payload = { sessionId: props.sessionId, title: props.title, rows: latest.rows }
    if (action === 'history') {
      const status = await window.electronAPI.printPressHistory(payload)
      if (id === revision && status.state !== 'cancelled') history.value = status
      return
    }
    const response = await window.electronAPI.printPressHandoff(payload)
    if (id !== revision) return
    if (response.state === 'cancelled') {
      notice.value = '已取消交接。可继续核对名单或下载单表。'
      return
    }
    result.value = response
    if (response.history) history.value = response.history
    if (!done.value) notice.value = messages[response.state] || messages.check
  } catch (err) {
    if (id === revision) {
      if (action === 'history') history.value = { state: 'failed' }
      else notice.value = err.message || '交接失败，请重新核对。'
    }
  } finally {
    working.value = ''
  }
}
function close() {
  if (!working.value) emit('close')
}
watch(numbers, refresh, { immediate: true })
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => { ++revision; dialog.value?.close() })
</script>

<template>
  <dialog ref="dialog" class="press" aria-labelledby="press-title" @cancel.prevent="close" @drop.stop.prevent>
    <header>
      <div>
        <h3 id="press-title">批印坊名单</h3>
        <p>{{ title }}</p>
        <p v-if="guard">外部请求 · {{ guard.round || '全部证书阶段' }} · {{ guard.award || '全部奖项' }}</p>
      </div>
      <button aria-label="关闭批印坊名单" :disabled="!!working" @click="close">关闭</button>
    </header>
    <div v-if="done" class="success" role="status">
      <h4>{{ result.state === 'reused' ? '已复用相同名单' : '已导入批印坊' }}</h4>
      <p>{{ result.name }}</p>
      <p v-if="templateNote">{{ templateNote }}</p>
      <p v-else-if="result.template">字段匹配「{{ result.template }}」，可在批印坊中选用此模板。</p>
      <p>{{ result.opened ? '' : '请手动打开批印坊。' }}选择上面的名单和模板，预览样张后再打印。</p>
    </div>
    <template v-else>
      <div v-if="selected.length" class="scope">
        <label><input v-model="scope" type="radio" value="selected" :disabled="!!working">已勾选 {{ selected.length }} 份</label>
        <label><input v-model="scope" type="radio" value="filtered" :disabled="!!working">当前筛选 {{ filtered.length }} 份</label>
        <p v-if="hidden">勾选中有 {{ hidden }} 份在当前筛选范围外。</p>
      </div>
      <p v-else>当前筛选共 {{ filtered.length }} 份，包含所有分页。</p>
      <p v-if="loading" role="status">正在核对台账…</p>
      <template v-else-if="preview">
        <div class="counts">
          <strong>本次 {{ rows.length }} 份</strong>
          <span v-if="preview.withdrawn.length">已排除退赛 {{ preview.withdrawn.length }} 份</span>
          <label v-if="missingWork.length"><input v-model="sampleFilter" true-value="missing" false-value="" type="checkbox">仅查看 {{ missingWork.length }} 份缺作品名的证书</label>
          <span v-if="missingName" role="alert">请先补齐 {{ missingName }} 份姓名</span>
          <span v-if="missingTeachers">未填指导老师 {{ missingTeachers }} 份（选填）</span>
          <span v-if="!rows.length">当前范围没有可交接的证书。</span>
        </div>
        <div v-if="reviewResults.size" class="review">
          <p role="alert">有 {{ reviewResults.size }} 份证书与现场记录不一致或无法核实。请在「赛事现场 → 评奖与制证」核对成绩、名次和奖项。交接和下载均沿用台账内容。</p>
          <label><input v-model="sampleFilter" true-value="results" false-value="" type="checkbox">仅查看需复核的证书</label>
          <label><input v-model="resultsConfirmed" type="checkbox" :disabled="!!working">已核对 {{ reviewResults.size }} 份现场记录，确认沿用台账</label>
        </div>
        <div v-if="rows.length" class="mapping">
          <strong>{{ columns.length }} 个独立字段</strong>
          <span>组别、艺术类别和专业等级分列传递。请按列名绑定模板。</span>
          <p v-if="reviewGroups.size" role="alert">有 {{ reviewGroups.size }} 份旧证书无法核实原分组，已保留原文。请核对标记的组别再交接。</p>
          <label v-if="reviewGroups.size">
            <input v-model="groupsConfirmed" type="checkbox" :disabled="!!working">
            已核对 {{ reviewGroups.size }} 份旧组别，本次沿用原文
          </label>
          <p v-if="emptyColumns.length">本批「{{ emptyColumns.join('、') }}」整列为空，模板需要时请先补录。</p>
        </div>
        <div v-if="rows.length" class="samples" tabindex="0" aria-label="按列核对交接内容">
          <table>
            <caption>{{ sampleFilter ? '仅筛选预览，交接范围不变' : '名单预览' }}</caption>
            <thead><tr><th v-for="label in columns" :key="label">{{ label }}</th></tr></thead>
            <tbody><tr v-for="row in visible" :key="row[0]" :class="{ affected: reviewResults.has(row[0]) }"
              :title="reviewResults.has(row[0]) ? '需复核现场记录' : undefined">
              <td v-for="(cell, i) in row" :key="i">
                <template v-if="certificateKeys[i] === 'groupName' && reviewGroups.has(row[0])">
                  {{ cell }} <button v-if="editable && !guard" :disabled="!!working" class="fix"
                    :aria-label="'核对 ' + row[0] + ' 的组别'" @click="emit('fill', { number: row[0], column: 'groupName', scope })">核对</button>
                  <small v-else>待核对</small>
                </template>
                <button v-else-if="editable && !guard && corrections.has(certificateKeys[i]) && !cell.trim()"
                  :disabled="!!working" :aria-label="'补录 ' + row[0] + ' 的' + columns[i]"
                  class="fix" @click="emit('fill', { number: row[0], column: certificateKeys[i], scope })">补录</button>
                <template v-else>{{ cell || '—' }}</template>
              </td>
            </tr></tbody>
          </table>
        </div>
        <PageStrip v-if="sample.length > pageSize" v-model:page="page" :count="sample.length" :size="pageSize" />
        <p v-if="ready">仅交接表中所列字段。相同名单会复用，模板和打印设置在批印坊中管理。</p>
        <p v-else>下载单表后，在批印坊中导入并选择模板。桌面版检测到本机批印坊后可直接交接。</p>
      </template>
      <div v-if="notice" class="notice" role="status">
        {{ notice }} <span v-if="result?.name">{{ result.name }}</span>
      </div>
      <footer>
        <button v-if="!preview && !loading" @click="refresh">重新核对</button>
        <button :class="{ primary: !ready }" :disabled="blocked || pendingReview" @click="proceed('download')">{{ working === 'download' ? '准备中…' : '下载 Excel 单表' }}</button>
        <button v-if="ready" class="primary" :disabled="blocked || pendingReview || ['partial', 'check', 'conflict'].includes(result?.state)" @click="proceed('send')">
          {{ working === 'send' ? '正在交接…' : '交接并打开批印坊' }}
        </button>
      </footer>
    </template>
    <section v-if="canCheck && preview" class="history">
      <button :disabled="blocked" @click="proceed('history')">{{ working === 'history' ? '正在查询…' : '核对批印坊进度' }}</button>
      <PrintPressProgress v-if="history" :history="history" />
    </section>
    <p class="footnote">仅交接名单。请在批印坊核对样张后手动打印。</p>
  </dialog>
</template>

<style scoped>
.history { margin:14px 0; padding-top:12px; border-top:1px solid var(--border); }
.press { margin: auto; width: min(1260px, 95vw); box-sizing: border-box; max-height: 90dvh; padding: clamp(16px, 3vw, 28px); border-radius: 16px; background: var(--bg-primary); color: var(--text-primary); border: 1px solid var(--border); box-shadow: 0 20px 64px #14233838; font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
.press::backdrop { background: rgb(13 22 38 / 46%); }
header, footer, .scope, .counts { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 18px; }
header { justify-content: space-between; margin-bottom: 16px; }
h3, h4, p { margin: 0; }
h3 { font-size: 20px; }
h4 { font-size: 17px; margin-bottom: 8px; }
p, caption { color: var(--text-secondary); }
label { display: inline-flex; gap: 7px; align-items: center; cursor: pointer; }
.counts, .success, .notice { padding: 12px 16px; margin: 14px 0; background: var(--bg-secondary); border-radius: 10px; }
.strip { display: flex; justify-content: end; align-items: center; gap: 12px; margin: 12px 0; }
.counts strong { font-size: 16px; }
.review { margin: 12px 0; padding: 12px 16px; border-left: 3px solid var(--warning, #c68215); background: var(--bg-secondary); border-radius: 8px; }
.review label { margin: 5px 18px 0 0; }
.samples tr.affected td:first-child { border-left: 3px solid var(--warning, #c68215); font-weight: 600; }
.mapping { display:flex; flex-wrap:wrap; align-items:baseline; gap:4px 12px; margin-bottom:8px; }
.mapping strong { color:var(--accent); }
.mapping p { flex-basis:100%; font-size:13px; }
.samples { overflow:auto; max-height:42vh; margin-bottom:12px; border:1px solid var(--border); border-radius:10px; }
.samples th { position:sticky; top:0; z-index:1; background:var(--bg-secondary); }
.samples :is(th,td):first-child { position:sticky; left:0; background:var(--bg-primary); box-shadow:1px 0 var(--border); }
.samples th:first-child { z-index:2; background:var(--bg-secondary); }
.samples td { white-space:pre-wrap; }
.samples caption { font-size:12px; }
.samples tr:hover td { background:var(--bg-secondary); }
@media (max-width: 600px) { .samples :is(th,td):first-child { position:static; } }
table { width: 100%; font-size: 13px; border-collapse: collapse; }
th, td, caption { padding: 7px; text-align: left; }
td, th { border-bottom: 1px solid var(--border); min-width: 5em; max-width: 14em; }
th { white-space: nowrap; }
td:first-child { min-width: 9em; }
footer { justify-content: flex-end; margin: 20px 0 8px; gap: 10px; }
button { font: inherit; padding: 7px 14px; border-radius: 8px; border: 1px solid var(--border); color: inherit; background: var(--bg-primary); cursor: pointer; }
.fix { padding: 2px 8px; color: var(--accent); background: var(--accent-light); border-color: transparent; }
.primary { background: var(--accent); border-color: transparent; color: var(--text-inverse); }
button:disabled { opacity: .55; cursor: not-allowed; }
button:enabled:hover { filter: brightness(.94); }
.footnote { font-size: 12px; text-align: right; }
</style>
