<template>
  <Modal show size="xlarge" title="项目自动测算" :close-on-overlay="false" @close="close">
    <div ref="panel" class="estimate-panel" :aria-busy="busy">
      <div class="context">
        <select
          class="form-input"
          aria-label="自动测算项目"
          :value="projectId"
          :disabled="busy || reviewing"
          @change="changeProject($event.target)"
        >
          <option value="" disabled>请选择项目</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <small v-if="sources">{{ sources.generatedAt.slice(0, 19).replace('T', ' ') }} 取数</small>
        <button v-if="projectId" class="btn-secondary btn-sm" :disabled="busy" @click="load(true)">
          重新取数
        </button>
      </div>
      <p v-if="failure" role="alert" class="warning">{{ failure }}</p>
      <p v-if="loading" role="status">正在核对项目日期、工资、证书和物料清单…</p>
      <p v-else-if="!projectId">选择项目后可根据业务数量测算工作餐、证书和物料费用。</p>
      <template v-else-if="sources">
        <nav v-if="!reviewing" aria-label="测算类型">
          <button
            v-for="(label, key) in estimateTypes"
            :key="key"
            :aria-pressed="tab === key"
            :disabled="busy"
            @click="changeTab(key)"
          >
            {{ label }}
          </button>
        </nav>
        <section v-if="reviewing" class="estimate-preview">
          <h4>核对{{ estimateTypes[tab] }}差额 · {{ preview.changes.length }} 项</h4>
          <p>只保存下列测算。已转单的测算、报销、工资和收支流水保持原样。</p>
          <details v-if="similar.length" open class="warning">
            <summary>
              本项目已有 {{ similar.length }} 笔同名测算会单独保留，请核对是否重复。
            </summary>
            <div v-for="row in similar" :key="row.id">
              {{ row.title }} · {{ row.date }} · {{ money(cents(row.amount)) }} ·
              {{ row.costDetail.estimate ? estimateSource(row.costDetail.estimate) : '手工测算' }}
            </div>
          </details>
          <p v-if="preview.unchanged">
            下方合计还包含 {{ preview.unchanged }} 项勾选后金额和依据均未变的物料。
          </p>
          <article v-for="(item, i) in preview.changes" :key="i">
            <div class="row">
              <strong>{{ item.previous ? '更新' : '新增' }} · {{ item.title }}</strong>
              <strong>{{ difference(item.delta) }}</strong>
            </div>
            <div v-if="item.previous" class="prior">
              原测算
              {{
                estimateFormula(item.previous.costDetail.estimate, item.previous.costDetail.unit)
              }}
              = {{ money(item.before) }} · {{ estimateSource(item.previous.costDetail.estimate) }}
            </div>
            <div>
              本次 {{ estimateFormula(item.basis, item.unit) }} = {{ money(item.value) }} ·
              {{ estimateSource(item.basis) }}
            </div>
          </article>
        </section>
        <template v-else>
          <template v-if="tab === 'supply'">
            <p v-if="sources.supplies === null">需要业务资料库查看权限才能读取项目清单。</p>
            <p v-else-if="!sources.supplies.length">
              本项目还没有保存的物料清单。请先在「物料清单」中保存项目清单。
            </p>
            <template v-else>
              <label
                >项目物料清单
                <select
                  class="form-input"
                  aria-label="项目物料清单"
                  :value="listId"
                  @change="changeList($event.target)"
                >
                  <option value="" disabled>请选择清单</option>
                  <option v-for="list in sources.supplies" :key="list.id" :value="list.id">
                    {{ list.title }}
                  </option>
                </select>
              </label>
              <p>
                按当前清单数量和本页单价测算。已保存的其他清单单独计费，请避免重复选择同一批物料。
              </p>
            </template>
            <p v-if="listError" class="warning" role="alert">{{ listError }}</p>
            <SupplyEstimateRows
              :key="listId"
              :rows="supplies"
              :catalog="catalog"
              :disabled="busy"
            />
            <details v-if="removed.length" class="warning">
              <summary>
                原清单或物料已移除、规格有变 · {{ removed.length }} 项旧测算将保留，请核对是否重复
              </summary>
              <div v-for="r in removed" :key="r.id">
                {{ r.costDetail.estimate.sourceTitle }} · {{ r.title }} · {{ money(cents(r.amount))
                }}{{ history.locked.has(r.id) ? '（已转单）' : '' }}
              </div>
            </details>
          </template>
          <template v-else>
            <div v-if="single.locked" class="warning" role="status">
              原测算已转单，仅供对照，无法覆盖。
            </div>
            <MealEstimateInputs
              v-if="tab === 'meal'"
              :draft="draft"
              :records="records"
              :project="project"
              :disabled="single.locked || busy"
            />
            <div v-else class="cert-fields">
              <div>
                有效证书<strong>{{ sources.certificates.active }} 份</strong>
              </div>
              <div>
                已排除退赛<strong>{{ sources.certificates.withdrawn }} 份</strong>
              </div>
              <label
                >补印份数<input
                  v-model.number="draft.reprints"
                  aria-label="补印份数"
                  type="number"
                  min="0"
                  step="1"
                  class="form-input"
                  :disabled="single.locked || busy"
              /></label>
              <label
                >证书单价（元）<input
                  v-model.number="draft.unit"
                  aria-label="证书单价"
                  type="number"
                  min="0.01"
                  step="0.01"
                  class="form-input"
                  :disabled="single.locked || busy"
              /></label>
              <small>按本项目全部批次统计。补印份数需手填，请勿重复计入已登记的证书。</small>
            </div>
            <p v-if="single.previous" class="prior">
              原测算
              {{
                estimateFormula(
                  single.previous.costDetail.estimate,
                  single.previous.costDetail.unit
                )
              }}
              = {{ money(cents(single.previous.amount)) }} · 首次测算
              {{ money(single.previous.costDetail.estimate.initialCents) }}
            </p>
            <div v-if="!single.error && !preview.error" class="formula">
              {{ estimateFormula(single.basis, single.unit) }}
            </div>
          </template>
          <p v-if="preview.error && !single?.locked" role="status" class="warning">
            {{ preview.error }}
          </p>
        </template>
        <div v-if="!preview.error && preview.next" class="estimate-totals" aria-live="polite">
          <div>
            <small>原测算</small><b>{{ money(preview.prior) }}</b>
          </div>
          <div>
            <small>本次测算</small><b>{{ money(preview.next) }}</b>
          </div>
          <div>
            <small>差额</small
            ><b :class="{ increase: preview.delta > 0 }">{{ difference(preview.delta) }}</b>
          </div>
        </div>
        <p v-if="!reviewing && !preview.error && !preview.changes.length && preview.unchanged">
          与已保存的测算一致，无需重复保存。
        </p>
      </template>
    </div>
    <template #footer>
      <span class="footer-note">测算不计入实际支出</span>
      <button class="btn-secondary" :disabled="saving" @click="reviewing ? adjust() : close()">
        {{ reviewing ? '返回调整' : '取消' }}
      </button>
      <button v-if="!reviewing" class="btn-primary" :disabled="!canReview" @click="review">
        核对差额
      </button>
      <button v-else class="btn-primary" :disabled="busy || !!failure" @click="save">
        {{ saving ? '正在保存…' : '确认保存测算' }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import Modal from './Modal.vue'
import MealEstimateInputs from './MealEstimateInputs.vue'
import SupplyEstimateRows from './SupplyEstimateRows.vue'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useFinanceStore } from '../stores/finance.js'
import { get } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { cents, money } from '../utils/costs.js'
import { mealDraft } from '../utils/mealEstimates.js'
import { supplyKey } from '../utils/supplyEstimates.js'
import {
  certificateLine,
  difference,
  estimateFormula,
  estimateHistory,
  estimatePreview,
  estimateRecords,
  estimateSource,
  estimateTypes,
  mealLine,
  supplyLines
} from '../utils/costEstimates.js'

