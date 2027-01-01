<template>
  <div class="delivery desk-page">
    <PageHeader title="证书交付">
      <template #actions>
        <RouterLink class="btn-secondary" :to="{ path: '/certificates', query: { sessionId: batch?.count ? batch.id : undefined, projectId: projectId || undefined } }"><WorkspaceIcon name="back" :size="16" />返回证书管理</RouterLink>
        <button class="btn-secondary" :disabled="loading || saving || scanning" @click="refresh"><WorkspaceIcon name="refresh" :size="16" />刷新</button>
        <button class="btn-secondary" :disabled="!batch || locked || !!error" @click="download"><WorkspaceIcon name="download" :size="16" />{{ projectId ? '导出本项目清单' : '导出本批清单' }}</button>
      </template>
    </PageHeader>
    <p v-if="projectId" class="dl-line dl-scope">
      <strong>仅当前项目 · {{ report?.projectName || projectId }}</strong>
      <span v-if="report?.mixedOrders" class="dl-warning">{{ report.mixedOrders }} 单跨项目或涉及已移除证书，请到完整批次核对和签收。</span>
      <RouterLink v-if="batch" :to="{ path: '/delivery', query: { sessionId: batch.id, pending: route.query.pending } }">查看完整批次</RouterLink>
    </p>
    <p v-if="error" role="alert" class="dl-warning">{{ error }} 请刷新后核对。</p>
    <section v-if="interrupted" class="dl-review" role="alert">
      <strong>{{ interrupted.org }} · 打包操作中断</strong>
      <p>{{ interrupted.message }}</p>
      <template v-if="recovery">
        <p v-if="recovery.done.length">台账已符合，无需重复操作 · {{ recovery.done.join('、') }}</p>
        <p v-if="recovery.retry.length">未保存 · {{ recovery.retry.map(i => i.code).join('、') }}</p>
        <template v-if="recovery.issues.length">
          <strong class="dl-warning">请单独核对以下 {{ recovery.issues.length }} 项，不会自动重试</strong>
          <ul><li v-for="(issue, index) in recovery.issues" :key="index">{{ issue.code }} · {{ issue.reason }}</li></ul>
        </template>
        <button v-if="recovery.retry.length && report.editable" class="btn-primary" :disabled="scanning" @click="resumeScans">
          仅重试未保存的 {{ recovery.retry.length }} 份
        </button>
      </template>
      <p v-else>待核对 · {{ interrupted.items.concat(interrupted.issues).map(i => i.code).join('、') }}</p>
      <button class="btn-secondary" :disabled="loading || scanning" @click="dismissScans(true)">{{ recovery && !recovery.retry.length ? '已核对' : '结束本次打包' }}</button>
    </section>
    <p v-if="loading" role="status">正在加载本批证书和交付记录…</p>
    <template v-else-if="report">
      <div v-if="report.sessions.length" class="dl-box dl-summary">
        <div class="dl-line">
          <label>证书批次
            <select aria-label="证书批次" :value="batch?.id || ''" :disabled="locked" @change="chooseBatch">
              <option v-if="!batch" value="" disabled>原批次不存在，请重新选择</option>
              <option v-for="s in report.sessions" :key="s.id" :value="s.id">
                {{ s.name }} · {{ s.count }} 份{{ s.pending ? ' · ' + s.pending + ' 单待签收' : '' }}
              </option>
            </select>
          </label>
          <span v-if="!report.editable" class="dl-muted">只读</span>
          <small class="dl-spacer">每单保存交付时的明细。快递签收需手动登记。</small>
        </div>
        <template v-if="batch">
          <div class="dl-stats">
            <div>待打包<b>{{ board.total.waiting }}</b></div>
            <div>已打包待交付<b>{{ board.total.ready }}</b></div>
            <div>待签收<b>{{ batch.pending }} <small>单</small></b></div>
            <div>已签收或自取<b>{{ received }} <small>份</small></b></div>
            <div>缺收件机构<b>{{ board.total.missing }}</b></div>
            <div>退赛<b>{{ board.total.withdrawn }}</b></div>
          </div>
          <div class="dl-progress" aria-hidden="true">
            <span :style="{ width: percent(board.total.delivered) }"></span>
            <span :style="{ width: percent(board.total.ready) }"></span>
          </div>
        </template>
      </div>
      <p v-else class="dl-empty">暂无证书。请先在证书管理中导入台账，或从赛事现场生成证书。</p>
      <template v-if="batch">
        <nav class="dl-tabs" aria-label="交付流程">
          <button :aria-pressed="!history" :disabled="locked" @click="switchTab(false)">按机构打包</button>
          <button :aria-pressed="history" :disabled="locked" @click="switchTab(true)">交付记录（{{ report.deliveries.length }}）</button>
          <span v-if="changed" class="dl-warning">{{ changed }} 单与当前台账不一致，请查看交付明细</span>
        </nav>
        <DeliveryHistory v-if="history" :records="report.deliveries" :editable="report.editable"
          v-model:status="recordStatus" :disabled="locked || !!error" @update="updateRecord" />
        <PackingPanel v-else-if="batch.count" ref="packing" :board="board" :session-id="batch.id" :project-id="projectId" :editable="report.editable"
          :task="task" :interrupted-org="interrupted?.org"
          :disabled="saving || !!error || !!interrupted" @busy="setScanning" @dirty="setDirty" @interrupted="handleInterruption" @dispatch="dispatch" />
        <p v-else class="dl-empty">此批次的证书已移除，仍可查看交付记录和原始清单。</p>
      </template>
    </template>
  </div>
