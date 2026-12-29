<template>
  <Modal show title="常用资料库" size="xlarge" :close-on-overlay="false" @close="close">
    <div class="library" :class="{ editing: !!draft }">
      <div class="toolbar">
        <div class="tabs" aria-label="资料类型">
          <button
            v-for="type in kinds"
            :key="type"
            type="button"
            :disabled="busy"
            :aria-pressed="kind === type"
            @click="switchKind(type)"
          >
            {{ type }}
          </button>
        </div>
        <button v-if="canEdit" class="btn-secondary" type="button" :disabled="busy" @click="create">
          ＋ 新增{{ kind }}
        </button>
      </div>
      <div class="panes">
        <section class="directory">
          <input
            ref="search"
            v-model="query"
            class="form-input"
            type="search"
            aria-label="搜索资料"
            :placeholder="kind === '人才' ? '搜索姓名、岗位、识别标签…' : '搜索名称、分类、关键词…'"
          />
          <div class="list-tools">
            <span>{{ matches.length }} 条</span>
            <label><input type="checkbox" v-model="showArchived" /> 显示已停用</label>
          </div>
          <div ref="scrollBox" class="entries">
            <button
              v-for="entry in matches.slice(0, limit)"
              :key="entry.id"
              type="button"
              class="entry"
              :disabled="busy"
              :aria-pressed="entry.id === draft?.id"
              @click="open(entry.item)"
            >
              <span class="row">
                <b>{{ entry.label }}</b>
                <small v-if="entry.item.archived">已停用</small>
                <small v-else-if="entry.item.historical">历史</small>
                <span v-if="entry.item.rates?.length" class="price">
                  {{ entry.item.rates.length + (entry.item.unit ? 1 : 0) }} 个报价
                </span>
                <span v-else-if="entry.item.unit" class="price"
                  >{{ money(cents(entry.item.unit))
                  }}{{ kind === '人才' ? ' / ' + (entry.item.chargeUnit || '天') : '' }}</span
                >
              </span>
              <span v-if="entry.detail" class="detail">{{ entry.detail }}</span>
            </button>
            <button
              v-if="matches.length > limit"
              type="button"
              class="btn-text"
              @click="limit += pageSize"
            >
              显示更多
            </button>
            <p class="empty" v-if="!matches.length">
              {{ query ? '没有匹配的资料' : '暂无' + kind + '资料' }}
            </p>
          </div>
        </section>
        <form v-if="draft" id="library-edit" ref="editor" @submit.prevent="submit">
          <div class="row">
            <button class="btn-text back" type="button" :disabled="busy" @click="back">
              ← 列表
            </button>
            <h4>{{ isNew ? '新增' + kind : kind + '资料' }}</h4>
            <span v-if="draft.archived" class="detail">已停用</span>
            <span v-else-if="historical" class="detail">来自历史明细</span>
          </div>
          <fieldset :disabled="!canEdit || busy">
            <label>
              {{ kind === '人才' ? '姓名' : kind + '名称' }}
              <input
                ref="nameField"
                class="form-input"
                required
                v-model.trim="draft.name"
                maxlength="80"
              />
            </label>
            <label>
              识别标签
              <input
                class="form-input"
                v-model.trim="draft.alias"
                maxlength="120"
                :placeholder="kind === '人才' ? '机构、简称或内部编号' : '别称或关键词'"
                :aria-invalid="ambiguous"
              />
            </label>
            <p v-if="sameNames.length" class="full" :class="{ problem: ambiguous }">
              已有同名{{ kind }}，请用不同的识别标签区分。
            </p>
            <label v-if="kind !== '商户'">
              {{ kind === '人才' ? '岗位' : '费用摘要' }}
              <input
                class="form-input"
                v-model.trim="draft.title"
                :required="!!draft.rates?.length"
                maxlength="300"
                :placeholder="kind === '人才' ? '例如 摄影、主持' : '选填'"
              />
            </label>
            <label>
              费用分类
              <CostLookup
                class="form-input"
                v-model.trim="draft.category"
                :options="categoryOptions"
                maxlength="80"
                placeholder="可选择或手填"
              />
            </label>
            <label v-if="kind !== '商户'">
              参考单价（元）
              <input
                class="form-input"
                v-model="draft.unit"
                type="number"
                min="0.01"
                step="0.01"
                max="9999999999"
                placeholder="选填"
              />
            </label>
            <label v-if="kind === '人才'">
              计费单位
              <select class="form-input" v-model="draft.chargeUnit" aria-label="计费单位">
                <option v-for="basis in chargeUnits" :key="basis" :value="basis">
                  按{{ basis }}
                </option>
              </select>
            </label>
            <template v-if="kind === '人才'">
              <div v-for="(rate, i) in draft.rates" :key="i" class="full rate">
                <label>
                  岗位 {{ i + 2 }}
                  <input
                    class="form-input"
                    v-model.trim="rate.title"
                    required
                    maxlength="80"
                    placeholder="例如 后期剪辑"
                  />
                </label>
                <label>
                  费用分类 {{ i + 2 }}
                  <CostLookup
                    class="form-input"
                    v-model.trim="rate.category"
                    :options="categoryOptions"
                    maxlength="80"
                    :placeholder="draft.category || '沿用主岗位分类'"
                  />
                </label>
                <label>
                  单价 {{ i + 2 }}（元）
                  <input
                    class="form-input"
                    v-model="rate.unit"
                    type="number"
                    required
                    min="0.01"
                    max="9999999999"
                    step="0.01"
                  />
                </label>
                <label>
                  计费单位 {{ i + 2 }}
                  <select
                    class="form-input"
                    v-model="rate.chargeUnit"
                    :aria-label="'计费单位 ' + (i + 2)"
                  >
                    <option v-for="basis in chargeUnits" :key="basis" :value="basis">
                      按{{ basis }}
                    </option>
                  </select>
                </label>
                <button
                  v-if="canEdit"
                  type="button"
                  class="btn-text remove full"
                  @click="draft.rates.splice(i, 1)"
                >
                  移除岗位 {{ i + 2 }}
                </button>
              </div>
              <div v-if="canEdit" class="row full quote-actions">
                <button
                  class="btn-text"
                  type="button"
                  :disabled="draft.rates.length >= 30"
                  @click="addRate"
                >
                  ＋ 添加岗位
                </button>
                <span class="detail">同一岗位可按不同单位报价</span>
              </div>
              <p v-if="rateProblem" class="full problem" role="alert">{{ rateProblem }}</p>
            </template>
            <label v-if="kind === '费用'">
              常用商户
              <CostLookup
                class="form-input"
                v-model.trim="draft.vendor"
                :options="vendorOptions"
                maxlength="120"
                placeholder="可选择或手填"
              />
            </label>
            <label class="full">
              备注
              <textarea
                class="form-input"
                v-model.trim="draft.note"
                rows="2"
                maxlength="300"
                placeholder="请勿填写身份证号、银行卡号等敏感信息"
              ></textarea>
            </label>
          </fieldset>
          <p>
            {{
              draft.archived
                ? '恢复后可再次在录入时选用。'
                : '资料可跨项目使用，修改或停用不会改写历史单据。'
            }}
          </p>
        </form>
        <div v-else class="intro">
          <WorkspaceIcon
            :name="kind === '人才' ? 'team' : kind === '费用' ? 'expense' : 'building'"
            :size="32"
          />
          <h4>选择{{ kind }}查看资料</h4>
          <p>
            带「历史」标记的条目来自已有单据。{{
              canEdit ? '可以直接补全，保存后跨项目选用。' : ''
            }}
          </p>
        </div>
      </div>
    </div>
    <template #footer>
      <span v-if="error" class="problem full" role="alert">{{ error }}</span>
      <button
        v-if="canEdit && draft && !isNew"
        class="btn-text toggle"
        type="button"
        :disabled="busy || dirty || (draft.archived && ambiguous)"
        @click="toggle"
      >
        {{ draft.archived ? '恢复' : '停用' }}
      </button>
      <button class="btn-secondary" type="button" :disabled="busy" @click="close">完成</button>
      <button
        v-if="canEdit && draft"
        form="library-edit"
        type="submit"
        class="btn-primary"
        :disabled="!canSave"
      >
        {{ busy ? '保存中…' : '保存资料' }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Modal from './Modal.vue'
import CostLookup from './CostLookup.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { rankCosts } from '../utils/costSearch.js'
import { chargeUnits, rateError } from '../utils/costCatalog.js'
import { categories, cents, money } from '../utils/costs.js'

const props = defineProps({
  initialKind: { type: String, default: '人才' },
  items: { type: Array, default: () => [] },
  busy: Boolean,
  canEdit: Boolean,
  error: String,
  savedId: String,
  saveToken: Number
})
const emit = defineEmits(['close', 'save'])
const { confirm } = useConfirmDialog()
const kinds = ['人才', '费用', '商户']
const pageSize = 40
const limit = ref(pageSize)
const kind = ref(kinds.includes(props.initialKind) ? props.initialKind : '人才')
const search = ref(null)
const nameField = ref(null)
const editor = ref(null)
const scrollBox = ref(null)
const query = ref('')
const showArchived = ref(false)
const draft = ref(null)
const isNew = ref(false)
const historical = ref(false)
const baseline = ref('')
const dirty = computed(() => !!draft.value && baseline.value !== JSON.stringify(draft.value))
const norm = value => (value || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase()

const entries = computed(() =>
  props.items
    .filter(item => item.kind === kind.value && (!item.archived || showArchived.value))
    .map(item => ({
      id: item.id,
      label: item.name,
      item,
      detail: [
        ...new Set(
          [
            item.alias,
            item.title,
            ...(item.rates || []).map(rate => rate.title),
            item.category,
            item.vendor
          ].filter(v => v && v !== item.name)
        )
      ].join(' · '),
      keywords: [
        item.note,
        item.chargeUnit,
        ...(item.rates || []).flatMap(r => [r.category, r.chargeUnit])
      ]
        .filter(Boolean)
        .join(' '),
      priority: item.archived ? 0 : item.historical ? 30 : 80
    }))
)
const matches = computed(() => rankCosts(entries.value, query.value, Infinity))
watch([kind, query, showArchived], () => {
  limit.value = pageSize
  if (scrollBox.value) scrollBox.value.scrollTop = 0
})
function options(labels) {
  return [...new Set(labels.filter(Boolean))].map(label => ({
    id: label,
    label,
    detail: '',
    keywords: '',
    priority: 0
  }))
}
const active = computed(() =>
  props.items.filter(item => kinds.includes(item.kind) && !item.archived)
)
const categoryOptions = computed(() =>
  options([
    ...active.value.flatMap(item => [item.category, ...(item.rates || []).map(r => r.category)]),
    ...categories
  ])
)
const vendorOptions = computed(() =>
  options(active.value.filter(item => item.kind === '商户').map(item => item.name))
)
const sameNames = computed(() => {
  const d = draft.value
  if (!d?.name) return []
  const target = norm(d.name)
  return active.value.filter(
    item => item.kind === d.kind && item.id !== d.id && norm(item.name) === target
  )
})
const ambiguous = computed(
  () =>
    sameNames.value.length > 0 &&
    (!norm(draft.value.alias) ||
      sameNames.value.some(item => norm(item.alias) === norm(draft.value.alias)))
)
const rateProblem = computed(() => rateError(draft.value))
const canSave = computed(
  () =>
    props.canEdit &&
    !props.busy &&
    !!draft.value?.name &&
    !rateProblem.value &&
    (!ambiguous.value || draft.value.archived) &&
    (historical.value || isNew.value || dirty.value)
)

function fields(item) {
  const result = {
    id: item.id,
    kind: item.kind,
    name: item.name || '',
    alias: item.alias || '',
    category: item.category || '',
    title: item.title || '',
    vendor: item.vendor || '',
    unit: item.unit ?? '',
    note: item.note || '',
    archived: !!item.archived
  }
  if (item.kind === '人才') {
    result.chargeUnit = item.chargeUnit || '天'
    result.rates = (item.rates || []).map(rate => ({
      title: rate.title,
      category: rate.category || '',
      unit: rate.unit,
      chargeUnit: rate.chargeUnit
    }))
  }
  return result
}
function addRate() {
  if (draft.value.rates.length >= 30) return
  draft.value.rates.push({ title: '', category: '', unit: '', chargeUnit: '天' })
  nextTick(() => {
    const inputs = editor.value?.querySelectorAll('.rate label:first-child input')
    inputs?.item(inputs.length - 1)?.focus()
  })
}
function setDraft(item, fresh = false) {
  draft.value = fields(item)
  isNew.value = fresh
  historical.value = !!item.historical
  baseline.value = JSON.stringify(draft.value)
}
async function mayLeave() {
  if (props.busy) return false
  if (!dirty.value) return true
  return confirm({
    title: '放弃资料修改？',
    message: '尚未保存的资料将丢失。',
    confirmText: '放弃修改',
    cancelText: '继续填写'
  })
}
onBeforeRouteLeave(mayLeave)
async function switchKind(type) {
  if (kind.value === type || !(await mayLeave())) return
  kind.value = type
  draft.value = null
  query.value = ''
  nextTick(() => search.value?.focus())
}
async function create() {
  if (!props.canEdit || !(await mayLeave())) return
  const id = `lib-${[...crypto.getRandomValues(new Uint8Array(16))]
    .map(n => n.toString(16).padStart(2, '0'))
    .join('')}`
  setDraft({ id, kind: kind.value, name: query.value.trim().slice(0, 80) }, true)
  nextTick(() => {
    nameField.value?.focus()
    nameField.value?.select()
  })
}
async function open(item) {
  if (item.id === draft.value?.id || !(await mayLeave())) return
  setDraft(item)
  if (props.canEdit) nextTick(() => nameField.value?.focus())
}
async function back() {
  if (!(await mayLeave())) return
  draft.value = null
  nextTick(() => search.value?.focus())
}
async function close() {
  if (await mayLeave()) emit('close')
}
function send(archived) {
  const item = fields(draft.value)
  item.unit = item.unit === '' ? null : Number(item.unit)
  if (!item.rates?.length) delete item.rates
  else for (const rate of item.rates) rate.unit = Number(rate.unit)
  emit('save', { ...item, archived })
}
function submit() {
  if (canSave.value) send(draft.value.archived)
}
function toggle() {
  if (!props.canEdit || props.busy || dirty.value || isNew.value || !draft.value) return
  if (draft.value.archived && ambiguous.value) return
  send(!draft.value.archived)
}
watch(
  () => props.saveToken,
  () => {
    const saved = props.items.find(item => item.id === (props.savedId || draft.value?.id))
    if (!saved) return
    if (saved.archived) showArchived.value = true
    if (!matches.value.some(entry => entry.id === saved.id)) query.value = ''
    setDraft(saved)
  }
)
</script>

<style scoped>
.btn-text {
  background: none;
  border: 0;
  color: var(--accent);
  cursor: pointer;
  font-size: 13px;
  padding: 8px 0;
}
.btn-text:enabled:hover {
  text-decoration: underline;
}
.library,
.directory,
form,
fieldset,
fieldset label {
  display: grid;
  min-width: 0;
  gap: 14px;
}
.toolbar,
.tabs,
.list-tools,
.row,
.list-tools label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.toolbar,
.list-tools {
  justify-content: space-between;
}
.tabs {
  padding: 4px;
  gap: 3px;
  background: var(--bg-primary);
  border-radius: 12px;
}
.tabs button,
.entry {
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  border-radius: 9px;
  text-align: left;
  padding: 6px 16px;
  font: inherit;
  cursor: pointer;
}
.tabs button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
}
.panes {
  display: grid;
  grid-template-columns: minmax(230px, 2fr) minmax(0, 3fr);
  gap: 20px;
}
.rate {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: var(--surface);
}
.rate .remove {
  justify-self: end;
  color: var(--danger);
  padding: 0;
}
.quote-actions {
  justify-content: space-between;
}
.directory {
  align-content: start;
  gap: 10px;
}
.entries {
  max-height: min(45vh, 390px);
  overflow: auto;
  display: grid;
  gap: 5px;
}
.entry {
  display: grid;
  min-width: 0;
  gap: 4px;
  padding: 10px;
}
.entry:hover {
  background: var(--bg-primary);
}
.entry[aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-light);
  border-color: var(--accent);
}
.entry b {
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.price {
  margin-left: auto;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.detail,
.list-tools,
p,
fieldset label {
  font-size: 13px;
  color: var(--text-secondary);
}
.entry .detail {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
form,
.intro {
  align-content: start;
  background: var(--bg-primary);
  border-radius: 14px;
  padding: 16px;
}
.intro {
  display: grid;
  gap: 12px;
  text-align: center;
  place-content: center;
  justify-items: center;
  color: var(--accent);
}
.intro p {
  max-width: 24em;
}
.intro h4,
.row h4,
p {
  margin: 0;
  line-height: 1.6;
}
.intro h4,
.row h4 {
  color: var(--text-primary);
}
fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
fieldset label {
  gap: 6px;
}
.full {
  grid-column: 1 / -1;
  flex-basis: 100%;
}
.form-input {
  width: 100%;
  min-width: 0;
}
.empty {
  padding: 20px 0;
  text-align: center;
}
.problem {
  color: var(--danger);
  overflow-wrap: anywhere;
}
.toggle {
  margin-right: auto;
}
.back {
  display: none;
}
@media (max-width: 740px) {
  .panes {
    grid-template-columns: minmax(0, 1fr);
  }
  .intro,
  .editing .directory {
    display: none;
  }
  .back {
    display: inline-flex;
  }
  .entries {
    max-height: 46vh;
  }
  .tabs button {
    padding: 6px 10px;
  }
}
@media (max-width: 480px) {
  form {
    padding: 12px;
  }
  fieldset,
  .rate {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