const props = defineProps({ projects: Array, projectId: String, initial: Object, catalog: Array })
const emit = defineEmits(['close', 'saved'])
const store = useFinanceStore()
const { confirm } = useConfirmDialog()
const panel = ref(null)
const projectId = ref(props.projectId || (props.projects.length === 1 ? props.projects[0].id : ''))
const tab = ref(props.initial?.kind || 'meal')
const listId = ref(props.initial?.sourceId || '')
const sources = shallowRef(null)
const records = shallowRef([])
const history = computed(() => estimateHistory(records.value, projectId.value))
const project = computed(() => ({
  id: projectId.value,
  startDate: sources.value?.startDate,
  endDate: sources.value?.endDate
}))
const draft = ref({})
const supplies = ref([])
const removed = shallowRef([])
const listError = ref('')
const loading = ref(false)
const saving = ref(false)
const busy = computed(() => loading.value || saving.value)
const failure = ref('')
const reviewing = ref(false)
const single = computed(() => {
  if (!sources.value || tab.value === 'supply') return null
  return tab.value === 'meal'
    ? mealLine(draft.value, records.value, project.value, history.value)
    : certificateLine(draft.value, sources.value.certificates, history.value)
})
const preview = computed(() => estimatePreview(single.value ? [single.value] : supplies.value))
const similar = computed(() => {
  const changes = preview.value.changes || []
  const titles = new Set(changes.map(line => line.title.trim()))
  const replaced = new Set(changes.map(line => line.previous?.id))
  return records.value.filter(
    row => row.costDetail?.kind === '测算' && titles.has(row.title.trim()) && !replaced.has(row.id)
  )
})
const canReview = computed(
  () =>
    !busy.value &&
    !failure.value &&
    !!sources.value &&
    !single.value?.locked &&
    !!preview.value.changes?.length
)
const session = getAuthSession()
let active = true
let baseline = ''
const snapshot = () => JSON.stringify([draft.value, supplies.value.map(r => [r.selected, r.unit])])
const dirty = () => !!baseline && snapshot() !== baseline

