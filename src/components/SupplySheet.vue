<script setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { get, post } from '../services/http.js'
import { getAuthSession, getUserInfo } from '../utils/auth-constants.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import {
  blankSupply,
  emptySupply,
  gearOptions,
  openSupplyList,
  prepareSupplySave,
  readSupplyFile,
  summarizeSupplies,
  supplyColumns,
  supplyLimit,
  supplyLists
} from '../utils/supplySheet.js'
import CostLookup from './CostLookup.vue'
import SheetActions from './SheetActions.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({ project: { type: Object, default: null } })
const projectId = computed(() => String(props.project?.id || ''))
const { confirm } = useConfirmDialog()
const session = getAuthSession()
let active = true
const current = () => active && session === getAuthSession()
const catalog = shallowRef(null)
const original = shallowRef(null)
const legacy = ref(false)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const access = ref('')
const canEstimate = ref(false)
const gearSearch = ref('')
const picker = ref(null)
const table = ref(null)
const page = ref(0)
const size = 24
const title = ref('物料清单')
let seq = 0
const keyed = row => ({ ...row, key: ++seq })
const lines = ref([keyed(blankSupply())])
const visible = computed(() => lines.value.slice(page.value * size, (page.value + 1) * size))
const index = offset => page.value * size + offset
const pages = computed(() => Math.ceil(lines.value.length / size))
const gear = computed(() => gearOptions(catalog.value?.knowledge))
const hasGearLibrary = computed(
  () =>
    catalog.value && (catalog.value.knowledge.libraries?.some(lib => lib.id === 'lib_gear') ?? true)
)
const choices = computed(() => supplyLists(catalog.value?.knowledge, projectId.value))
const summary = computed(() => summarizeSupplies(lines.value))
const issue = computed(() => summary.value.errors[0])
const unavailable = computed(() => busy.value || !summary.value.rows.length || !!issue.value)
const filename = computed(() =>
  [props.project?.name, title.value.trim() || '物料清单'].filter(Boolean).join('-')
)
const snapshot = () => JSON.stringify([title.value, lines.value.filter(line => !emptySupply(line))])
let initial = snapshot()
const dirty = () => snapshot() !== initial
const register = inject('registerSheetGuard', null)
const unregister = register?.(() => busy.value || dirty())
onBeforeUnmount(() => {
  active = false
  unregister?.()
})

async function load() {
  if (busy.value || loading.value) return
  loading.value = true
  canEstimate.value = false
  catalog.value = null
  access.value = error.value = notice.value = ''
  try {
    const { permissions } = await get('/api/permissions/me')
    if (!current()) return
    const rights = permissions?.knowledge || []
    canEstimate.value = ['view', 'edit'].every(right => permissions?.finances?.includes(right)) &&
      !!permissions?.projects?.includes('view') && rights.includes('view')
    if (!rights.includes('view')) {
      access.value = '当前账号可临时整理和导出。读取、保存清单需要业务资料库权限。'
      return
    }
    const { data } = await get('/api/data/load?sections=knowledge')
    if (!current()) return
    const revision = data?._revisions?.knowledge
    if (!revision || !data?.knowledge || Array.isArray(data.knowledge))
      throw new Error('无法读取业务资料库，请刷新资料后重试')
    const canEdit = rights.includes('edit')
    catalog.value = { revision, knowledge: data.knowledge, canEdit }
    if (!canEdit) access.value = '资料库只读，可套用清单、临时修改并导出。'
  } catch (e) {
    if (current()) access.value = `${e.message || '读取失败'}。仍可临时整理和导出。`
  } finally {
    loading.value = false
  }
}
onMounted(load)

function clearFeedback() {
  notice.value = error.value = ''
}
function focusRow(i) {
  page.value = Math.floor(i / size)
  nextTick(() =>
    table.value?.querySelectorAll('tbody tr')[i % size]?.querySelector('input')?.focus()
  )
}
function append(rows, replaceEmpty = true) {
  const keep = replaceEmpty ? lines.value.filter(line => !emptySupply(line)) : lines.value
  if (keep.length + rows.length > supplyLimit) throw new Error('一张清单最多 1000 项，请分开整理')
  lines.value = [...keep, ...rows.map(keyed)]
  focusRow(keep.length)
}
function addGear(option) {
  gearSearch.value = ''
  clearFeedback()
  try {
    append([option.row])
    notice.value = `已加入「${option.label}」，请核对需要的数量。此操作不扣减库存。`
  } catch (e) {
    error.value = e.message
  }
}
function remove(i) {
  clearFeedback()
  lines.value.splice(i, 1)
  if (!lines.value.length) lines.value.push(keyed(blankSupply()))
  page.value = Math.min(page.value, pages.value - 1)
}
async function open(record = null) {
  if (busy.value) return
  clearFeedback()
  try {
    const editing = record && choices.value.project.includes(record)
    const list = record ? openSupplyList(record, editing ? projectId.value : '') : null
    if (
      dirty() &&
      !(await confirm({
        title: '替换当前清单？',
        message: '当前清单有未保存的修改。继续后将清空这些修改。',
        confirmText: record ? '打开所选清单' : '新建清单',
        cancelText: '继续编辑'
      }))
    )
      return
    if (!current()) return
    original.value = editing ? record : null
    title.value = record?.title || '物料清单'
    lines.value = (list?.lines || [blankSupply()]).map(keyed)
    legacy.value = !!editing && list.hasLegacyColumns
    page.value = 0
    initial = snapshot()
    if (record && !editing) notice.value = '已套用常用清单，修改只影响当前表格。'
  } catch (e) {
    error.value = `无法打开这份清单，当前明细已保留。${e.message}`
  }
}
function choose(event) {
  const select = event.target
  const record = [...choices.value.project, ...choices.value.common].find(
    item => String(item.id) === select.value
  )
  select.value = ''
  if (record) open(record)
}

