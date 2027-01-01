<template>
  <div class="award-panel">
    <div v-if="receipt" class="receipt ev-line" role="status">
      <strong>已新增 {{ receipt.created }} 份证书</strong>
      <RouterLink :to="batchUrl(receipt.sessionId)">打开本批证书</RouterLink>
      <RouterLink :to="batchUrl(receipt.sessionId, { handoff: '1' })">核对批印坊名单</RouterLink>
      <RouterLink v-if="receipt.missing" :to="batchUrl(receipt.sessionId, { missingWorkName: '1' })">补录 {{ receipt.missing }} 份作品名</RouterLink>
      <RouterLink :to="{ path: '/delivery', query: { sessionId: receipt.sessionId } }">核对交付</RouterLink>
      <span>在批印坊中核对样张并打印。</span>
    </div>
    <div v-if="error" class="ev-warn" role="alert">{{ error }}</div>
    <p v-if="!report && busy" class="ev-sub">正在核对成绩、证书批次和编号…</p>
    <button v-else-if="!report" class="btn-secondary" @click="preview(true)">重试</button>
    <template v-if="form && report">
      <div class="ev-line filters">
        <h3>评奖与制证</h3>
        <div class="views" role="group" aria-label="核对内容">
          <button :aria-pressed="!details" @click="details = false">评奖核对</button>
          <button :aria-pressed="details" @click="details = true">证书字段</button>
        </div>
        <input class="ev-right" v-model.trim="query" type="search" aria-label="搜索评奖名单" placeholder="姓名、编号、作品或机构">
        <select v-model="filter" aria-label="筛选制证状态">
          <option value="">全部状态</option>
          <option value="check">需核对</option><option value="missing">待补作品</option>
          <option v-for="(label, value) in awardStates" :key="value" :value="value">{{ label }}</option>
        </select>
        <button v-if="query || filter" class="ev-link" @click="clearFilters">清除筛选</button>
        <button class="btn-secondary" :disabled="busy || stale" @click="download">导出评奖核对表</button>
      </div>
      <fieldset class="rules" :class="{ compact: details }" :disabled="busy">
        <div class="ev-line">
          <label>证书阶段
            <CertificateStageSelect label="证书阶段" :model-value="form.round" :disabled="busy"
              :names="[run.stage, ...stageNames]" @update:model-value="form.round = $event; changed()" style="width: 175px" />
          </label>
          <small v-if="details">阶段写入「赛段」列。生成范围包含全部待生成记录。</small>
          <label v-if="!details">评奖方式
            <select :value="form.mode" @change="changeMode($event.target.value)">
              <option value="rank">按组内名次</option><option value="score">按最低分</option>
            </select>
          </label>
          <small v-if="!details">{{ form.mode === 'rank' ? '填写各档截止名次，分界并列者同奖。' : '从高到低填写，达到最低分即入档。' }}</small>
          <button v-if="!details" class="ev-link ev-right" :disabled="form.tiers.length >= 10" @click="addTier">＋ 添加奖项</button>
        </div>
        <div v-if="!details" class="ev-line tier-list">
          <div v-for="(t, i) in form.tiers" :key="i" class="tier">
            <input class="tier-name" v-model="t.name" maxlength="30" :aria-label="'第 ' + (i + 1) + ' 档奖项'" @input="changed">
            <span>{{ form.mode === 'rank' ? '前' : '至少' }}</span>
            <input class="tier-value" v-model="t.limit" inputmode="decimal" :aria-label="'第 ' + (i + 1) + ' 档分界'" @input="changed">
            <span>{{ form.mode === 'rank' ? '名' : '分' }}</span>
            <button v-if="form.tiers.length > 1" class="ev-link" :aria-label="'移除第 ' + (i + 1) + ' 档'" @click="removeTier(i)">×</button>
          </div>
        </div>
        <div class="ev-line actions">
          <small v-if="!details">沿用证书管理的编号规则。按已保存成绩生成新批次，含筛选外全部待生成记录。</small>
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
        <button v-if="counts.missing" class="ev-link jump" @click="showMissing">待补作品 {{ counts.missing }} →</button>
        <span v-if="counts.incomplete" class="ev-caution">还有 {{ counts.incomplete }} 人待签到或待记分，名次可能变化。</span>
        <span v-if="counts.check" class="ev-caution">需核对 {{ counts.check }}</span>
      </div>
      <p v-if="counts.check" class="ev-warn">请单独核对同名未关联、名单有变化或生成后有变动的记录。已有证书保持原样。</p>
      <p class="ev-sub" v-if="details">
        批印坊接收 {{ certificateColumns.length }} 列证书字段，出场号和状态仅供定位。改动证书字段不影响排名。
        <template v-if="editable">可修改或清空输入框，按回车填写下一人。</template>
      </p>
      <p v-else class="ev-sub">
        {{ rankingNote }}艺术类别和专业等级沿用现场编排。
        <template v-if="editable">在「奖项调整」指定奖项或暂不发证。</template>
        切到「证书字段」核对作品、组别和指导老师。
      </p>
      <div :key="details" ref="grid" class="ev-table award-grid" role="region" tabindex="0"
        :aria-label="details ? '证书字段核对表' : '评奖名单'">
        <table :class="{ details }">
          <colgroup>
            <col class="order-col"><col class="name-col">
            <template v-if="details">
              <col v-for="field in awardFields" :key="field.key" :class="'col-' + field.key">
              <col class="text-col"><col class="org-col"><col class="project-col">
            </template>
            <template v-else>
              <col class="category-col"><col class="level-col"><col class="score-col"><col class="rank-col">
              <col class="suggestion-col"><col v-if="editable" class="adjust-col">
            </template>
            <col class="award-col"><col class="state-col"><col class="code-col">
            <col v-if="!details" class="org-col">
          </colgroup>
          <thead>
            <tr>
              <th scope="col">出场号</th><th scope="col">姓名</th>
              <template v-if="details">
                <th scope="col" v-for="field in awardFields" :key="field.key">{{ field.label }}</th>
                <th scope="col">赛段</th><th scope="col">选送机构</th><th scope="col">项目名称</th>
              </template>
              <template v-else>
                <th scope="col">艺术类别</th><th scope="col">专业等级</th>
                <th scope="col">分数</th><th scope="col">组内名次</th>
                <th scope="col">建议奖项</th><th scope="col" v-if="editable">奖项调整</th>
              </template>
              <th scope="col">{{ details ? '奖项' : '证书奖项' }}</th>
              <th scope="col">状态</th><th scope="col">证书编号</th>
              <th scope="col" v-if="!details">选送机构</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in visible" :key="r.id">
              <td class="ev-no">{{ r.number }}</td>
              <td class="player">{{ details ? (r.playerName ?? r.name) || '—' : r.name }}</td>
              <template v-if="details">
                <td v-for="{ key, label } in awardFields" :key="key">
                  <input v-if="canAdjust(r)" class="detail-field" maxlength="200" :disabled="busy"
                    :class="{ modified: hasEdit(r, key) }" :data-field="key" :data-entry="r.id"
                    :aria-label="r.number + ' 号' + label" :placeholder="key === 'workName' ? '待补作品' : '未填写'"
                    :value="draft(r, key)" :title="draft(r, key)" @input="setField(r, key, $event.target.value)"
                    @keydown.enter.exact="nextField(r, key, $event)">
                  <template v-else>{{ r[key] || '—' }}</template>
                </td>
                <td>{{ certificateRound(r, report.policy) || '—' }}</td>
                <td>{{ (r.certOrgName ?? r.orgName) || '—' }}</td>
                <td>{{ r.projectName || '—' }}</td>
              </template>
              <template v-else>
                <td>{{ r.rankCategory || '—' }}</td>
                <td>{{ r.rankLevel || '—' }}</td>
                <td>{{ scoreText(r.score) || '—' }}</td>
                <td>{{ r.rank ?? '—' }}</td>
                <td>{{ stale && canIssue(r) ? '待预览' : r.suggested || '—' }}</td>
                <td v-if="editable">
                  <select v-if="canAdjust(r)" :value="draft(r, 'award')" :disabled="busy"
                    :aria-label="r.number + ' 号奖项'" :class="{ modified: draft(r, 'award') !== 'auto' }"
                    @change="setField(r, 'award', $event.target.value)">
                    <option value="auto">按规则</option>
                    <option value="skip">暂不发证</option>
                    <option v-for="(t, i) in form.tiers" :key="i" :value="String(i)">{{ t.name }}</option>
                  </select>
                  <template v-else>—</template>
                </td>
              </template>
              <td :class="{ chosen: r.award && r.award !== r.suggested && canIssue(r) }">
                {{ stale && canIssue(r) ? '待预览' : r.award || '—' }}
              </td>
              <td>
                <button v-if="changedIds.has(r.id)" :disabled="busy" type="button" class="ev-link ev-review" :aria-label="'核对 ' + r.number + ' 号报名'" @click="emit('review', r.id)">核对报名</button>
                <span v-else class="ev-tag" :class="{ present: r.state === 'issued' && !r.review, absent: r.review || r.state === 'ambiguous' }">
                  {{ r.review ? '生成后有变化' : stale && canIssue(r) ? '待预览' : awardStates[r.state] }}
                </span>
              </td>
              <td class="cert-number">
                <RouterLink v-if="r.sessionId && r.certNumber" :to="batchUrl(r.sessionId, { certNumber: r.certNumber })">{{ r.certNumber }}</RouterLink>
                <template v-else>{{ stale ? '—' : r.certNumber || '—' }}</template>
              </td>
              <td v-if="!details">{{ r.orgName || '—' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!filtered.length" class="ev-empty">没有符合筛选条件的记录。</p>
      </div>
      <PageStrip v-if="filtered.length > size" v-model:page="page" :size="size" :count="filtered.length" />
    </template>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import PageStrip from '../intake/PageStrip.vue'
import CertificateStageSelect from '../CertificateStageSelect.vue'
import { post } from '../../services/http.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { certificateColumns } from '../../utils/certificateFields.js'
import { scoreText } from '../../utils/eventDay.js'
import {
  awardCounts, awardFields, awardOverrides, awardStates, canIssue, certificateRound,
  displayPolicy, exportAwards, matchesAward, removeAwardTier, submitPolicy, switchAwardMode
} from '../../utils/eventAwards.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'

const props = defineProps({ run: Object, editable: Boolean, stageNames: Array, changedEntries: Array })
const changedIds = computed(() => new Set(props.changedEntries.map(row => row.id)))
const emit = defineEmits(['busy', 'dirty', 'review'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const busy = ref(false)
const stale = ref(false)
const form = ref(null)
const report = shallowRef(null)
const receipt = ref(null)
const error = ref('')
const edits = reactive(new Map())
const savedLimits = {}
const details = ref(false)
const grid = ref(null)
const query = ref('')
const filter = ref('')
const page = ref(1)
const size = 20
const rankingNote = computed(() => ({
  categoryLevel: '按类别和等级排名。', category: '按类别排名。', all: '全场统一排名。'
}[props.run.groupMode] || ''))
const counts = computed(() => awardCounts(report.value.rows))
const filtered = computed(() => report.value.rows.filter(r => matchesAward(r, filter.value, query.value)))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const canAdjust = row => props.editable && canIssue(row)
const hasEdit = (row, key) => Object.hasOwn(edits.get(row.id) ?? {}, key)
const draft = (row, key) => edits.get(row.id)?.[key] ?? (key === 'award' ? (row.held ? 'skip' : 'auto') : row[key])
const session = getAuthSession()
let active = true
const current = () => active && session === getAuthSession()

watch([filter, query], () => { page.value = 1 })
watch([page, filter, query], () => { if (grid.value) grid.value.scrollTop = 0 })
function clearFilters() {
  query.value = ''
  filter.value = ''
}
function showMissing() {
  query.value = ''
  filter.value = 'missing'
  details.value = true
}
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
  if (!canAdjust(row) || busy.value) return
  edits.set(row.id, { ...edits.get(row.id), [key]: value })
  changed()
}
async function nextField(row, key, event) {
  if (event.isComposing || busy.value) return
  event.preventDefault()
  const rows = filtered.value
  let index = rows.indexOf(row) + 1
  while (index < rows.length && !canAdjust(rows[index])) index++
  if (!index || index >= rows.length) return
  page.value = Math.floor(index / size) + 1
  await nextTick()
  const input = Array.from(grid.value?.querySelectorAll('input[data-field]') ?? [])
    .find(el => el.dataset.entry === rows[index].id && el.dataset.field === key)
  input?.focus()
  input?.select()
}
function changeMode(mode) {
  switchAwardMode(form.value, mode, savedLimits)
  changed()
}
function addTier() {
  form.value.tiers.push({ name: '', limit: '' })
  changed()
}
function removeTier(index) {
  const held = removeAwardTier(form.value, index, savedLimits, edits)
  if (held) toast.warning(`原指定该奖项的 ${held} 人已改为暂不发证，请重新核对`)
  changed()
}
function payload(initial) {
  const body = { runId: props.run.id, revision: props.run.revision }
  if (initial) return body
  const policy = submitPolicy(form.value)
  return { ...body, policy, overrides: awardOverrides(edits, policy) }
}
async function read(body) {
  const data = await post('/api/data/event-awards', { action: 'preview', ...body })
  if (!current()) return
  if (data.runId !== body.runId || data.revision !== body.revision || !data.previewVersion ||
      !Array.isArray(data.rows) || data.rows.some(row => !Object.hasOwn(row, 'groupName') ||
        !Object.hasOwn(row, 'certRound') || !Object.hasOwn(row, 'projectName'))) {
    throw new Error('本场数据或证书字段不匹配，请刷新页面并检查工作台版本')
  }
  // Only keep fields actually edited. Copying all defaults back as overrides
  // would conceal corrections to the registration in later previews.
  for (const row of data.rows) {
    const edit = edits.get(row.id)
    if (!edit || !canIssue(row)) continue
    for (const { key } of awardFields) {
      if (Object.hasOwn(edit, key)) edit[key] = row[key]
    }
  }
  form.value = displayPolicy(data.policy)
  report.value = data
  stale.value = false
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
  const message = `项目「${props.run.projectName}」，现场赛段「${props.run.stage}」，证书阶段「${report.value.policy.round}」。将新增 ${summary.ready} 份证书，含 ${summary.missing} 份待补作品。${
    summary.incomplete ? `还有 ${summary.incomplete} 人未完成签到或记分。` : ''
  }${filter.value || query.value ? '包含筛选范围外的全部待生成记录。' : ''}只写入台账，不会启动打印。`
  setBusy(true)
  try {
    if (!await confirm({ title: '确认生成证书批次', message, confirmText: '确认生成' }) || !current()) return
    error.value = ''
    receipt.value = null
    const data = payload(false)
    const result = await post('/api/data/event-awards', { action: 'issue', ...data, previewVersion: report.value.previewVersion })
    if (!current()) return
    emit('dirty', false)
    clearFilters()
    page.value = 1
    for (const row of report.value.rows) {
      if (row.state !== 'skip') edits.delete(row.id)
    }
    try {
      await read(payload(false))
    } catch (e) {
      // The issue transaction has already committed. Keep the new batch links
      // usable even if its refreshed preview cannot be fetched.
      report.value = null
      edits.clear()
      error.value = `证书已生成，名单刷新失败。可直接打开本批证书，无需再次生成。${e.message}`
    }
    if (current()) receipt.value = result
  } catch (e) {
    stale.value = true
    error.value = `${e.message}。请重新预览核对台账后再操作。`
  } finally { setBusy(false) }
}
function batchUrl(sessionId, query = {}) {
  return { path: '/certificates', query: { sessionId, ...query } }
}
async function download() {
  try { await exportAwards(props.run, report.value) }
  catch (e) { toast.error(`导出失败，${e.message}`) }
}
onMounted(() => preview(true))
onBeforeUnmount(() => { active = false })
</script>

<style scoped>
.award-panel { min-width: 0; }
.rules {
  margin: 15px 0; padding: 16px; min-width: 0;
  background: var(--ev-tint); border-radius: 10px; border: 0;
}
.actions { margin-top: 10px; }
.rules.compact { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.compact .actions { margin: 0 0 0 auto; }
.tier-list { margin: 14px 0; gap: 14px; }
.tier { display: flex; align-items: center; gap: 7px; font-size: 13px; min-width: 0; }
.tier-name { width: 97px; }
.tier-value { width: 72px; }
.tier span { white-space: nowrap; }
.tier .ev-link { font-size: 18px; }
.stats { margin: 10px 0; gap: 18px; }
.stats .ev-caution { background: var(--warning-light); padding: 5px 10px; border-radius: 7px; color: var(--warning); }
.stats strong, .chosen { color: var(--ev-accent); font-weight: 600; }
.jump { padding: 2px 5px; }
.filters h3 { margin-right: 6px; }
.filters input { width: 235px; }
.views {
  display: inline-flex; padding: 3px; border-radius: 10px; background: var(--ev-tint);
  border: 1px solid var(--ev-line);
}
.views button {
  border: 0; padding: 8px 15px; background: transparent; border-radius: 7px;
  color: var(--ev-muted); font: inherit; font-size: 14px; cursor: pointer;
}
.views button[aria-pressed=true] {
  background: var(--ev-bg); color: var(--ev-accent); font-weight: 600;
  box-shadow: 0 1px 4px rgba(16, 30, 58, .1);
}
.views button:hover { color: var(--ev-accent); }
.award-grid {
  --order: 66px; --name: 86px;
  max-width: 100%; margin-top: 10px;
  scroll-padding: 46px 8px 8px calc(var(--order) + var(--name) + 8px);
}
.award-grid table { table-layout: fixed; min-width: 1120px; }
.award-grid table.details { min-width: 1270px; }
.award-grid .detail-field { padding: 7px 6px; font-size: 13px; }
.award-grid .order-col { width: var(--order); }
.award-grid .name-col { width: var(--name); }
.category-col, .level-col { width: 86px; }
.score-col { width: 66px; }
.rank-col, .suggestion-col { width: 76px; }
.adjust-col { width: 138px; }
.award-col { width: 80px; }
.state-col { width: 116px; }
.code-col { width: 134px; }
.details .award-col { width: 72px; }
.details .state-col { width: 100px; }
.details .code-col { width: 116px; }
.col-groupName, .col-instructor { width: 104px; }
.col-category { width: 110px; }
.col-level { width: 88px; }
.text-col { width: 84px; }
.col-workName { width: 142px; }
.project-col { width: 112px; }
.award-grid th, .award-grid td { padding: 10px 8px; }
.award-grid .details td { padding-inline: 5px; overflow-wrap: anywhere; }
.award-grid th { z-index: 3; }
.award-grid td:last-child { white-space: normal; }
.award-grid :is(th, td):nth-child(-n+2) { position: sticky; left: 0; }
.award-grid td:nth-child(-n+2) { background: var(--ev-bg); z-index: 1; }
.award-grid th:nth-child(-n+2) { z-index: 4; }
.award-grid :is(th, td):nth-child(2) {
  left: var(--order); box-shadow: 1px 0 var(--ev-line), 6px 0 9px -8px rgba(24, 38, 74, .3);
}
.player { font-weight: 600; }
.cert-number { font-variant-numeric: tabular-nums; }
.award-grid tr:is(:hover, :focus-within) td { background: var(--ev-tint); }
.award-grid :is(input, select) { display: block; width: 100%; }
.award-grid .modified { border-color: var(--ev-accent); background: var(--accent-light); }
.award-grid :is(input, select):focus-visible { outline: 2px solid var(--ev-accent); outline-offset: 1px; }
.receipt {
  padding: 14px; margin: 12px 0; background: var(--ev-tint);
  border-left: 3px solid var(--ev-accent); border-radius: 7px;
}
.receipt a { text-decoration: underline; }
@media (max-height: 900px) and (min-width: 980px) {
  .rules { margin: 10px 0; padding: 10px 12px; }
  .tier-list, .stats, .award-panel p { margin-block: 6px; }
  .stats .jump { padding-block: 4px; }
  .award-grid { margin-top: 6px; }
}
@media (max-width: 640px) {
  .rules { margin-inline: 0; padding: 12px; }
  .rules label { max-width: 100%; }
  .views, .filters input, .filters select { width: 100%; }
  .views button { flex: 1; }
  .stats { gap: 10px; }
  .award-grid { --order: 60px; --name: 78px; }
  .award-grid :is(th, td):nth-child(-n+2) { padding-inline: 6px; }
}
</style>