</template>

<script setup>
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import DeliveryHistory from '../components/delivery/DeliveryHistory.vue'
import PackingPanel from '../components/delivery/PackingPanel.vue'
import { packingBoard, packingTask, exportDelivery, reconcileScans } from '../utils/delivery.js'
import { get, post } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'
import '../components/delivery/delivery.css'

const route = useRoute()
const router = useRouter()
const { confirm } = useConfirmDialog()
const toast = useToast()
const finishTask = inject('finishProjectTask', () => {})
const task = ref('')
const projectId = computed(() => String(route.query.projectId || ''))
const scope = () => projectId.value ? { projectId: projectId.value } : {}
const report = shallowRef(null)
const board = ref(null)
const error = ref('')
const loading = ref(false)
const saving = ref(false)
const scanning = ref(false)
const dirty = ref(false)
const recordStatus = ref('')
const history = ref(false)
const packing = ref(null)
const interrupted = shallowRef(null)
const locked = computed(() => saving.value || scanning.value || loading.value || !!interrupted.value)
const batch = computed(() => report.value?.sessions.find(s => s.id === report.value.sessionId))
const recovery = computed(() => interrupted.value && batch.value?.id === interrupted.value.sessionId
  ? reconcileScans(board.value, interrupted.value) : null)
const received = computed(() => report.value.deliveries.reduce((n, r) => n + (r.status === 'received' ? r.manifest.length : 0), 0))
const changed = computed(() => report.value.deliveries.filter(r => r.manifest.some(c => c.changed)).length)
const percent = n => n * 100 / (batch.value.count || 1) + '%'
const setScanning = value => { scanning.value = value }
const setDirty = value => { dirty.value = value }
const failed = message => { error.value = message }
const auth = getAuthSession()
let alive = true
let generation = 0
const current = () => alive && auth === getAuthSession()