async function save(shared, copy = false) {
  const scope = catalog.value
  if (!scope?.canEdit || unavailable.value || !current()) return
  clearFeedback()
  busy.value = true
  try {
    const user = getUserInfo()
    const { next, record } = prepareSupplySave(scope.knowledge, {
      lines: lines.value,
      title: title.value,
      project: shared ? null : props.project,
      original: shared || copy ? null : original.value,
      author: user?.realName || user?.real_name || user?.username || ''
    })
    const response = await post('/api/data/save', {
      _snapshot: true,
      _revisions: { knowledge: scope.revision },
      knowledge: next
    })
    if (!current()) return
    if (!response?.success) throw new Error('保存失败，请刷新资料后重试')
    const revision = response._revisions?.knowledge
    catalog.value = revision ? { ...scope, knowledge: next, revision } : null
    const hasNotes = summary.value.data.some(row => row.note)
    if (!shared) {
      original.value = record
      legacy.value = false
    }
    if (!shared || (!hasNotes && !original.value)) initial = snapshot()
    notice.value = shared
      ? '已存为常用清单，可在其他项目套用。项目关联和备注未带入。'
      : '已保存到本项目，可在「已有清单」中打开。'
    window.dispatchEvent(
      new CustomEvent('workbench:entries-saved', { detail: { libraryId: record.type } })
    )
    void post('/api/audit-logs', {
      action: 'save_supply_list',
      actionType:
        !shared && !copy && !!scope.knowledge[record.type]?.some(r => r.id === record.id)
          ? 'update'
          : 'create',
      target: '业务资料库',
      description: `保存物料清单 · ${summary.value.data.length} 项`,
      userName: user?.username || '系统'
    }).catch(() => {})
  } catch (e) {
    if (current())
      error.value = e.message.includes('其他操作修改')
        ? '资料库已变化，本次未保存。当前明细已保留，请点「刷新资料」核对后再保存。'
        : e.message
  } finally {
    busy.value = false
  }
}

async function importFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || busy.value) return
  clearFeedback()
  busy.value = true
  try {
    const { lines: incoming, ignored } = await readSupplyFile(file)
    if (!current()) return
    const count = lines.value.filter(row => !emptySupply(row)).length
    if (
      (count || ignored.length) &&
      !(await confirm({
        title: `加入 ${incoming.length} 项物料？`,
        message:
          (count ? `原有 ${count} 项全部保留，相同物料也会另加一行。` : '') +
          (ignored.length ? `以下列不会导入：${ignored.join('、')}` : ''),
        confirmText: '加入当前清单'
      }))
    )
      return
    if (!current()) return
    append(incoming)
    notice.value = `已加入 ${incoming.length} 项，核对后可保存或导出。`
  } catch (e) {
    error.value = `导入未完成，原清单已保留。${e.message}`
  } finally {
    busy.value = false
  }
}

async function downloadTemplate() {
  clearFeedback()
  try {
    const { buildImportWorkbook } = await import('../services/importWorkbook.js')
    if (!current()) return
    const columns = [1, 2, 3, 4, 5].map(i => ({
      label: supplyColumns[i],
      width: i === 1 || i === 5 ? 30 : 18,
      type: i === 4 ? 'number' : 'text',
      hint: i === 1 ? '请填写物料名称，每行一种。' : undefined
    }))
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([buildImportWorkbook(columns, '物料清单')]))
    link.download = '物料清单模板.xlsx'
    try {
      link.click()
    } finally {
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }
  } catch (e) {
    error.value = e.message
  }
}
</script>

