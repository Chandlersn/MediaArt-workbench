<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { get, post } from '../services/http.js'
import { getAuthSession, isLoggedIn } from '../utils/auth-constants.js'
import {
  matchesToolScope,
  publicToolResult,
  toolLabel,
  toolRequest,
  validateTool
} from '../utils/externalTools.js'
import { entryToolLabel, validEntryTool } from '../utils/entryTools.js'
import { prepareTool } from '../services/entryProposals.js'
import PrintPressHandoff from './PrintPressHandoff.vue'
import ExternalEntryReview from './ExternalEntryReview.vue'

const proposal = shallowRef(null)
const props = defineProps({ enabled: Boolean })
const bridge = window.electronAPI
const grants = new Map()
const sharing = ref(0)
const consent = ref(null)
const request = shallowRef(null)
const review = shallowRef(null)
const requestedAction = computed(
  () => entryToolLabel(request.value?.name) || toolLabel(request.value?.name)
)
const current = getAuthSession()
let active = true
let unsubscribe, timer
const enabled = () => active && props.enabled && isLoggedIn() && current === getAuthSession()
const fail = (code, message) => ({ success: false, code, message })
const login = () => fail('LOGIN_REQUIRED', '请在桌面工作台登录后重试，勿向对话发送账号密码。')
const recheck = () =>
  fail('RECHECK_REQUIRED', '请先在同一连接使用完全相同的条件重新检查证书，并确认名单可以核对。')
const busy = () => fail('BUSY', '工作台有待确认的请求，请先处理后再试。')
const scopeKey = args => JSON.stringify([args.projectId, args.sessionId, args.award, args.round])
function decide(allow) {
  const pending = request.value
  if (!pending) return
  request.value = null
  consent.value?.close()
  clearTimeout(pending.timeout)
  pending.resolve(allow)
}
function ask(entry) {
  return new Promise(resolve => {
    request.value = { ...entry, resolve, timeout: setTimeout(() => decide(false), 35000) }
    consent.value.showModal()
    bridge.focusExternalTool(entry.id)
  })
}
function clearProposal() {
  if (proposal.value?.job.status === 'pending') proposal.value.job.status = 'expired'
  proposal.value = null
}
function revoke(connection) {
  if (proposal.value?.connection === connection) clearProposal()
  if (request.value?.connection === connection) decide(false)
  grants.delete(connection)
  sharing.value = grants.size
}
function stop() {
  clearProposal()
  decide(false)
  grants.clear()
  sharing.value = 0
}
function closeReview() {
  review.value?.resolve(false)
  review.value = null
}
function expire() {
  if (proposal.value?.job.status === 'pending' && Date.now() >= proposal.value.job.expires)
    clearProposal()
  for (const [connection, grant] of grants) {
    if (Date.now() >= grant.expires) revoke(connection)
  }
}
watch(
  () => props.enabled,
  value => {
    if (!value) {
      stop()
      closeReview()
    }
  }
)

async function run(entry) {
  const { name, args, connection } = entry
  const libraryTool = !!entryToolLabel(name)
  if (libraryTool ? !validEntryTool(name, args) : !validateTool(name, args))
    return fail('INVALID_ARGUMENTS', '请按工具定义填写参数。')
  if (!enabled()) return login()
  expire()
  if (!grants.has(connection)) {
    if (request.value || document.querySelector('dialog[open]')) return busy()
    if (!(await ask(entry)))
      return fail('ACCESS_DENIED', '桌面授权未通过或已超时。请等待用户指示。')
    if (!enabled()) return login()
    grants.set(connection, { expires: Date.now() + 15 * 60000, checked: null })
    sharing.value = grants.size
  }
  const grant = grants.get(connection)
  const valid = () => enabled() && grant === grants.get(connection) && Date.now() < grant.expires
  if (libraryTool) {
    const answer = await prepareTool(name, args, grant, valid, draft => {
      if (
        !valid() ||
        proposal.value ||
        review.value ||
        request.value ||
        document.querySelector('dialog[open], .modal-overlay, [aria-modal="true"]')
      )
        return false
      proposal.value = { ...draft, connection }
      bridge.focusExternalTool(entry.id)
      return true
    })
    return valid() ? answer : login()
  }
  const opens = name === 'mediaart_open_review'
  const checks = name === 'mediaart_check_certificates'
  if (checks) grant.checked = null
  const proof = grant.checked
  if (opens) {
    if (!proof || proof.scope !== scopeKey(args) || proof.expires <= Date.now()) return recheck()
    if (proposal.value || review.value || document.querySelector('dialog[open]')) return busy()
    grant.checked = null
  }
  const { path, body } = toolRequest(name, args)
  const data = body ? await post(path, body) : await get(path)
  if (!valid()) return login()
  if (!matchesToolScope(name, args, data)) {
    return fail('SCOPE_CHANGED', '项目或赛段不可用，请重新查询并确认范围。')
  }
  const result = publicToolResult(name, data)
  if (checks && result.canReview && data.revision) {
    grant.checked = {
      scope: scopeKey(args),
      revision: data.revision,
      expires: Date.now() + 5 * 60000
    }
  }
  if (!opens) return result
  if (
    !result.canReview ||
    proof.revision !== data.revision ||
    !Array.isArray(data.certNumbers) ||
    data.certNumbers.length !== result.total
  )
    return recheck()
  const ready = !!(await bridge.printPressStatus().catch(() => null))?.available
  if (!valid()) return login()
  if (proposal.value || review.value || document.querySelector('dialog[open]')) return busy()
  // Show a separate dialog, leaving any unsaved form and current filters untouched.
  const checked = new Promise(resolve => {
    review.value = {
      sessionId: args.sessionId,
      title: data.batchName || '证书',
      ready,
      resolve,
      guard: { ...args, revision: data.revision },
      filtered: data.certNumbers.map(certNumber => ({ certNumber }))
    }
  })
  await nextTick()
  if (!(await checked) || !valid()) return recheck()
  return {
    ...result,
    reviewOpened: true,
    printPressAvailable: ready,
    sent: false,
    printed: false,
    message: '已在工作台打开核对页。等待用户确认交接和打印，尚未发送或打印。'
  }
}

