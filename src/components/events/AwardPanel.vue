<template>
  <div class="award-panel">
    <div class="ev-line">
      <h3>评奖与制证</h3>
      <span class="ev-sub">按本场已保存的成绩计算。生成新批次，已有证书保持原样。</span>
      <button class="btn-secondary ev-right" :disabled="busy || stale || !report" @click="download">导出评奖核对表</button>
    </div>
    <div v-if="receipt" class="receipt ev-line" role="status">
      <strong>已新增 {{ receipt.created }} 份证书</strong>
      <RouterLink :to="batchUrl(receipt.sessionId)">打开本批证书</RouterLink>
      <RouterLink :to="{ path: '/certificates', query: { sessionId: receipt.sessionId, handoff: '1' } }">核对批印坊名单</RouterLink>
      <RouterLink v-if="receipt.missing" :to="batchUrl(receipt.sessionId, true)">补录 {{ receipt.missing }} 份作品名</RouterLink>
      <RouterLink :to="{ path: '/delivery', query: { sessionId: receipt.sessionId } }">核对交付</RouterLink>
      <span>核对后可在证书管理中选择打印模板。</span>
    </div>
    <div v-if="error" class="ev-warn" role="alert">{{ error }}</div>
    <p v-if="!report && busy" class="ev-sub">正在核对成绩、证书批次和编号…</p>
    <button v-else-if="!report" class="btn-secondary" @click="preview(true)">重试</button>
    <template v-if="form && report">
      <fieldset class="rules" :disabled="busy">
        <div class="ev-line">
          <label>证书阶段
            <CertificateStageSelect label="证书阶段" :model-value="form.round" :disabled="busy"
              :names="[run.stage, ...stageNames]" @update:model-value="form.round = $event; changed()" style="width: 175px" />
          </label>
          <label>评奖方式
            <select v-model="form.mode" @change="resetTiers">
              <option value="rank">按组内名次</option><option value="score">按最低分</option>
            </select>
          </label>
          <small>{{ form.mode === 'rank' ? '填写各档截止名次，分界并列者同奖。' : '从高到低填写，达到最低分即入档。' }}</small>
          <button class="ev-link ev-right" :disabled="form.tiers.length >= 10" @click="addTier">＋ 添加奖项</button>
        </div>
        <div class="ev-line tier-list">
          <div v-for="(t, i) in form.tiers" :key="i" class="tier">
            <input class="tier-name" v-model="t.name" maxlength="30" :aria-label="'第 ' + (i + 1) + ' 档奖项'" @input="changed">
            <span>{{ form.mode === 'rank' ? '前' : '至少' }}</span>
            <input class="tier-value" v-model="t.limit" inputmode="decimal" :aria-label="'第 ' + (i + 1) + ' 档分界'" @input="changed">
            <span>{{ form.mode === 'rank' ? '名' : '分' }}</span>
            <button v-if="form.tiers.length > 1" class="ev-link" :aria-label="'移除第 ' + (i + 1) + ' 档'" @click="removeTier(i)">×</button>
          </div>
        </div>
        <div class="ev-line">
          <small>编号沿用证书管理模板。作品和指导老师从本赛段报名表带入，可修改或清空。奖项可单独调整。</small>
          <button class="btn-secondary ev-right" @click="preview(false)">重新预览</button>
          <button v-if="editable" class="btn-primary" :disabled="stale || !counts.ready" @click="issue">生成 {{ counts.ready }} 份证书</button>
        </div>
      </fieldset>
      <p v-if="stale" class="ev-hint" role="status">有待核对的调整。请点击「重新预览」更新奖项和编号，再生成证书。</p>
      <div v-else class="ev-line stats">
        <strong>待生成 {{ counts.ready }} 份</strong>
        <span>本场已生成 {{ counts.issued }}</span>
        <span>已有证书 {{ counts.existing }}</span>
        <span>暂不发证 {{ counts.skip }}</span>
        <span v-if="counts.missing" class="ev-caution">待补作品 {{ counts.missing }}</span>
        <span v-if="counts.check" class="ev-caution">需核对 {{ counts.check }}</span>
      </div>
      <p v-if="counts.incomplete || counts.check" class="ev-warn">
        <span v-if="counts.incomplete">{{ counts.incomplete }} 人待签到或待记分，名次可能变化。</span>
        <span v-if="counts.check">同名未关联、名单变化及已生成后有变化的记录请单独核对，不会自动改动原证书。</span>
      </p>
      <div class="ev-line">
        <input v-model.trim="query" type="search" aria-label="搜索评奖名单" placeholder="姓名、机构或编号">
        <select v-model="filter" aria-label="筛选制证状态">
          <option value="">全部状态</option>
          <option value="check">需核对</option><option value="missing">待补作品</option>
          <option v-for="(label, value) in awardStates" :key="value" :value="value">{{ label }}</option>
        </select>
        <small>生成时包含所有分页的待生成记录，搜索和筛选只改变显示范围。</small>
      </div>
      <div class="ev-table">
        <table>
          <thead><tr><th>序号 / 姓名</th><th>分组 / 机构</th><th>分数 / 名次</th><th>证书奖项</th><th>作品 / 指导老师</th><th>状态 / 编号</th></tr></thead>
          <tbody>
            <tr v-for="r in visible" :key="r.id">
              <td><b>{{ r.number }}</b><small>{{ r.name }}</small></td>
              <td>{{ r.group }}<small>{{ r.orgName || '未分配机构' }}</small></td>
              <td><b>{{ scoreText(r.score) || '—' }}</b><small v-if="r.rank">第 {{ r.rank }} 名</small></td>
              <td>
                <select v-if="canAdjust(r)" :value="draft(r, 'award')" :disabled="busy"
                  :aria-label="r.number + ' 号奖项'" @change="e => setField(r, 'award', e.target.value)">
                  <option value="auto">按规则</option>
                  <option value="skip">暂不发证</option>
                  <option v-for="(t, i) in form.tiers" :key="i" :value="String(i)">{{ t.name }}</option>
                </select>
                <span v-else>{{ r.award || '—' }}</span>
                <small v-if="canAdjust(r)">{{ stale ? '待预览' : r.award ? '拟发 ' + r.award : '本次跳过' }}</small>
              </td>
              <td>
                <template v-if="canAdjust(r)">
                  <input v-for="(label, key) in fields" :key="key" class="detail-field" maxlength="200"
                    :aria-label="r.number + ' 号' + label" :placeholder="label" :disabled="busy"
                    :value="draft(r, key)" @input="e => setField(r, key, e.target.value)">
                </template>
                <template v-else>{{ r.workName || '—' }}<small>{{ r.instructor }}</small></template>
              </td>
              <td>
                <span class="ev-tag" :class="{ present: r.state === 'issued', absent: r.review || r.state === 'ambiguous' }">
                  {{ r.review ? '生成后有变化' : stale && adjustable(r) ? '待预览' : awardStates[r.state] }}
                </span>
                <small v-if="r.sessionId"><RouterLink :to="certificateUrl(r)">{{ r.certNumber }}</RouterLink></small>
                <small v-else-if="!stale">{{ r.certNumber }}</small>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!filtered.length" class="ev-empty">没有符合筛选条件的记录。</p>
      </div>
      <PageStrip v-model:page="page" :size="size" :count="filtered.length" />
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import PageStrip from '../intake/PageStrip.vue'
import CertificateStageSelect from '../CertificateStageSelect.vue'
import { post } from '../../services/http.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { scoreText } from '../../utils/eventDay.js'
import { awardCounts, awardStates, defaultTiers, displayPolicy, exportAwards, matchesAward, submitPolicy } from '../../utils/eventAwards.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'