<template>
  <section class="supply" aria-label="编辑物料清单">
    <div class="bar shelf">
      <input
        v-model="title"
        class="form-input title"
        aria-label="清单名称"
        placeholder="填写清单名称"
        maxlength="100"
        :disabled="busy"
        @input="clearFeedback"
      />
      <button class="btn-secondary btn-sm" :disabled="busy" @click="open()">新建清单</button>
      <select
        v-if="catalog"
        aria-label="已有清单"
        class="form-input lists"
        :disabled="busy || !(choices.project.length || choices.common.length)"
        @change="choose"
      >
        <option value="" disabled selected>
          已有清单 · {{ choices.project.length + choices.common.length }}
        </option>
        <optgroup v-if="choices.project.length" label="打开本项目清单">
          <option v-for="item in choices.project" :key="item.id" :value="item.id">
            {{ item.title }}
          </option>
        </optgroup>
        <optgroup v-if="choices.common.length" label="套用常用清单">
          <option v-for="item in choices.common" :key="item.id" :value="item.id">
            {{ item.title }}
          </option>
        </optgroup>
      </select>
      <button class="btn-text refresh" :disabled="loading || busy" @click="load">
        <WorkspaceIcon name="refresh" :size="14" />{{ loading ? '读取中…' : '刷新资料' }}
      </button>
      <RouterLink v-if="original && projectId && canEstimate && !unavailable && !dirty()"
        class="btn-secondary btn-sm" :to="{ path: '/finance/costs', query: { project: projectId,
          estimate: 'supply', list: original.id } }">测算物料成本</RouterLink>
      <div v-if="catalog?.canEdit" class="bar push">
        <button
          v-if="original"
          class="btn-secondary btn-sm"
          :disabled="unavailable"
          @click="save(false, true)"
        >
          另存为新清单
        </button>
        <button class="btn-secondary btn-sm" :disabled="unavailable" @click="save(true)">
          存为常用
        </button>
        <button
          v-if="projectId"
          class="btn-primary btn-sm"
          :disabled="unavailable"
          @click="save(false)"
        >
          {{ original ? '保存修改' : '保存到项目' }}
        </button>
      </div>
    </div>
    <p v-if="access" class="hint">{{ access }}</p>
    <p v-else-if="catalog?.canEdit && legacy" class="hint">
      旧版清单已按新格式打开。保存修改只保留当前显示的列，需要保留原表可选择「另存为新清单」。
    </p>
    <p v-else-if="catalog?.canEdit" class="hint">
      常用清单跨项目共享，只带名称、规格、单位和数量。{{
        projectId ? '项目清单可另外保留备注。' : '选择项目后可保存专属清单。'
      }}
    </p>
    <div class="gridbox">
      <div class="bar tools">
        <CostLookup
          v-if="gear.length"
          v-model="gearSearch"
          aria-label="从设备物料库选入"
          class="form-input gear"
          :disabled="busy"
          :options="gear"
          placeholder="查找设备物料，选中即加入"
          @pick="addGear"
        />
        <RouterLink
          v-else-if="hasGearLibrary"
          class="btn-text"
          :to="{ name: 'Library', params: { libraryId: 'lib_gear' } }"
        >
          <WorkspaceIcon name="parcel" :size="15" />管理设备物料
        </RouterLink>
        <input
          ref="picker"
          type="file"
          accept=".xlsx,.xls,.csv"
          hidden
          aria-label="选择物料清单文件"
          @change="importFile"
        />
        <button class="btn-secondary btn-sm" :disabled="busy" @click="picker.click()">
          <WorkspaceIcon name="upload" :size="15" />导入 Excel / CSV
        </button>
        <button class="btn-text" :disabled="busy" @click="downloadTemplate">下载模板</button>
        <span class="hint push">数量需大于 0，可保留两位小数。</span>
      </div>
      <p v-if="error" role="alert" class="feedback problem">{{ error }}</p>
      <p v-else-if="notice" role="status" class="feedback">{{ notice }}</p>
      <div ref="table" class="scroller">
        <table aria-label="物料明细" @input="clearFeedback">
          <thead>
            <tr>
              <th v-for="col in supplyColumns" :key="col">{{ col }}</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in visible" :key="row.key">
              <td>{{ index(i) + 1 }}</td>
              <td>
                <input
                  v-model="row.name"
                  :disabled="busy"
                  maxlength="200"
                  :aria-label="'第 ' + (index(i) + 1) + ' 行物料名称'"
                  placeholder="输入名称"
                />
              </td>
              <td>
                <input
                  v-model="row.model"
                  :disabled="busy"
                  maxlength="200"
                  :aria-label="'第 ' + (index(i) + 1) + ' 行规格型号'"
                />
              </td>
              <td>
                <input
                  v-model="row.unit"
                  :disabled="busy"
                  maxlength="24"
                  :aria-label="'第 ' + (index(i) + 1) + ' 行单位'"
                  placeholder="个"
                />
              </td>
              <td>
                <input
                  v-model="row.qty"
                  :disabled="busy"
                  inputmode="decimal"
                  :aria-label="'第 ' + (index(i) + 1) + ' 行数量'"
                />
              </td>
              <td>
                <textarea
                  v-model="row.note"
                  rows="1"
                  :disabled="busy"
                  maxlength="500"
                  :aria-label="'第 ' + (index(i) + 1) + ' 行备注'"
                ></textarea>
              </td>
              <td>
                <button
                  class="btn-text"
                  :aria-label="'移除第 ' + (index(i) + 1) + ' 行'"
                  :disabled="busy"
                  @click="remove(index(i))"
                >
                  移除
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="bar tools">
        <button
          class="btn-text"
          :disabled="busy || lines.length >= supplyLimit"
          @click="append([blankSupply()], false)"
        >
          <WorkspaceIcon name="plus" :size="15" />添加物料
        </button>
        <div v-if="pages > 1" class="bar">
          <button class="btn-text" :disabled="!page" @click="page--">上一页</button>
          <span class="hint">{{ page + 1 }} / {{ pages }}</span>
          <button class="btn-text" :disabled="page + 1 >= pages" @click="page++">下一页</button>
        </div>
        <button v-if="issue" class="btn-text problem" @click="focusRow(issue.index)">
          第 {{ issue.index + 1 }} 行 · {{ issue.message }}
        </button>
        <div v-else class="bar push" role="group" aria-label="数量汇总">
          <span class="hint">共 {{ summary.rows.length }} 项</span>
          <strong v-for="item in summary.quantities" :key="item.unit">
            {{ item.qty }} {{ item.unit || '（未填单位）' }}
          </strong>
        </div>
      </div>
    </div>
    <SheetActions
      kind="supplies"
      :project-id="projectId"
      :title="filename"
      :columns="supplyColumns"
      :rows="summary.rows"
      :disabled="unavailable"
    />
  </section>