onMounted(() => {
  unsubscribe = bridge.onExternalTool(async entry => {
    if (entry.closed) {
      revoke(entry.connection)
      return
    }
    let result
    try {
      result = await run(entry)
    } catch {
      result = enabled()
        ? fail('UNAVAILABLE', '请核对项目、批次、账号权限和本机服务后重试。')
        : login()
    }
    bridge.replyExternalTool(entry.id, result)
  })
  timer = setInterval(expire, 10000)
})
onBeforeUnmount(() => {
  active = false
  unsubscribe?.()
  clearInterval(timer)
  stop()
  closeReview()
})
</script>

<template>
  <dialog
    ref="consent"
    class="consent"
    aria-labelledby="consent-title"
    @cancel.prevent="decide(false)"
  >
    <h3 id="consent-title">允许本机外部工具访问工作台？</h3>
    <p>
      本次请求为「{{ requestedAction }}」。请仅在你刚刚向 Codex、WorkBuddy 等客户端发起请求时允许。
    </p>
    <p>
      本连接可在 15
      分钟内读取项目和批次名称、奖项、待办和报名与现场风险统计，核对本地资料缺件数量，并打开证书核对页。客户端可能将结果发给其模型服务。工作台不会提供选手明细、财务金额或登录凭证。
    </p>
    <p>
      还可读取业务资料库名称、字段、选项并提议新增资料。助手看不到已存正文、草稿和文件路径。收录、另存归档、交接和打印都需要你在本机确认。可随时结束共享。
    </p>
    <div>
      <button autofocus @click="decide(false)">拒绝</button>
      <button class="allow" @click="decide(true)">允许此连接 15 分钟</button>
    </div>
  </dialog>
  <button v-if="sharing" class="sharing" @click="stop">外部连接 {{ sharing }} · 结束共享</button>
  <ExternalEntryReview v-if="proposal" :proposal="proposal" @close="clearProposal" @stop="stop" />
  <PrintPressHandoff
    v-if="review"
    :session-id="review.sessionId"
    :title="review.title"
    :guard="review.guard"
    :filtered="review.filtered"
    :selected="[]"
    :ready="review.ready"
    @checked="review.resolve"
    @close="closeReview"
  />
</template>

<style scoped>
.consent {
  margin: auto;
  width: min(480px, 92vw);
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--bg-primary);
  color: var(--text-primary);
}
.consent::backdrop {
  background: #121c3180;
}
.consent h3 {
  margin: 0;
  font-size: 18px;
}
.consent p {
  margin: 14px 0;
  line-height: 1.7;
  font-size: 14px;
  color: var(--text-secondary);
}
.consent div {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}
button {
  border: 1px solid var(--border);
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 14px;
  border-radius: 8px;
  padding: 8px 12px;
  cursor: pointer;
}
.allow {
  color: var(--text-inverse);
  background: var(--accent);
}
.sharing {
  position: fixed;
  z-index: 500;
  bottom: 12px;
  right: 20px;
  border-radius: 18px;
  box-shadow: 0 2px 18px #14233824;
  font-size: 12px;
}
.sharing:hover {
  border-color: currentColor;
}
</style>