function resetDraft(keep) {
  const old = history.value.certificate?.costDetail
  const list = sources.value.supplies?.find(r => r.id === listId.value)
  supplies.value = []
  removed.value = []
  listError.value = ''
  if (tab.value === 'meal') draft.value = mealDraft(history.value.meal)
  else if (tab.value === 'certificate')
    draft.value = { unit: old?.unit ?? '', reprints: old?.estimate.reprints ?? 0 }
  else {
    draft.value = {}
    if (sources.value.supplies) {
      const ids = new Set(sources.value.supplies.map(r => r.id))
      removed.value = history.value.supplies.filter(r => !ids.has(r.costDetail.estimate.sourceId))
      if (list) {
        try {
          const result = supplyLines(list, projectId.value, history.value)
          supplies.value = result.lines
          removed.value = [...removed.value, ...result.removed]
        } catch (e) {
          listError.value = e.message
        }
      }
    }
  }
  baseline = snapshot()
  if (keep) {
    if (!single.value?.locked) Object.assign(draft.value, keep.fields)
    for (const r of supplies.value) {
      const saved = keep.edits.get(supplyKey(r))
      if (saved && !r.locked) Object.assign(r, saved)
    }
  }
}

// Keep only explicit edits on refresh. Re-read computed quantities and newly locked rows.
function changes() {
  if (!dirty()) return null
  const [base, lines] = JSON.parse(baseline)
  const fields = Object.fromEntries(Object.entries(draft.value).filter(([k, v]) => v !== base[k]))
  for (const key of ['staff', 'days']) {
    if (key in fields && draft.value[key + 'Basis'] === 'manual') fields[key + 'Basis'] = 'manual'
  }
  const edits = new Map()
  supplies.value.forEach((r, i) => {
    if (r.unit !== lines[i][1]) edits.set(supplyKey(r), { unit: r.unit, selected: r.selected })
    else if (r.selected !== lines[i][0]) edits.set(supplyKey(r), { selected: r.selected })
  })
  return { fields, edits }
}

async function load(retain = false) {
  if (busy.value || !projectId.value) return
  const id = projectId.value
  const keep = retain ? changes() : null
  loading.value = true
  failure.value = ''
  reviewing.value = false
  sources.value = null
  try {
    const [data, loaded] = await Promise.all([
      get('/api/data/cost-sources?' + new URLSearchParams({ projectId: id })),
      store.loadWithCatalog()
    ])
    if (!active || session !== getAuthSession() || projectId.value !== id) return
    if (
      !loaded ||
      !data.success ||
      data.projectId !== id ||
      !data.sourceVersion ||
      !data.certificates
    )
      throw new Error('项目来源或财务记录未能读取，请重新取数。')
    sources.value = data
    records.value = store.financeRecords.filter(r => r.projectId === id)
    if (!listId.value && data.supplies?.length === 1) listId.value = data.supplies[0].id
    if (!data.supplies?.some(r => r.id === listId.value)) listId.value = ''
    resetDraft(keep)
  } catch (e) {
    if (active) failure.value = e.message
  } finally {
    loading.value = false
  }
}