</template>

<style scoped>
.supply {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
}
.bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.bar > * {
  max-width: 100%;
}
.bar .form-input {
  width: auto;
  min-width: 0;
  flex: 0 1 200px;
}
.bar .title {
  width: 210px;
  font-weight: 650;
  font-size: 15px;
}
.bar :deep(.gear) {
  flex-basis: 240px;
}
.hint {
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
}
.push {
  margin-left: auto;
}
.gridbox {
  background: var(--surface);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  overflow: hidden;
}
.tools {
  padding: 12px 16px;
}
.feedback {
  background: var(--accent-light);
  color: var(--accent);
  font-size: 13px;
  margin: 0;
  padding: 10px 16px;
  overflow-wrap: anywhere;
}
.problem {
  color: var(--danger, #bd443b);
}
.scroller {
  max-height: 55vh;
  overflow: auto;
  border-block: 1px solid var(--border-color);
}
table {
  width: 100%;
  min-width: 665px;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 13px;
}
th,
td {
  text-align: left;
  padding: 6px;
  vertical-align: middle;
}
tr + tr {
  border-top: 1px solid var(--border-color);
}
th {
  position: sticky;
  top: 0;
  padding: 10px;
  background: color-mix(in srgb, var(--text-secondary) 6%, var(--surface));
  color: var(--text-secondary);
}
th:first-child,
td:first-child {
  width: 54px;
  text-align: center;
  color: var(--text-secondary);
}
th:nth-child(4) {
  width: 80px;
}
th:nth-child(5) {
  width: 100px;
}
th:last-child {
  width: 65px;
}
td :is(input, textarea) {
  font: inherit;
  color: inherit;
  background: transparent;
  width: 100%;
  padding: 7px;
  border: 1px solid var(--border-color);
  border-radius: 7px;
  box-sizing: border-box;
  min-width: 0;
  min-height: 36px;
  vertical-align: middle;
}
td textarea {
  resize: vertical;
}
td :is(input, textarea):focus {
  outline: 2px solid var(--accent);
  outline-offset: -1px;
  background: var(--surface);
}
strong {
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  color: var(--accent);
  font-size: 16px;
}
.btn-text {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font: inherit;
  font-size: 13px;
  font-weight: 550;
  border: 0;
  border-radius: 7px;
  background: transparent;
  text-decoration: none;
  cursor: pointer;
  min-height: 32px;
  padding: 5px 8px;
}
.btn-text:not(.problem) {
  color: var(--accent);
}
.btn-text:hover:not(:disabled) {
  background: var(--accent-light);
}
td .btn-text:hover:not(:disabled) {
  color: var(--danger);
  background: var(--danger-light);
}
.btn-text:disabled {
  cursor: not-allowed;
}
@media (max-width: 700px) {
  .push {
    margin-left: 0;
  }
  .tools {
    padding: 10px;
  }
  .bar .form-input {
    flex: 1 1 180px;
  }
}
</style>