async function load(id, showHistory, filter = '') {
  const request = ++generation
  loading.value = true
  dirty.value = false
  error.value = ''
  report.value = null
  try {
    task.value = packingTask(route.query)
    const result = await get('/api/data/delivery?' + new URLSearchParams({ sessionId: id || '', ...scope() }))
    if (!current() || request !== generation) return
    report.value = result
    board.value = packingBoard(result.certificates)
    history.value = showHistory || !result.certificates.length
    recordStatus.value = filter
    return true
  } catch (e) { if (request === generation) failed(e.message) }
  finally { if (request === generation) loading.value = false }
}
function handleInterruption(info) {
  interrupted.value = { ...info, issues: interrupted.value?.issues || [] }
  load(info.sessionId, false)
}
function resumeScans() {
  if (scanning.value || !packing.value || !recovery.value?.retry.length || !report.value.editable || !current()) return
  const { retry, issues } = recovery.value
  const name = interrupted.value.org
  // Keep exceptions visible until acknowledged, even if another response is lost during retry.
  interrupted.value = issues.length ? { ...interrupted.value, items: [], issues, message: '仍有证书需要单独核对。' } : null
  packing.value.resume(name, retry)
}
async function dismissScans(acknowledged = false) {
  if (!recovery.value || recovery.value.retry.length || (!acknowledged && recovery.value.issues.length)) {
    if (!await confirm({ title: '结束本次打包', message: '放弃待核对的队列，已保存的打包状态保持不变。', confirmText: '放弃队列' })) return
  }
  interrupted.value = null
}
async function mayLeave() {
  if (saving.value || scanning.value) return false
  if (interrupted.value) {
    await dismissScans()
    return !interrupted.value
  }
  if (!dirty.value) return true
  return confirm({ title: '交付信息尚未登记', message: '离开会丢弃已填的交付信息，已保存的打包进度不受影响。', confirmText: '丢弃填写' })
}
async function switchTab(value) {
  if (history.value === value || !await mayLeave()) return
  dirty.value = false
  recordStatus.value = ''
  history.value = value
}
async function refresh() {
  if (interrupted.value) return load(interrupted.value.sessionId, false)
  if (await mayLeave()) await load(batch.value?.id || route.query.sessionId, history.value, recordStatus.value)
}
async function chooseBatch(event) {
  const select = event.target
  const query = { sessionId: select.value, ...scope() }
  if (history.value) query.history = '1'
  if (await router.replace({ path: '/delivery', query })) select.value = batch.value?.id || ''
}
async function commit(payload, options, success) {
  if (locked.value || error.value || !report.value.editable) return
  saving.value = true
  const id = batch.value.id
  const dispatchTask = payload.action === 'dispatch' && task.value === 'ready'
  const receiveTask = payload.action === 'receive' && route.query.pending === '1'
  try {
    if (!await confirm(options) || !current()) return
    await post('/api/data/delivery', { ...payload, sessionId: id, ...scope() })
    if (!current()) return
    toast.success(success)
    if (!await load(id, !dispatchTask, payload.action === 'dispatch' ? '' : recordStatus.value)) return
  } catch (e) { failed(e.message) }
  finally { saving.value = false }
  if (!current() || locked.value || dirty.value || error.value || batch.value?.id !== id) return
  if ((dispatchTask && !board.value.total.ready) || (receiveTask && !batch.value.pending)) finishTask()
}
function dispatch(data) {
  const method = data.method === 'courier' ? data.carrier + ' · ' + data.tracking : data.contact + ' 现场领取'
  const remaining = board.value.groups.get(data.receivingOrg).waiting
  const text = data.receivingOrg + '，共 ' + Object.keys(data.versions).length + ' 份，' + method + '。' +
    (remaining ? '此机构还有 ' + remaining + ' 份未打包，本次不交付。' : '')
  const count = Object.keys(data.reviewedResults).length
  const message = text + (count ? '其中 ' + count + ' 份制证后有变化，已核对并按原证交付。' : '')
  return commit({ ...data, action: 'dispatch' }, { title: '核对交付清单', type: count ? 'warning' : 'info', message, confirmText: '确认交付' }, '已保存交付记录')
}
function updateRecord(record, action) {
  const receive = action === 'receive'
  const message = record.receivingOrg + ' · ' + record.manifest.length + ' 份 · ' + (record.tracking || record.contact) +
    (receive ? '。请确认收件方已收到。' : '。仅用于纠正误登记。原单留档，解除重复交付限制。此操作不会拦截实际快递。')
  return commit({ action, id: record.id, revision: record.revision }, {
    type: receive ? 'info' : 'danger', title: receive ? '登记快递签收' : '作废交付单', message, confirmText: receive ? '确认签收' : '确认作废'
  }, receive ? '已登记签收' : '已作废，原记录保留')
}
async function download() {
  try { await exportDelivery(batch.value, report.value.certificates, report.value.deliveries) }
  catch (e) { toast.error('导出失败，' + e.message) }
}
function warnOnClose(event) {
  if (dirty.value || saving.value || scanning.value || interrupted.value) { event.preventDefault(); event.returnValue = '' }
}
function loadRoute() {
  const only = route.query.pending === '1'
  return load(route.query.sessionId, only || route.query.history === '1', only ? 'sent' : '')
}
onBeforeRouteLeave(mayLeave)
onBeforeRouteUpdate(mayLeave)
onMounted(() => { window.addEventListener('beforeunload', warnOnClose); loadRoute() })
onBeforeUnmount(() => { alive = false; window.removeEventListener('beforeunload', warnOnClose) })
watch(() => route.fullPath, () => { if (route.name === 'Delivery') loadRoute() })
</script>

<style scoped>
.dl-scope { padding:12px 16px; background:var(--accent-light); border-radius:10px; margin:10px 0; }
</style>
