<template>
  <div class="dl-layout">
    <aside class="dl-box dl-side">
      <h3>收件机构 <small>{{ names.length }} 组</small></h3>
      <input v-model.trim="orgQuery" type="search" placeholder="查找机构" aria-label="查找机构">
      <div class="dl-groups">
        <button v-for="name in names" :key="name" :aria-pressed="org === name" :disabled="locked || reviewing" @click="choose(name)">
          <strong>{{ name || '缺收件机构' }}</strong>
          <small v-if="name">{{ board.groups.get(name).ready }} 已打包 · {{ board.groups.get(name).waiting }} 待打包</small>
          <small v-else>请到证书管理补录</small>
        </button>
        <p v-if="!names.length" class="dl-muted">未找到该机构</p>
      </div>
    </aside>
    <section class="dl-box">
      <div class="dl-line">
        <h3>{{ org || '缺收件机构' }}</h3>
        <small>{{ group.rows.length }} 份 · 已交付 {{ group.delivered }} 份</small>
        <button v-if="editable && org && !reviewing" class="btn-primary dl-spacer" :disabled="locked || !group.ready"
          @click="reviewing = true">登记交付 · {{ group.ready }} 份</button>
      </div>
      <template v-if="reviewing">
        <p class="dl-muted">本单包含此机构全部已打包且尚未交付的证书。请核对下方 {{ group.ready }} 份明细。</p>
        <form class="dl-dispatch" @submit.prevent="dispatch">
          <label>交付方式
            <select v-model="form.method" :disabled="locked">
              <option value="courier">快递寄出</option><option value="pickup">现场自取</option>
            </select>
          </label>
          <template v-if="form.method === 'courier'">
            <label>快递公司<input v-model.trim="form.carrier" maxlength="60" :disabled="locked" required></label>
            <label>运单号<input v-model.trim="form.tracking" maxlength="100" :disabled="locked" required></label>
          </template>
          <label>{{ form.method === 'courier' ? '收件人（选填）' : '领取人' }}
            <input v-model.trim="form.contact" maxlength="80" :disabled="locked" :required="form.method === 'pickup'">
          </label>
          <label class="dl-wide">备注（选填）<input v-model.trim="form.note" maxlength="300" :disabled="locked"></label>
          <div class="dl-line">
            <button type="button" class="btn-secondary" :disabled="working" @click="closeForm">返回打包</button>
            <button type="submit" class="btn-primary" :disabled="locked || !complete">核对交付</button>
          </div>
        </form>
      </template>
      <template v-else>
        <template v-if="editable && org">
          <form class="dl-line dl-scan" @submit.prevent="scan">
            <input ref="scanner" v-model="number" aria-label="证书号" placeholder="扫描或输入完整证书号，回车打包"
              :disabled="disabled" autocomplete="off" spellcheck="false">
            <button type="submit" :disabled="disabled || !number.trim()" class="btn-secondary">核对打包</button>
          </form>
          <p class="dl-feedback" :class="{ 'dl-warning': problem }" role="status">
            {{ feedback || '仅核对当前批次和收件机构。可使用回车结尾的扫码枪。' }}
            <span v-if="working"> · 正在保存 {{ queue.length + 1 }} 份</span>
          </p>
        </template>
        <p v-if="!org" class="dl-warning">点击证书号，在证书管理中填写收件机构后再打包。</p>
        <div class="dl-line dl-filter">
          <input v-model.trim="query" type="search" aria-label="搜索本机构证书" placeholder="查找姓名、作品或证书号">
          <select v-model="filter" aria-label="打包筛选">
            <option value="">全部状态</option>
            <option v-for="(label, state) in packStates" :key="state" :value="state">{{ label }}</option>
          </select>
        </div>
      </template>
      <div class="dl-table">
        <table>
          <thead><tr><th>证书号 / 姓名</th><th>选送机构 / 作品</th><th>奖项 / 阶段</th><th>状态</th><th v-if="editable && !reviewing && org">操作</th></tr></thead>
          <tbody>
            <tr v-for="row in shown" :key="row.certNumber" :class="{ 'dl-last': last === row.certNumber }">
              <td><RouterLink :to="{ path: '/certificates', query: { sessionId, projectId: projectId || undefined, certNumber: row.certNumber } }">{{ row.certNumber }}</RouterLink>
                <small>{{ row.playerName || '未填姓名' }}</small></td>
              <td>{{ row.orgName || '—' }}<small>{{ row.workName || '未填作品' }}</small></td>
              <td>{{ row.award || '—' }}<small>{{ row.certRound }}</small></td>
              <td><span class="dl-state" :class="packState(row)">{{ packStates[packState(row)] }}</span></td>
              <td v-if="editable && !reviewing && org">
                <button v-if="!row.deliveryId && !row.withdrawn" class="dl-link" :disabled="locked"
                  @click="enqueue(row.certNumber, !row.packed)">{{ row.packed ? '撤回' : '打包' }}</button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!filtered.length" class="dl-empty">没有符合筛选条件的证书</p>
      </div>
      <PageStrip v-model:page="page" :count="filtered.length" :size="size" />
    </section>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import PageStrip from '../intake/PageStrip.vue'