async function mayLeave() {
  if (saving.value) return false
  if (!dirty()) return true
  return confirm({
    title: '放弃本次测算调整',
    message: '尚未保存的输入会丢失，已保存的测算保持原样。',
    confirmText: '放弃调整'
  })
}
async function close() {
  if (await mayLeave()) emit('close')
}
async function changeProject(field) {
  const id = field.value
  field.value = projectId.value
  if (busy.value || !(await mayLeave())) return
  projectId.value = id
  listId.value = baseline = ''
  await load()
}
async function changeTab(kind) {
  if (kind === tab.value || !(await mayLeave())) return
  tab.value = kind
  resetDraft()
}
async function changeList(field) {
  const id = field.value
  field.value = listId.value
  if (!(await mayLeave())) return
  listId.value = id
  resetDraft()
}
function scrollTop() {
  nextTick(() => {
    if (panel.value) panel.value.parentElement.scrollTop = 0
  })
}
function adjust() {
  reviewing.value = false
  scrollTop()
}
function review() {
  if (!canReview.value) return
  reviewing.value = true
  scrollTop()
}
async function save() {
  if (!reviewing.value || !canReview.value || session !== getAuthSession()) return
  saving.value = true
  try {
    const source = sources.value
    const rows = estimateRecords(preview.value, source)
    await store.saveCosts(rows, '自动测算 · ' + estimateTypes[tab.value], {
      projectId: projectId.value,
      sourceVersion: source.sourceVersion
    })
    if (active && session === getAuthSession()) {
      baseline = ''
      emit('saved', projectId.value)
    }
  } catch (e) {
    failure.value = e.message + '。请重新取数后再核对。'
    scrollTop()
  } finally {
    saving.value = false
  }
}
function protect(event) {
  if (dirty() || saving.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onBeforeRouteLeave(mayLeave)
onBeforeRouteUpdate(mayLeave)
onMounted(() => {
  window.addEventListener('beforeunload', protect)
  load()
})
onBeforeUnmount(() => {
  active = false
  window.removeEventListener('beforeunload', protect)
})
</script>

<style scoped>
.estimate-panel {
  color: var(--text-primary);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.context,
nav,
.row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.context {
  margin-bottom: 16px;
}
.context select {
  flex: 1;
  min-width: 0;
  width: 100%;
}
.form-input {
  max-width: 100%;
}
nav {
  border-bottom: 1px solid var(--border);
  margin: 0 0 20px;
  gap: 18px;
}
nav button {
  cursor: pointer;
  background: none;
  color: var(--text-secondary);
  border: none;
  border-bottom: 2px solid transparent;
  font: inherit;
  padding: 8px 3px 11px;
}
nav button[aria-pressed='true'] {
  color: var(--accent);
  border-bottom-color: currentColor;
  font-weight: 600;
}
.cert-fields {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.cert-fields small {
  grid-column: 1/-1;
}
.cert-fields strong,
.cert-fields input {
  display: block;
  width: 100%;
  margin-top: 8px;
}
.cert-fields strong {
  font-size: 21px;
}
.formula {
  margin-top: 18px;
  font-weight: 600;
}
.estimate-totals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  padding: 15px 16px;
  gap: 10px;
  margin-top: 15px;
  background: var(--accent-light);
  border-radius: 12px;
}
.estimate-totals b {
  display: block;
  font-size: clamp(15px, 2vw, 21px);
  margin-top: 6px;
}
.estimate-totals div:last-child {
  text-align: right;
}
.warning,
.increase {
  color: var(--warning);
}
.warning {
  margin-top: 12px;
}
.prior,
p,
small,
.footer-note {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.65;
}
p {
  margin: 10px 0;
}
.footer-note {
  margin-right: auto;
  align-self: center;
}
article {
  border-top: 1px solid var(--border);
  padding: 12px 0;
  line-height: 1.8;
}
.row {
  justify-content: space-between;
}
h4 {
  margin: 0;
  font-size: 16px;
}
@media (max-width: 620px) {
  .cert-fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .context small {
    order: 3;
    width: 100%;
  }
  .footer-note {
    width: 100%;
  }
  .estimate-totals {
    grid-template-columns: 1fr;
    padding: 12px;
  }
  .estimate-totals > div {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
  }
  .estimate-totals b {
    margin-top: 0;
  }
}
</style>