const props = defineProps({ run: Object, editable: Boolean, stageNames: Array })
const emit = defineEmits(['busy', 'dirty'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const busy = ref(false)
const stale = ref(false)
const form = ref(null)
const report = shallowRef(null)
const receipt = ref(null)
const error = ref('')
const edits = ref(new Map())
const query = ref('')
const filter = ref('')
const page = ref(1)
const size = 20
const fields = { workName: '作品名称', instructor: '指导老师' }
const counts = computed(() => awardCounts(report.value.rows))
const filtered = computed(() => report.value.rows.filter(r => matchesAward(r, filter.value, query.value)))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const adjustable = r => ['ready', 'skip'].includes(r.state)
const canAdjust = r => props.editable && adjustable(r)
const draft = (r, key) => edits.value.get(r.id)?.[key] ?? (key === 'award' ? (r.held ? 'skip' : 'auto') : r[key])
const session = getAuthSession()
let active = true
const current = () => active && session === getAuthSession()

watch([filter, query], () => { page.value = 1 })
function setBusy(value) {
  busy.value = value
  if (active) emit('busy', value)
}
function changed() {
  stale.value = true
  error.value = ''
  emit('dirty', true)
}
function setField(row, key, value) {
  const item = edits.value.get(row.id) || {}
  edits.value.set(row.id, { ...item, [key]: value })
  changed()
}
function resetTiers() {
  form.value.tiers = defaultTiers(form.value.mode)
  for (const item of edits.value.values()) if (item.award !== 'skip') delete item.award
  changed()
}
function addTier() {
  form.value.tiers.push({ name: '', limit: '' })
  changed()
}
function removeTier(index) {
  form.value.tiers.splice(index, 1)
  for (const item of edits.value.values()) {
    if (Number(item.award) === index) item.award = 'skip'
    else if (Number(item.award) > index) item.award = String(Number(item.award) - 1)
  }
  changed()
}
function payload(initial) {
  const body = { runId: props.run.id, revision: props.run.revision }
  if (initial) return body
  const policy = submitPolicy(form.value)
  const overrides = {}
  for (const [id, { award, ...fields }] of edits.value) {
    if (award) fields.award = award === 'auto' ? null : award === 'skip' ? '' : policy.tiers[Number(award)].name
    overrides[id] = fields
  }
  return { ...body, policy, overrides }
}
async function read(body) {
  const data = await post('/api/data/event-awards', { action: 'preview', ...body })
  if (!current()) return
  report.value = data
  form.value = displayPolicy(data.policy)
  stale.value = false
  page.value = 1
}
async function preview(initial) {
  if (busy.value || !current()) return
  setBusy(true)
  error.value = ''
  try { await read(payload(initial)) }
  catch (e) { error.value = e.message; stale.value = true }
  finally { setBusy(false) }
}
async function issue() {
  if (!props.editable || !current() || busy.value || stale.value || !counts.value.ready) return
  const summary = counts.value
  const message = [props.run.projectName, props.run.stage, form.value.round].join(' · ') +
    '，将新增 ' + summary.ready + ' 份证书，含 ' + summary.missing + ' 份待补作品。' +
    (summary.incomplete ? '还有 ' + summary.incomplete + ' 人未完成签到或记分。' : '') + '只写入台账，不会启动打印。'
  if (!await confirm({ title: '确认生成证书批次', message, confirmText: '确认生成' }) || !current()) return
  setBusy(true)
  error.value = ''
  try {
    const data = payload(false)
    const result = await post('/api/data/event-awards', { action: 'issue', ...data, previewVersion: report.value.previewVersion })
    if (!current()) return
    receipt.value = result
    emit('dirty', false)
    filter.value = ''
    query.value = ''
    await read(data)
  } catch (e) {
    stale.value = true
    error.value = e.message + '。请重新预览核对台账后再操作。'
  } finally { setBusy(false) }
}
function batchUrl(sessionId, missing = false) {
  return { path: '/certificates', query: { sessionId, ...(missing ? { missingWorkName: '1' } : {}) } }
}
function certificateUrl(r) {
  return { path: '/certificates', query: { sessionId: r.sessionId, certNumber: r.certNumber } }
}
async function download() {
  try { await exportAwards(props.run, report.value) }
  catch (e) { toast.error('导出失败，' + e.message) }
}
onMounted(() => preview(true))
onBeforeUnmount(() => { active = false })
</script>

<style scoped>
.rules { margin:15px 0; padding:16px; background:var(--ev-tint); border-radius:10px; border:0; min-width:0; }
.tier-list { margin:14px 0; gap:14px; }
.tier { display:flex; align-items:center; gap:7px; font-size:13px; }
.tier-name { width:97px; }
.tier-value { width:72px; }
.tier .ev-link { font-size:18px; }
.stats { margin:14px 0; gap:20px; }
.stats strong { color:var(--ev-accent); }
.detail-field { width:165px; display:block; }
.detail-field+.detail-field { margin-top:6px; }
.award-panel .ev-table td:last-child { white-space:normal; max-width:190px; }
.receipt { padding:14px; margin:12px 0; background:var(--ev-tint); border-left:3px solid var(--ev-accent); border-radius:7px; }
.receipt a { text-decoration:underline; }
@media(max-width:1100px){ .award-panel table { min-width:850px; } }
</style>