import { packStates, packState, applyPacked, scanCertificate } from '../../utils/delivery.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { post } from '../../services/http.js'
import { useToast } from '../../composables/useToast.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'

const props = defineProps({ board: Object, sessionId: String, projectId: String, editable: Boolean, disabled: Boolean })
const emit = defineEmits(['busy', 'dirty', 'failed', 'dispatch'])
const toast = useToast()
const { confirm } = useConfirmDialog()
const auth = getAuthSession()
let alive = true
const orgQuery = ref('')
const groups = [...props.board.groups.values()].sort((a, b) =>
  Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, 'zh-CN'))
const names = computed(() => groups.map(g => g.name).filter(name => (name || '缺收件机构').includes(orgQuery.value)))
const org = ref((groups.find(g => g.waiting || g.ready) || groups[0]).name)
const group = computed(() => props.board.groups.get(org.value))
const query = ref('')
const filter = ref('')
const number = ref('')
const scanner = ref(null)
const last = ref('')
const feedback = ref('')
const problem = ref(false)
const queue = ref([])
const working = ref(false)
const locked = computed(() => props.disabled || working.value)
const reviewing = ref(false)
const blank = () => ({ method: 'courier', carrier: '', tracking: '', contact: '', note: '' })
const form = ref(blank())
const dirty = computed(() => !!(form.value.carrier || form.value.tracking || form.value.contact || form.value.note))
const complete = computed(() => form.value.method === 'pickup' ? form.value.contact : form.value.tracking && form.value.carrier)
const size = 30
const page = ref(1)
const filtered = computed(() => {
  const source = group.value.rows
  if (reviewing.value) return source.filter(r => packState(r) === 'ready')
  if (!filter.value && !query.value) return source
  const key = query.value.toLowerCase()
  return source.filter(row => (!filter.value || packState(row) === filter.value) &&
    (!key || [row.playerName, row.certNumber, row.workName].some(t => t.toLowerCase().includes(key))))
})
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([query, filter, org, reviewing], () => { page.value = 1 })
watch(dirty, value => emit('dirty', value))
onBeforeUnmount(() => { alive = false })

function choose(name) {
  org.value = name
  feedback.value = number.value = query.value = filter.value = last.value = ''
  problem.value = false
  nextTick(() => scanner.value?.focus())
}
function scan() {
  if (!number.value.trim() || props.disabled || reviewing.value) return
  enqueue(number.value.trim(), true)
  number.value = ''
  scanner.value?.focus()
}
async function enqueue(code, packed) {
  queue.value.push({ code, packed })
  if (working.value) return
  working.value = true
  emit('busy', true)
  try {
    while (queue.value.length && alive && getAuthSession() === auth) {
      const item = queue.value.shift()
      let row
      try {
        row = item.packed ? scanCertificate(props.board, org.value, item.code) : props.board.byNumber.get(item.code)
      } catch (e) {
        feedback.value = item.code + ' · ' + e.message
        problem.value = true
        toast.warning(feedback.value)
        continue
      }
      const result = await post('/api/data/delivery', {
        action: 'pack', sessionId: props.sessionId, projectId: props.projectId || undefined, receivingOrg: org.value, certNumber: row.certNumber,
        packed: item.packed, version: row.version
      })
      if (!alive || getAuthSession() !== auth) return
      applyPacked(props.board, row, result.certificate)
      last.value = row.certNumber
      problem.value = false
      feedback.value = [item.packed ? '已打包' : '已撤回', row.certNumber, row.playerName, row.award].join(' · ')
    }
  } catch (e) {
    if (alive) emit('failed', e.message + (queue.value.length ? '，后续 ' + queue.value.length + ' 份未提交' : ''))
    queue.value = []
  } finally {
    working.value = false
    emit('busy', false)
  }
}
function dispatch() {
  if (locked.value || !complete.value || !filtered.value.length) return
  const versions = Object.fromEntries(filtered.value.map(row => [row.certNumber, row.version]))
  emit('dispatch', { ...form.value, receivingOrg: org.value, versions })
}
async function closeForm() {
  if (dirty.value && !await confirm({ title: '返回打包', message: '已填的交付信息将丢弃。', confirmText: '丢弃填写' })) return
  form.value = blank()
  reviewing.value = false
}
</script>
