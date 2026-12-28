<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import PageStrip from './intake/PageStrip.vue'
import { post } from '../services/http.js'

const props = defineProps({
  sessionId: { type: String, required: true },
  title: { type: String, required: true },
  filtered: { type: Array, required: true },
  selected: { type: Array, required: true },
  ready: Boolean,
  guard: { type: Object, default: null }
})
const emit = defineEmits(['close', 'checked'])
const columns = ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构']
const dialog = ref(null)
const hidden = computed(() => {
  const visible = new Set(props.filtered.map(c => c.certNumber))
  return props.selected.filter(c => !visible.has(c.certNumber)).length
})
const scope = ref(props.selected.length && !hidden.value ? 'selected' : 'filtered')
const numbers = computed(() => props[scope.value].map(c => c.certNumber))
const preview = shallowRef(null)
const rows = computed(() => preview.value?.rows || [])
const missingName = computed(() => rows.value.filter(row => !row[1].trim()).length)
const missingWork = computed(() => rows.value.filter(row => !row[5].trim()))
const page = ref(1)
const pageSize = 8
const showMissing = ref(false)
const sample = computed(() => showMissing.value ? missingWork.value : rows.value)
const visible = computed(() => sample.value.slice((page.value - 1) * pageSize, page.value * pageSize))
watch(preview, () => { showMissing.value = false; page.value = 1 })
watch(showMissing, () => { page.value = 1 })
const loading = ref(false)
const working = ref('')
const notice = ref('')
const result = ref(null)
const history = ref(null)
const canCheck = computed(() => props.ready && !!window.electronAPI?.printPressHistory)
function describe(job) {
  const mode = { pdf: 'PDF 导出', images: '图片导出', print: job.trial ? '试打' : '打印' }[job.mode]
  const status = { failed: '失败', canceled: '已取消', ok: job.mode === 'print' ? '已提交' : '完成' }[job.status]
  return mode + status + ' · ' + (job.partial ? '部分名单 · ' : '') + job.recordCount + ' 条'
}
const historyNote = {
  absent: '未找到相同的交接名单。手动导入或名单变更后可能无法匹配。',
  conflict: '同源名单不唯一、内容发生变化或记录冲突，请在批印坊核实。',
  busy: '批印坊资料库正被占用，请关闭批印坊后重试。',
  pending: '另一次核对或交接正在进行，请稍后重试。'
}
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
const review = () => post('/api/print/handoff', {
  sessionId: props.sessionId, certNumbers: numbers.value, ...(props.guard ? { guard: props.guard } : {})
})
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
}

async function download(data, id) {
  const { utils, writeFile } = await import('xlsx')
  if (revision !== id) return
  const workbook = utils.book_new()
  const sheet = utils.aoa_to_sheet([columns, ...data])
  sheet['!cols'] = [24, 16, 18, 14, 16, 34, 20, 34].map(wch => ({ wch }))
  sheet['!autofilter'] = { ref: sheet['!ref'] }
  utils.book_append_sheet(workbook, sheet, '证书名单')
  const title = props.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60)
  writeFile(workbook, '批印坊-' + title + '-' + data.length + '份.xlsx')
  notice.value = '名单已下载。在批印坊中导入这张表，选择模板后预览。'
}

