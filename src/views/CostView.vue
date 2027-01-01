<template>
  <div class="desk-page cost-page">
    <PageHeader title="成本与结算">
      <template #actions>
        <button class="btn-secondary" :disabled="!ready" @click="openLibrary">人才与费用库</button>
        <RouterLink
          :to="{ path: '/finance', query: { project: pid || undefined } }"
          class="btn-secondary"
          >收支流水</RouterLink
        >
        <button
          class="btn-secondary"
          :disabled="!ready || !exportRows.length || exporting"
          @click="download"
        >
          {{
            exporting
              ? '导出中…'
              : selected.length
                ? '导出所选明细'
                : active
                  ? '导出筛选明细'
                  : '导出核算表'
          }}
        </button>
      </template>
    </PageHeader>
    <p v-if="failure" role="alert">{{ failure }}</p>
    <p v-else-if="!ready">正在读取项目和收支…</p>
    <template v-else>
      <div class="toolbar">
        <select class="form-input" aria-label="核算项目" v-model="pid" @change="changeProject">
          <option value="">全部项目</option>
          <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>
        <RouterLink
          v-if="project"
          :to="{ path: '/reports', query: { project: pid, sheet: 'finance' } }"
          >项目看板 →</RouterLink
        >
        <span class="space"></span>
        <template v-if="editable && projects.length">
          <button class="btn-secondary" @click="openEstimate()">自动测算</button>
          <button
            v-for="kind in kinds"
            :key="kind"
            :class="kind === '报销' ? 'btn-primary' : 'btn-secondary'"
            @click="edit(kind)"
          >
            ＋ {{ kind }}
          </button>
        </template>
      </div>
      <div class="desk-metrics">
        <DeskMetric icon="chart" label="测算成本" :value="money(total.plan)" />
        <DeskMetric icon="calendar" label="未付合计（含待核对）" :value="money(total.due)" />
        <DeskMetric icon="expense" label="已付支出（含直接记账）" :value="money(total.paid)" />
        <DeskMetric
          icon="finance"
          label="收入扣除已付和未付"
          :value="money(total.income - total.paid - total.due)"
        />
      </div>
      <section class="panel">
        <div class="toolbar">
          <h3>项目核算</h3>
          <span>收入 {{ money(total.income) }}</span>
          <span>已付及未付 {{ money(cost) }}</span>
          <span v-if="budget != null" :class="{ over: cost > budget }"
            >预算 {{ money(budget) }} · {{ cost > budget ? '超出' : '剩余' }}
            {{ money(Math.abs(budget - cost)) }}</span
          >
          <span v-else>{{ project ? '项目未设置预算' : '选择单个项目查看预算余量' }}</span>
        </div>
        <div class="track" v-if="budget > 0">
          <div
            :style="{
              width: Math.min(100, (100 * cost) / budget) + '%',
              background: cost > budget ? 'var(--danger)' : 'var(--accent)'
            }"
          ></div>
        </div>
        <details v-if="groups.length">
          <summary>按费用分类对比 · {{ groups.length }} 类</summary>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>分类</th>
                  <th>收入</th>
                  <th>测算</th>
                  <th>未付</th>
                  <th>已付</th>
                  <th>测算减去已付及未付</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="g in groups" :key="g.name">
                  <td>
                    <button
                      v-if="detailCategories.has(g.name)"
                      class="link"
                      @click="drill({ category: g.name })"
                    >
                      {{ g.name }} →</button
                    ><template v-else>{{ g.name }}</template>
                  </td>
                  <td>{{ money(g.income) }}</td>
                  <td>{{ money(g.plan) }}</td>
                  <td>{{ money(g.due) }}</td>
                  <td>{{ money(g.paid) }}</td>
                  <td :class="{ over: g.plan < g.due + g.paid }">
                    {{ money(g.plan - g.due - g.paid) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
        <details v-if="people.length">
          <summary>按人结算 · {{ people.length }} 组</summary>
          <small>点姓名查看整组明细，点待核对或待付款金额选中对应明细。</small>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>项目</th>
                  <th>人员</th>
                  <th>类型</th>
                  <th v-for="bucket in personAmounts" :key="bucket.key">{{ bucket.label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="g in people" :key="g.key">
                  <td>{{ names.get(g.project) }}</td>
                  <td>
                    <button v-if="names.has(g.project)" class="link" @click="drillPerson(g)">
                      {{ g.person }} →
                    </button>
                    <template v-else>{{ g.person }}</template>
                  </td>
                  <td>{{ g.kind }}</td>
                  <td v-for="bucket in personAmounts" :key="bucket.key">
                    <button
                      v-if="g[bucket.key] && names.has(g.project)"
                      class="link"
                      :aria-label="personAmountLabel(g, bucket)"
                      @click="drillPerson(g, bucket.label)"
                    >
                      {{ money(g[bucket.key]) }} →
                    </button>
                    <template v-else>{{ money(g[bucket.key]) }}</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <section ref="queuePanel" class="panel">
        <div class="toolbar">
          <h3>结算明细</h3>
          <select v-model="filter.kind" aria-label="单据类型" class="form-input">
            <option :value="undefined">全部单据</option>
            <option v-for="k in kinds" :key="k">{{ k }}</option>
          </select>
          <input
            class="form-input"
            type="search"
            v-model.trim="filter.search"
            placeholder="人员、分类、凭证…"
            aria-label="查找结算明细"
          />
          <button class="btn-secondary" :aria-expanded="advanced" @click="advanced = !advanced">
            更多筛选{{ extraCount ? ' · ' + extraCount : '' }}
          </button>
          <button v-if="active" class="link" @click="clear">清除筛选</button>
        </div>
        <nav class="queue-tabs" aria-label="结算状态">
          <button
            v-for="tab in tabs"
            :key="tab.value"
            :aria-pressed="status === tab.value"
            @click="status = tab.value"
          >
            {{ tab.label }} <span>{{ tab.n }}</span>
          </button>
        </nav>
        <div v-if="advanced" class="toolbar advanced">
          <select
            v-for="f in selectors"
            :key="f.key"
            class="form-input"
            :aria-label="f.label"
            v-model="filter[f.key]"
            @change="changeFilter(f.key)"
          >
            <option :value="undefined">{{ f.label }}</option>
            <option v-for="v in options[f.options]" :key="v" :value="v">{{ v }}</option>
          </select>
          <label><input type="checkbox" v-model="filter.missing" /> 仅缺凭证的报销</label>
        </div>
        <div class="toolbar queue-info">
          <span v-if="item || filter.source" class="tag">{{
            item ? '定位指定单据' : '来源测算 · ' + sourceTitle
          }}</span>
          <span>{{ filtered.length }} 项</span>
          <span v-if="totals.actual">报销及工资 {{ money(totals.actual) }}</span>
          <span v-if="totals.plan">测算 {{ money(totals.plan) }}</span>
          <span class="space"></span>
          <button v-if="singleGroup && !selected.length" class="link" @click="selectAll">
            全选筛选结果
          </button>
          <span v-else-if="filtered.length && !selected.length"
            >勾选一项后可批选同项目、同状态的明细</span
          >
        </div>
        <div v-if="selected.length" class="batch toolbar">
          <b>已选 {{ selected.length }} 项 · {{ money(selectedTotal) }}</b>
          <button v-if="scope.length > selected.length" class="link" @click="selectAll">
            全选同组 {{ scope.length }} 项
          </button>
          <template v-if="editable">
            <template v-if="selectedStatus === '测算'">
              <button class="btn-primary" @click="convert('报销', selected)">批量转报销</button>
              <button class="btn-secondary" @click="convert('工资', selected)">批量转工资</button>
            </template>
            <button
              v-if="['待核对', '待付款'].includes(selectedStatus)"
              class="btn-primary"
              @click="transition(selected, selectedStatus === '待核对' ? '待付款' : '已付款')"
            >
              {{ selectedStatus === '待核对' ? '批量核对' : '登记付款' }}
            </button>
            <button
              v-if="selectedStatus === '待付款'"
              class="btn-secondary"
              @click="transition(selected, '待核对')"
            >
              批量退回
            </button>
          </template>
          <button class="link" @click="checked = new Set()">取消选择</button>
        </div>
        <div v-if="!filtered.length" class="empty-state">
          {{
            !projects.length
              ? '请先创建项目，再按项目登记成本。'
              : details.length
                ? '没有符合条件的明细'
                : '先添加测算，或直接登记报销和工资。'
          }}
        </div>
        <div v-else class="scroll">
          <table>
            <thead>
              <tr>
                <th>选择</th>
                <th>单据 / 日期</th>
                <th>项目 / 摘要</th>
                <th>人员 / 商户</th>
                <th>金额（元）</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in visible" :key="r.id">
                <td>
                  <input
                    type="checkbox"
                    v-model="checked"
                    :value="r.id"
                    :aria-label="'选择 ' + r.title"
                    :disabled="!selectable(r)"
                  />
                </td>
                <td>
                  {{ r.costDetail.kind }} · {{ r.category }}<small>{{ r.date }}</small>
                </td>
                <td>
                  <b>{{ r.title }}</b
                  ><small>{{ names.get(r.projectId) }} {{ r.costDetail.stage }}</small>
                  <small v-if="r.costDetail.memo">{{ r.costDetail.memo }}</small>
                  <small v-if="r.costDetail.estimate">
                    {{ estimateSource(r.costDetail.estimate) }} · {{ r.costDetail.estimate.capturedAt.slice(0, 16).replace('T', ' ') }}
                  </small>
                  <button
                    v-if="r.costDetail.planId"
                    class="link source-link"
                    @click="drill({ source: r.costDetail.planId })"
                  >
                    查看同源明细
                  </button>
                </td>
                <td>
                  {{ personName(r.costDetail) || '—' }} {{ r.costDetail.vendor
                  }}<small v-if="r.costDetail.occurred">消费 {{ r.costDetail.occurred }}</small
                  ><small>{{
                    r.costDetail.receipt || (r.costDetail.kind === '报销' ? '未登记凭证' : '')
                  }}</small>
                </td>
                <td class="num">
                  <b>{{ money(cents(r.amount)) }}</b
                  ><small v-if="r.costDetail.estimate">{{ estimateFormula(r.costDetail.estimate, r.costDetail.unit) }}</small>
                  <small v-else-if="r.costDetail.kind !== '报销'"
                    >{{ r.costDetail.qty }} × {{ r.costDetail.times
                    }}{{ chargeUnitName(r.costDetail) }} × {{ r.costDetail.unit
                    }}{{ r.costDetail.extra ? ' + ' + r.costDetail.extra : '' }}</small
                  >
                  <small v-if="r.costDetail.qtyBasis || r.costDetail.timesBasis">{{
                    [r.costDetail.qtyBasis, r.costDetail.timesBasis].filter(Boolean).join(' · ')
                  }}</small>
                </td>
                <td>
                  <span
                    class="tag"
                    :class="{ paid: state(r) === '已付款', due: state(r) === '待付款' }"
                    >{{ state(r) }}</span
                  >
                  <button
                    v-if="linked.has(r.id)"
                    class="link source-link"
                    @click="drill({ source: r.id })"
                  >
                    {{ linked.get(r.id).count }} 笔 · {{ money(linked.get(r.id).sum) }}
                  </button>
                </td>
                <td>
                  <div v-if="editable" class="ops">
                    <template v-if="r.costDetail.status === '测算' && !linked.has(r.id)">
                      <button class="link" @click="convert('报销', [r])">转报销</button
                      ><button class="link" @click="convert('工资', [r])">转工资</button>
                    </template>
                    <template v-if="linked.has(r.id)">
                      <button class="link" @click="convert('报销', [r])">追加报销</button>
                      <button class="link" @click="convert('工资', [r])">追加工资</button>
                    </template>
                    <button
                      class="link"
                      v-if="r.costDetail.status === '待核对'"
                      @click="transition([r], '待付款')"
                    >
                      核对
                    </button>
                    <template v-if="r.costDetail.status === '待付款'">
                      <button class="link" @click="transition([r], '已付款')">登记付款</button>
                      <button class="link" @click="transition([r], '待核对')">退回</button>
                    </template>
                    <button
                      class="link"
                      v-if="r.costDetail.status === '已付款'"
                      @click="transition([r], '待付款')"
                    >
                      撤销登记
                    </button>
                    <button class="link" @click="editor = { kind: r.costDetail.kind, copy: r }">
                      再记一笔
                    </button>
                    <template
                      v-if="['待核对', '测算'].includes(r.costDetail.status) && !linked.has(r.id)"
                    >
                      <button v-if="r.costDetail.estimate" class="link" @click="openEstimate(r)">重新测算</button>
                      <button v-else class="link" @click="edit(r.costDetail.kind, r)">编辑</button>
                      <button
                        class="link over"
                        v-if="user.can('finances', 'delete')"
                        @click="remove(r)"
                      >
                        删除
                      </button>
                    </template>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="toolbar pager" v-if="filtered.length">
          <span>第 {{ page }} / {{ Math.ceil(filtered.length / size) }} 页</span>
          <button v-if="page > 1" class="link" @click="page--">上一页</button>
          <button v-if="page * size < filtered.length" class="link" @click="page++">下一页</button>
        </div>
      </section>
    </template>
    <CostDirectory
      v-if="libraryOpen"
      :items="libraryItems"
      :can-edit="editable"
      @close="libraryOpen = false"
    />
    <CostEstimate v-if="estimate" :project-id="estimate.projectId" :projects="projects"
      :initial="estimate.initial" :catalog="libraryItems" @close="estimate = null" @saved="estimated" />
    <CostEditor
      v-if="editor"
      v-bind="editor"
      :catalog="libraryItems"
      :kits="kits"
      :projects="projects"
      :project-id="pid"
      :common="common"
      @close="editor = null"
      @saved="saved"
    />
    <Modal :show="!!action" :title="action?.label || '核对'" @close="cancelAction">
      <template v-if="action">
        <p>
          {{ names.get(action.rows[0].projectId) }} · {{ action.rows.length }} 项 ·
          {{ money(action.sum) }}
        </p>
        <p v-for="g in action.people" :key="g.key">
          {{ g.person }} · {{ g.kind }} · {{ money(g.review + g.due + g.paid) }}
        </p>
        <p v-if="action.missing" class="over">
          {{ action.missing }} 项报销未登记凭证，请核实原件。
        </p>
        <label v-if="action.status === '已付款'"
          >实际付款日期<input
            aria-label="实际付款日期"
            class="form-input"
            type="date"
            :max="today()"
            v-model="payDate"
        /></label>
        <p>{{ action.note }}</p>
      </template>
      <template #footer>
        <button class="btn-secondary" @click="cancelAction">取消</button>
        <button
          class="btn-primary"
          :disabled="
            store.loading || (action?.status === '已付款' && (!payDate || payDate > today()))
          "
          @click="apply"
        >
          {{ action?.label }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useCostQueue, lineSum } from '../composables/useCostQueue.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import DeskMetric from '../components/DeskMetric.vue'
import Modal from '../components/Modal.vue'
import CostEditor from '../components/CostEditor.vue'
import CostEstimate from '../components/CostEstimate.vue'
import { estimateFormula, estimateSource } from '../utils/costEstimates.js'
import CostDirectory from '../components/CostDirectory.vue'
import { mergeCatalog } from '../utils/costCatalog.js'
import { useFinanceStore } from '../stores/finance'
import { useProjectStore } from '../stores/project'
import { useUserStore } from '../stores/user'
import { useToast } from '../composables/useToast'
import { useConfirmDialog } from '../composables/useConfirmDialog'
import * as dataService from '../services/dataService.js'
import {
  today,
  money,
  cents,
  summarize,
  settle,
  byPerson,
  personName,
  chargeUnitName
} from '../utils/costs.js'

const route = useRoute()
const router = useRouter()
const store = useFinanceStore()
const projectStore = useProjectStore()
const user = useUserStore()
const toast = useToast()
const { confirm } = useConfirmDialog()
const ready = ref(false)
const failure = ref('')
const common = ref([])
const projects = computed(() => projectStore.projects)
const names = computed(() => new Map(projects.value.map(p => [p.id, p.name])))
const editable = computed(() => user.can('finances', 'edit') && !store.loading)
const kits = computed(() => store.catalog.filter(item => item.kind === '组合'))
const libraryItems = computed(() =>
  mergeCatalog(
    store.catalog.filter(item => item.kind !== '组合'),
    store.financeRecords
  )
)
const libraryOpen = ref(false)
function openLibrary() {
  libraryOpen.value = true
}
const pid = ref(route.query.project || '')
const item = ref(route.query.item || '')
const project = computed(() => projects.value.find(p => p.id === pid.value))
const budget = computed(() =>
  project.value?.budget == null ? null : Math.round(project.value.budget * 100)
)
const rows = computed(() =>
  store.financeRecords.filter(r => !pid.value || r.projectId === pid.value)
)
const summary = computed(() => summarize(rows.value))
const groups = computed(() => summary.value.groups)
const total = computed(() => summary.value.total)
const cost = computed(() => total.value.paid + total.value.due)
const details = computed(() => rows.value.filter(r => r.costDetail))
const people = computed(() => byPerson(details.value))
const personAmounts = [
  { key: 'review', label: '待核对', action: '选中' },
  { key: 'due', label: '待付款', action: '选中' },
  { key: 'paid', label: '已付款', action: '查看' }
]
const kinds = ['测算', '工资', '报销']
const {
  filter,
  status,
  advanced,
  options,
  defaults,
  focusGroup,
  active,
  tabs,
  page,
  size,
  linked,
  filtered,
  visible,
  selected,
  selectedStatus,
  selectable,
  singleGroup,
  scope,
  checked,
  selectAll,
  totals,
  state
} = useCostQueue(details, item)
const selectors = [
  { key: 'person', label: '全部人员', options: 'people' },
  { key: 'stage', label: '全部阶段', options: 'stages' },
  { key: 'category', label: '全部分类', options: 'categories' },
  { key: 'month', label: '登记月份', options: 'months' }
]
const extraCount = computed(
  () => selectors.filter(s => filter.value[s.key]).length + Number(!!filter.value.missing)
)
const sourceTitle = computed(() => details.value.find(r => r.id === filter.value.source)?.title)
const detailCategories = computed(() => new Set(options.value.categories))
const selectedTotal = computed(() => lineSum(selected.value))
const queuePanel = ref(null)
function clear() {
  status.value = item.value = ''
  filter.value = {}
  advanced.value = false
  router.replace({ path: '/finance/costs', query: { project: pid.value || undefined } })
}
function changeProject() {
  clear()
}
function changeFilter(key) {
  if (key === 'person') delete filter.value.identity
}
function personAmountLabel(group, { action, key, label }) {
  return [
    action,
    names.value.get(group.project),
    group.person,
    group.kind,
    label,
    money(group[key])
  ].join(' ')
}
function drillPerson(group, nextStatus) {
  pid.value = group.project
  drill({ person: group.person, identity: group.identity, kind: group.kind }, nextStatus)
}
async function drill(criteria, nextStatus) {
  router.replace({ path: '/finance/costs', query: { project: pid.value || undefined } })
  await focusGroup(criteria, nextStatus)
  queuePanel.value?.scrollIntoView({ block: 'start' })
}
const editor = ref(null)
const estimate = ref(null)
function openEstimate(record) {
  estimate.value = { projectId: record?.projectId || pid.value, initial: record?.costDetail.estimate }
}
async function estimated(id) {
  estimate.value = null
  pid.value = id
  await drill({ kind: '测算' })
  toast.success('已保存项目测算，收支流水未变动')
}
function edit(kind, original) {
  editor.value = original ? { kind, original } : { kind, defaults: defaults.value }
}
function convert(kind, plans) {
  editor.value = { kind, plans }
}
function saved(id) {
  const editing = !!editor.value.original
  editor.value = null
  if ((pid.value && id !== pid.value) || (!editing && !pid.value)) {
    pid.value = id
    clear()
  } else if (!editing && item.value) clear()
  toast.success(active.value ? '明细已保存，保留当前筛选' : '明细已保存')
}
const action = ref(null)
const payDate = ref(today())
function transition(list, next) {
  const undo = list[0].costDetail.status === '已付款'
  const [label, note] = undo
    ? ['撤销付款登记', '将从收支流水移除该笔支出，保留待付款明细。不会发起退款。']
    : next === '已付款'
      ? ['确认已付款', '请先在工作台外完成付款。这里只登记实际支出，不会发起转账。']
      : next === '待付款'
        ? ['核对无误', '确认后转为待付款，尚不计入收支流水。']
        : ['退回修改', '退回后可以修改或删除明细。']
  payDate.value = today()
  action.value = {
    label,
    note,
    rows: list,
    status: next,
    people: byPerson(list),
    sum: lineSum(list),
    missing: list.filter(r => r.costDetail.kind === '报销' && !r.costDetail.receipt).length
  }
}
function cancelAction() {
  if (!store.loading) action.value = null
}
async function apply() {
  if (!action.value || store.loading) return
  const { rows: list, status: next, label } = action.value
  try {
    await store.saveCosts(
      list.map(r => settle(r, next, payDate.value)),
      label
    )
    action.value = null
    toast.success(label + '完成')
  } catch (e) {
    toast.error(e.message)
  }
}
async function remove(row) {
  if (
    !(await confirm({
      title: '删除明细',
      message: '确定删除「' + row.title + '」？',
      type: 'warning'
    }))
  )
    return
  try {
    await store.deleteRecord(row.id)
  } catch (e) {
    toast.error(e.message)
  }
}
const exporting = ref(false)
const exportRows = computed(() =>
  selected.value.length ? selected.value : active.value ? filtered.value : rows.value
)
const session = getAuthSession()
onBeforeUnmount(() => {
  ready.value = false
})
async function download() {
  const list = exportRows.value
  if (!list.length || exporting.value || !ready.value) return
  const keys = ['finances', 'projects']
  const versions = keys.map(dataService.getRevision)
  const label = selected.value.length ? '所选明细' : active.value ? '筛选明细' : ''
  exporting.value = true
  try {
    const [{ exportCosts }] = await Promise.all([
      import('../services/costExport.js'),
      dataService.load(keys)
    ])
    if (!ready.value || session !== getAuthSession()) return
    if (
      list !== exportRows.value ||
      keys.some(
        (key, i) => !dataService.isLoaded(key) || versions[i] !== dataService.getRevision(key)
      )
    ) {
      toast.warning('筛选、数据或权限已变化，请刷新核对后再导出')
      return
    }
    exportCosts(list, names.value, project.value, label)
  } catch (e) {
    toast.error(e.message)
  } finally {
    exporting.value = false
  }
}
onMounted(async () => {
  try {
    await Promise.all([
      store.loadWithCatalog(),
      projectStore.loadProjects(),
      user.loadPermissions(),
      dataService.load(['config'])
    ])
    if (!store.loaded || !projectStore.loaded || !user.can('finances', 'view'))
      throw new Error('请确认财务和项目查看权限后重新加载')
    if (pid.value && !names.value.has(pid.value))
      throw new Error('项目已不可用，请从运营页面重新选择')
    common.value = dataService.getData('config')?.stages || []
    if (['待核对', '待付款'].includes(route.query.status)) status.value = route.query.status
    if (kinds.includes(route.query.create) && editable.value && projects.value.length) {
      edit(route.query.create)
      router.replace({ path: '/finance/costs', query: { project: pid.value || undefined } })
    } else if (route.query.estimate === 'supply' && pid.value && editable.value &&
               typeof route.query.list === 'string' && route.query.list) {
      const initial = { kind: 'supply', sourceId: route.query.list }
      await router.replace({ path: '/finance/costs', query: { project: pid.value } })
      estimate.value = { projectId: pid.value, initial }
    }
    ready.value = true
  } catch (e) {
    failure.value = e.message
  }
})
</script>

<style scoped>
.cost-page {
  min-width: 0;
}
.queue-tabs {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  padding: 14px 0;
  border-bottom: 1px solid var(--border);
}
.queue-tabs button {
  font-size: 13px;
  color: var(--text-secondary);
  padding: 7px 11px;
  border-radius: 9px;
  border: none;
  cursor: pointer;
  background: transparent;
}
.queue-tabs button:hover,
.queue-tabs button[aria-pressed='true'] {
  background: var(--accent-light);
  color: var(--accent);
  font-weight: 600;
}
.queue-tabs span {
  font-variant-numeric: tabular-nums;
  margin-left: 4px;
}
.advanced,
.queue-info {
  padding: 12px 0;
}
.advanced select {
  max-width: 190px;
}
.source-link {
  display: block;
  margin-top: 6px;
  font-size: 12px;
}
.tag.due {
  background: var(--warning-light);
  color: var(--warning);
}
.tag.paid {
  color: var(--teal);
  background: var(--bg-primary);
}
.panel {
  scroll-margin-top: 80px;
}
.queue-info span {
  overflow-wrap: anywhere;
}
.toolbar,
.ops {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.cost-page > .toolbar,
.desk-metrics,
.panel {
  margin-bottom: 18px;
}
.space {
  flex: 1;
}
.toolbar .form-input {
  width: auto;
  max-width: 100%;
  min-width: 0;
}
.panel {
  padding: 20px;
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--desk-radius);
  box-shadow: var(--panel-shadow);
  min-width: 0;
}
h3 {
  font-size: 16px;
  margin: 0 auto 0 0;
  color: var(--text-primary);
}
.toolbar,
.help,
small,
summary {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.65;
}
small {
  display: block;
  font-size: 12px;
}
summary {
  cursor: pointer;
  margin-top: 12px;
  color: var(--accent);
}
.link,
.toolbar a {
  background: none;
  border: 0;
  padding: 0;
  color: var(--accent);
  cursor: pointer;
  font-size: 13px;
}
.over {
  color: var(--danger);
}
.track {
  height: 6px;
  margin: 16px 0;
  background: var(--bg-primary);
  border-radius: 8px;
  overflow: hidden;
}
.track div {
  height: 100%;
}
.scroll {
  overflow: auto;
}
table {
  width: 100%;
  text-align: left;
  border-collapse: collapse;
  font-size: 13px;
}
th,
td {
  padding: 12px 10px;
  border-bottom: 1px solid var(--border);
  min-width: 76px;
  overflow-wrap: anywhere;
  max-width: 230px;
}
td:nth-child(3),
td:nth-child(4),
td:nth-child(5) {
  min-width: 125px;
}
th {
  color: var(--text-secondary);
  white-space: nowrap;
  background: var(--bg-primary);
}
.ops {
  min-width: 120px;
  gap: 8px;
}
.tag,
.batch {
  color: var(--accent);
  background: var(--accent-light);
  padding: 5px 9px;
  border-radius: 8px;
  white-space: nowrap;
}
.batch {
  padding: 12px;
  margin-bottom: 12px;
  white-space: normal;
}
.pager {
  justify-content: flex-end;
  margin-top: 12px;
}
@media (max-width: 680px) {
  .panel {
    padding: 12px;
  }
  .toolbar {
    gap: 8px;
  }
  .space {
    display: none;
  }
}
</style>