async function proceed(action) {
  if (blocked.value) return
  const id = revision
  working.value = action
  notice.value = ''
  history.value = null
  if (action !== 'history') result.value = null
  try {
    const latest = await review()
    if (id !== revision) return
    if (JSON.stringify([latest.rows, latest.withdrawn]) !== JSON.stringify([rows.value, preview.value.withdrawn])) {
      result.value = null
      preview.value = latest
      notice.value = '核对期间台账有变化，已更新预览。请重新确认后继续。'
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
    if (id !== revision || response.state === 'cancelled') return
    result.value = response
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
      <p v-if="result.template">字段匹配「{{ result.template }}」，可在批印坊中选用此模板。</p>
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
          <label v-if="missingWork.length"><input v-model="showMissing" type="checkbox">仅查看 {{ missingWork.length }} 份缺作品名的证书</label>
          <span v-if="missingName" role="alert">请先补齐 {{ missingName }} 份姓名</span>
        </div>
        <div v-if="rows.length" class="samples">
          <table>
            <caption>{{ showMissing ? '仅筛选预览，交接范围不变' : '名单预览' }}</caption>
            <thead><tr><th v-for="label in columns" :key="label">{{ label }}</th></tr></thead>
            <tbody><tr v-for="row in visible" :key="row[0]">
              <td v-for="(cell, i) in row" :key="i">{{ cell || '—' }}</td>
            </tr></tbody>
          </table>
        </div>
        <PageStrip v-if="sample.length > pageSize" v-model:page="page" :count="sample.length" :size="pageSize" />
        <p v-if="ready">仅交接表中 8 列。相同名单会复用，模板和打印设置在批印坊中管理。</p>
        <p v-else>下载单表后，在批印坊中导入并选择模板。桌面版检测到本机批印坊后可直接交接。</p>
      </template>
      <div v-if="notice" class="notice" role="status">
        {{ notice }} <span v-if="result?.name">{{ result.name }}</span>
      </div>
      <footer>
        <button v-if="!preview && !loading" @click="refresh">重新核对</button>
        <button :class="{ primary: !ready }" :disabled="blocked" @click="proceed('download')">{{ working === 'download' ? '准备中…' : '下载 Excel 单表' }}</button>
        <button v-if="ready" class="primary" :disabled="blocked || ['partial', 'check', 'conflict'].includes(result?.state)" @click="proceed('send')">
          {{ working === 'send' ? '正在交接…' : '交接并打开批印坊' }}
        </button>
      </footer>
    </template>
    <section v-if="canCheck && preview" class="history">
      <button :disabled="blocked" @click="proceed('history')">{{ working === 'history' ? '正在查询…' : '核对批印坊进度' }}</button>
      <div v-if="history" role="status">
        <template v-if="history.state === 'history'">
          <p>{{ history.total ? '同一名单有 ' + history.total + ' 条可识别记录，最多展示最近 5 条。' : '名单已匹配，暂无可识别的任务记录。' }}</p>
          <p v-if="history.unknown">另有 {{ history.unknown }} 条记录范围或格式不明，请到批印坊核对。</p>
          <p v-for="(job, i) in history.recent" :key="i">{{ new Date(job.createdAt).toLocaleString('zh-CN') }} · {{ describe(job) }}</p>
          <p>记录反映当时的操作。试打、导出和提交打印均无法证明实际出纸，交付状态保持不变。</p>
        </template>
        <p v-else>{{ historyNote[history.state] || '未能核对进度，请确认本机批印坊和当前名单后重试。' }}</p>
      </div>
    </section>
    <p class="footnote">不会自动打印，也不会生成工作台打印记录。</p>
  </dialog>
</template>

<style scoped>
.history { margin:14px 0; padding-top:12px; border-top:1px solid var(--border); }
.history div { margin-top:8px; }
.press { margin: auto; width: min(880px, 95vw); max-height: 90dvh; padding: clamp(16px, 3vw, 28px); border-radius: 16px; background: var(--bg-primary); color: var(--text-primary); border: 1px solid var(--border); box-shadow: 0 20px 64px #14233838; font-size: 14px; line-height: 1.65; overflow-wrap: anywhere; }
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
.samples { overflow-x: auto; margin-bottom: 12px; }
table { width: 100%; font-size: 13px; border-collapse: collapse; }
th, td, caption { padding: 7px; text-align: left; }
td, th { border-bottom: 1px solid var(--border); min-width: 5em; max-width: 14em; }
th { white-space: nowrap; }
td:first-child { min-width: 9em; }
footer { justify-content: flex-end; margin: 20px 0 8px; gap: 10px; }
button { font: inherit; padding: 7px 14px; border-radius: 8px; border: 1px solid var(--border); color: inherit; background: var(--bg-primary); cursor: pointer; }
.primary { background: var(--cinnabar, #b0392b); border-color: transparent; color: white; }
button:disabled { opacity: .55; cursor: not-allowed; }
button:enabled:hover { filter: brightness(.94); }
.footnote { font-size: 12px; text-align: right; }
</style>
