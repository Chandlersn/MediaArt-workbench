<template>
  <Modal show size="xlarge" :title="title" :close-on-overlay="false" @close="close">
    <form
      id="cost-entry"
      class="cost-entry"
      @submit.prevent="save"
      @keydown.enter="preventAccidentalSave"
      @keydown="historyKey"
      @input="historyInput"
      @paste="handlePaste"
    >
      <div class="meta">
        <label
          >关联项目
          <select
            v-model="project"
            class="form-input"
            required
            :disabled="!!original?.costDetail.planId || converting"
          >
            <option value="" disabled>请选择项目</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
        </label>
        <label
          >{{ kind === '测算' ? '测算日期' : '登记日期' }}
          <input type="date" v-model="date" class="form-input" required :max="today()" />
        </label>
        <label
          >{{
            selectedProject?.type && selectedProject.type !== '比赛活动' ? '项目' : '赛事'
          }}阶段（选填）
          <input
            class="form-input"
            v-model.trim="stage"
            list="cost-stages"
            maxlength="50"
            :placeholder="individualStages ? '只填未指定阶段的行' : '项目整体'"
          />
        </label>
      </div>
      <datalist id="cost-stages"><option v-for="s in choices" :key="s" :value="s" /></datalist>
      <div v-if="recoverable" class="conversion" role="status">
        <span>此项目有上次未保存的{{ kind }}草稿 · {{ recoverable }} 行</span>
        <div class="top">
          <button type="button" class="line-action" @click="restoreDraft">恢复草稿</button>
          <button type="button" class="line-action" @click="forgetDraft">丢弃草稿</button>
        </div>
      </div>
      <div v-if="!original && !converting" class="entry-tools">
        <CostPaste ref="pasteTool" :kind="kind" @append="appendRows" @pending="setPastePending" />
        <CostKits
          v-if="kind !== '报销'"
          :kind="kind"
          :kits="kits"
          :catalog="catalog"
          :lines="resolved"
          :persist="store.saveCatalogItem"
          @append="appendKit"
          @busy="setKitBusy"
        />
        <div class="reuse" v-if="kind === '测算' && templateProjects.length">
          <select v-model="templateId" aria-label="复用项目测算" class="form-input">
            <option value="">从其他项目复用测算…</option>
            <option v-for="p in templateProjects" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select>
          <button class="btn-secondary" type="button" :disabled="!templateId" @click="reuse">
            带入测算
          </button>
        </div>
      </div>
      <p class="hint">{{ hint }}</p>
      <p v-if="unavailable" class="hint">暂时无法读取项目统计，仍可手填数量。</p>
      <div v-if="converting" class="conversion">
        <b
          >来源测算 {{ money(planned) }} · 已转 {{ money(previously) }} · 本次 {{ money(total) }}</b
        >
        <span v-if="plans.length > 1 && conversion.overruns" class="problem"
          >{{ conversion.overruns }} 笔测算超额，请核实对应明细</span
        >
        <span v-else-if="planned < previously + total" class="problem"
          >超出 {{ money(previously + total - planned) }}，请核实实际费用</span
        >
        <span v-else>本次后剩余 {{ money(planned - previously - total) }}</span>
      </div>
      <div
        class="quick"
        v-if="(lines.length > 1 || hasShared) && (needPerson || needRate || needCategory)"
      >
        <b>只填一次</b>
        <label v-if="needPerson"
          >{{ kind === '报销' ? '统一报销人' : '统一领取人' }}
          <CostLookup
            v-model.trim="shared.person"
            class="form-input"
            :options="lookup.identities"
            @update:model-value="clearPerson(shared)"
            @pick="pickSharedPerson(shared, $event)"
            maxlength="80"
            placeholder="填补空白人员"
          />
        </label>
        <span v-if="sharedUnitConflict">计费单位不同，请分行填写单价</span>
        <label v-else-if="needRate"
          >统一单价（元）
          <input
            v-model.number="shared.unit"
            type="number"
            min="0"
            step="0.01"
            class="form-input"
            placeholder="填补空白单价"
          />
        </label>
        <label v-if="needCategory"
          >统一分类
          <CostLookup
            v-model.trim="shared.category"
            :options="lookup.fees"
            class="form-input"
            maxlength="80"
            placeholder="填补空白分类"
          />
        </label>
        <small>只用于空白项，单行可改</small>
      </div>
      <div class="top" v-if="suggestedRates.length">
        <button type="button" class="btn-secondary" @click="applyRates">
          沿用本项目单价（{{ suggestedRates.length }} 人）
        </button>
        <span class="hint">{{ ratePreview }} · 请核对同名人员</span>
      </div>
      <details v-if="lines.length > 1" class="batch-edit">
        <summary>批量修改</summary>
        <div class="top fill">
          <select aria-label="批量填写字段" v-model="fillKey" class="form-input">
            <option value="category">费用分类</option>
            <option value="person">人员</option>
            <option value="title">费用摘要</option>
            <option v-if="kind !== '报销'" value="unit">单价</option>
            <option v-if="kind !== '报销'" value="times">天数 / 次数</option>
            <option v-if="kind === '报销'" value="vendor">商户</option>
          </select>
          <CostLookup
            v-if="!numericFill"
            v-model.trim="fillValue"
            aria-label="批量填写内容"
            class="form-input"
            :options="fillOptions"
            maxlength="80"
            placeholder="填入整批明细"
            @update:model-value="resetBatchChoice"
            @pick="chooseBatch"
          />
          <input
            v-else
            v-model.trim="fillValue"
            aria-label="批量填写内容"
            class="form-input"
            type="number"
            step="0.01"
            maxlength="80"
            placeholder="填入整批明细"
          />
          <button
            type="button"
            v-if="resolved.some(line => !String(line[fillKey] ?? '').trim())"
            class="btn-secondary"
            @click="fill(true)"
            :disabled="!String(fillValue).trim()"
          >
            只填空白
          </button>
          <button
            type="button"
            class="btn-secondary"
            @click="fill(false)"
            :disabled="!String(fillValue).trim()"
          >
            应用全部
          </button>
        </div>
      </details>
      <div class="top tools" v-if="!original && !converting">
        <div class="switch">
          <button type="button" :aria-pressed="!sheetMode" @click="sheetMode = false">
            明细录入
          </button>
          <button type="button" :aria-pressed="sheetMode" @click="sheetMode = true">
            快速录入
          </button>
        </div>
        <span class="hint" v-if="draftWarning">{{ draftWarning }}</span>
        <div class="top edits">
          <button
            type="button"
            class="line-action"
            :disabled="!canUndo"
            title="Ctrl + Z"
            @click="undo"
          >
            撤销
          </button>
          <button
            type="button"
            class="line-action"
            :disabled="!canRedo"
            title="Ctrl + Y"
            @click="redo"
          >
            重做
          </button>
        </div>
      </div>
      <CostSheet
        v-if="sheetMode"
        ref="sheet"
        :kind="kind"
        :rows="visibleLines"
        :count="lines.length"
        :lookup="lookup"
        :shared="shared"
        :same-names="sameNames"
        @focus="focusLine"
        @duplicate="duplicateLine"
        @remove="removeRow"
        @detail="showDetail"
        @fill="fillColumn"
        @add="add"
      />
      <template v-else>
        <div
          class="line"
          v-for="{ line, i, row, compact } in visibleLines"
          :key="line.key"
          :class="{ compact }"
          :data-kind="kind"
        >
          <div class="top">
            <b>明细 {{ i + 1 }} {{ line.stage }}</b>
            <span v-if="row.personLabel" class="hint"
              >{{ row.person }} · {{ row.personLabel }}</span
            >
            <span v-if="!row.personId && sameNames.has(row.person)" class="problem"
              >存在同名人员，请从候选中选择或补充识别信息</span
            >
            <span v-if="line.supplied?.unit" class="hint">已带入参考单价</span>
            <span v-if="line.rateSource" class="hint">已沿用单价</span>
            <span class="hint" v-if="kind !== '报销' && amount(row)"
              >{{ row.qty }} × {{ row.times }} × {{ money(cents(row.unit))
              }}{{ row.extra ? ' + ' + money(cents(row.extra)) : '' }} =</span
            >
            <strong>{{ amount(row) ? money(amount(row)) : '待填金额' }}</strong>
            <button
              v-if="lines.length > 1"
              type="button"
              class="line-action"
              :aria-expanded="!compact"
              @click="toggleRow(line.key)"
            >
              {{ compact ? '详情' : '收起' }}
            </button>
            <button v-if="!original" type="button" class="line-action" @click="duplicateLine(i)">
              复制此行
            </button>
            <button
              v-if="kind === '报销'"
              type="button"
              class="line-action"
              @click="splitKey = splitKey === line.key ? null : line.key"
            >
              拆分
            </button>
            <button
              v-if="lines.length > 1 && (!original || i > 0)"
              type="button"
              class="remove"
              @click="removeRow(i)"
            >
              移除
            </button>
          </div>
          <div v-if="splitKey === line.key" class="top fill">
            <input
              class="form-input"
              type="number"
              aria-label="拆分份数"
              v-model.number="parts"
              min="2"
              max="100"
            />
            <button type="button" class="btn-secondary" @click="split(i)">等额拆分</button>
            <span class="hint">按分分配余数，拆分后可独立修改分类、人员和金额。</span>
          </div>
          <p class="hint" v-if="plans.length > 1 && sources.has(line.planId)">
            来源 · {{ sources.get(line.planId).title }} ·
            {{ money(cents(sources.get(line.planId).amount)) }}
            <span class="problem" v-if="conversion.balances.get(line.planId) < 0">
              · 该测算超出 {{ money(-conversion.balances.get(line.planId)) }}
            </span>
          </p>
          <div
            v-if="
              kind !== '报销' && (!compact || line.chargeUnit || line.timesBasis || line.qtyBasis)
            "
            class="basis"
          >
            <label class="charge"
              >计费单位
              <select
                class="form-input"
                :value="line.chargeUnit || ''"
                @change="setChargeUnit(line, $event.target.value)"
              >
                <option value="">
                  {{ kind === '工资' || line.timesBasis ? '默认按天' : '默认次数' }}
                </option>
                <option v-for="u in chargeUnits" :key="u">{{ u }}</option>
              </select>
            </label>
            <span
              v-if="
                project &&
                ((days && (!line.chargeUnit || line.chargeUnit === '天')) ||
                  (kind === '测算' && Object.keys(projectCounts(report, row.stage)).length))
              "
              >{{ kind === '测算' && row.stage ? row.stage + ' · ' : '' }}按项目带入</span
            >
            <template v-if="kind === '测算'">
              <button
                v-for="(count, name) in projectCounts(report, row.stage)"
                :key="name"
                type="button"
                :aria-pressed="line.qtyBasis === name && row.qty === count"
                @click="useCount(line, name)"
              >
                {{ name }} {{ count }}
              </button>
            </template>
            <button
              v-if="days && (!line.chargeUnit || line.chargeUnit === '天')"
              type="button"
              :aria-pressed="!!line.timesBasis && row.times === days"
              title="按项目开始至结束日期计算，包含首尾两天"
              @click="useDays(line)"
            >
              项目周期 {{ days }} 天
            </button>
            <small v-if="line.qtyBasis || line.timesBasis"
              >{{ [line.qtyBasis, line.timesBasis].filter(Boolean).join(' · ')
              }}{{ !row.qty || !row.times ? '无可用数据，请改填' : '，保存时固定数值' }}</small
            >
          </div>
          <div v-if="!seed && lines.length === 1 && lookup.sceneFees.length" class="basis">
            <span>{{ selectedProject.type }}常用分类</span>
            <button
              v-for="name in lookup.sceneFees"
              :key="name"
              type="button"
              :aria-pressed="row.category === name"
              @click="
                line.category !== name && pickCost(line, 'category', { label: name }, kind, shared)
              "
            >
              {{ name }}
            </button>
          </div>
          <div class="fields">
            <label
              >费用分类<CostLookup
                class="form-input"
                :options="lookup.fees"
                @update:model-value="releasePick(line, 'category')"
                @pick="pickCost(line, 'category', $event, kind, shared)"
                v-model.trim="line.category"
                :required="!row.category"
                :placeholder="row.category || '选择或输入'"
                maxlength="80"
            /></label>
            <label
              >{{ kind === '报销' ? '报销人' : kind === '工资' ? '领取人' : '人员 / 岗位（选填）' }}
              <CostLookup
                class="form-input"
                :options="lookup.people"
                @update:model-value="releasePick(line, 'person')"
                @pick="pickCost(line, 'person', $event, kind, shared)"
                v-model.trim="line.person"
                :required="kind !== '测算' && !row.person"
                :placeholder="row.person || '姓名、岗位或简拼'"
                maxlength="80"
              />
            </label>
            <label class="wide"
              >费用摘要<CostLookup
                class="form-input"
                :options="lookup.titles"
                @update:model-value="releasePick(line, 'title')"
                @pick="pickCost(line, 'title', $event, kind, shared)"
                :required="!row.title"
                v-model.trim="line.title"
                maxlength="300"
                :placeholder="row.title || '例如 现场执行、往返车票'"
            /></label>
            <template v-if="kind !== '报销'">
              <label
                >{{ kind === '工资' ? '计薪人数' : '人数 / 数量'
                }}<input
                  class="form-input"
                  type="number"
                  min="1"
                  max="100000"
                  required
                  :value="row.qty"
                  @input="manualNumber(line, 'qty', $event)"
              /></label>
              <label
                >{{ line.chargeUnit ? '用量（' + line.chargeUnit + '）' : '天 / 晚 / 次'
                }}<input
                  class="form-input"
                  type="number"
                  min="0.01"
                  step="0.01"
                  max="100000"
                  required
                  :value="row.times"
                  @input="manualNumber(line, 'times', $event)"
              /></label>
            </template>
            <label
              >{{ kind === '报销' ? '实报金额' : '单价（元）'
              }}<input
                type="number"
                class="form-input"
                min="0"
                step="0.01"
                :required="row.unit === ''"
                :placeholder="String(row.unit)"
                v-model.number="line.unit"
                @input="clearRate(line)"
            /></label>
            <label v-if="kind === '工资'"
              >加班费总额<input
                type="number"
                class="form-input"
                min="0"
                step="0.01"
                required
                v-model.number="line.extra"
            /></label>
            <label v-if="kind === '报销'"
              >凭证编号 / 存放位置<input
                class="form-input"
                v-model.trim="line.receipt"
                maxlength="300"
                placeholder="选填，保留原件备查"
            /></label>
          </div>
          <details
            v-if="!compact"
            :open="
              lines.length > 1 ||
              !!(line.vendor || line.occurred || line.memo || (kind === '工资' && line.receipt))
            "
          >
            <summary>
              {{ kind === '报销' ? '商户、日期和备注' : kind === '工资' ? '凭证和备注' : '备注'
              }}{{ individualStages ? ' · 单行阶段' : '' }}
            </summary>
            <div class="fields">
              <label v-if="individualStages"
                >单行阶段<input
                  class="form-input"
                  v-model.trim="line.stage"
                  list="cost-stages"
                  maxlength="50"
                  :placeholder="stage || '项目整体'"
              /></label>
              <label v-if="kind === '报销'"
                >商户 / 平台<CostLookup
                  class="form-input"
                  :options="lookup.vendors"
                  @update:model-value="releasePick(line, 'vendor')"
                  @pick="pickCost(line, 'vendor', $event, kind, shared)"
                  v-model.trim="line.vendor"
                  maxlength="120"
              /></label>
              <label v-if="kind === '报销'"
                >消费日期（选填）<input
                  class="form-input"
                  type="date"
                  v-model="line.occurred"
                  :max="today()"
              /></label>
              <label v-if="kind === '工资'" class="wide"
                >凭证编号 / 存放位置<input
                  class="form-input"
                  v-model.trim="line.receipt"
                  maxlength="300"
              /></label>
              <label class="wide"
                >备注（选填）<input class="form-input" v-model.trim="line.memo" maxlength="500"
              /></label>
            </div>
          </details>
        </div>
      </template>
      <button
        type="button"
        v-if="!original && plans.length <= 1"
        class="btn-secondary"
        @click="add"
      >
        ＋ 继续添加
      </button>
    </form>
    <template #footer>
      <p class="problem feedback" v-if="duplicate">
        本项目有相同的凭证索引。请核对分摊费用，避免重复报销。
      </p>
      <p v-if="problem" class="problem feedback" role="alert">{{ problem }}</p>
      <strong v-if="pastePending" class="sum">请先加入草稿或清空粘贴区</strong>
      <strong v-else class="sum"
        >{{ lines.length }} 项 · {{ money(total)
        }}{{ incomplete ? '（' + incomplete + ' 项待填金额）' : '' }}</strong
      >
      <div class="top" v-if="lines.length > chunk">
        <button
          type="button"
          class="line-action"
          :disabled="offset === 0"
          @click="focusLine(offset - chunk)"
        >
          上一页
        </button>
        {{ offset / chunk + 1 }} / {{ Math.ceil(lines.length / chunk) }}
        <button
          type="button"
          class="line-action"
          :disabled="offset + chunk >= lines.length"
          @click="focusLine(offset + chunk)"
        >
          下一页
        </button>
      </div>
      <button class="btn-secondary" :disabled="busy || kitBusy" @click="close">取消</button>
      <button
        class="btn-primary"
        form="cost-entry"
        type="submit"
        :disabled="busy || kitBusy || pastePending"
      >
        {{ kind === '测算' ? '保存测算' : '保存待核对' }}
      </button>
    </template>
  </Modal>
</template>
<script setup>
import { computed, ref, watch, nextTick } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import Modal from './Modal.vue'
import CostPaste from './CostPaste.vue'
import CostLookup from './CostLookup.vue'
import CostSheet from './CostSheet.vue'
import CostKits from './CostKits.vue'
import { useCostJournal } from '../composables/useCostJournal.js'
import { fillCostColumn, setChargeUnit } from '../utils/costUnits.js'
import { catalogOptions, chargeUnits } from '../utils/costCatalog.js'
import { clearPerson, pickCost, pickSharedPerson, releasePick } from '../utils/costPick.js'
import { useConfirmDialog } from '../composables/useConfirmDialog'
import { useCostInputs } from '../composables/useCostInputs.js'
import { projectCounts } from '../utils/costInputs.js'
import { amount, blank, money, cents, today, chargeUnitName } from '../utils/costs.js'
import {
  allocations,
  conversionTotals,
  copyLine,
  draftRecords,
  splitLine
} from '../utils/costDraft.js'
import { stagesFor } from '../utils/stages.js'
import { useFinanceStore } from '../stores/finance'

const props = defineProps({
  kind: String,
  projects: Array,
  kits: { type: Array, default: () => [] },
  catalog: { type: Array, default: () => [] },
  projectId: String,
  common: Array,
  original: Object,
  plans: { type: Array, default: () => [] },
  defaults: { type: Object, default: () => ({}) },
  copy: Object
})
const emit = defineEmits(['close', 'saved'])
const store = useFinanceStore()
const { confirm } = useConfirmDialog()
const { kind, original, plans, copy } = props
const converting = !!plans.length
const seed = original || plans[0] || copy
const project = ref(
  seed?.projectId || props.projectId || (props.projects.length === 1 ? props.projects[0].id : '')
)
const sources = new Map(plans.map(p => [p.id, p]))
const mixedStages = new Set(plans.map(p => p.costDetail.stage || '')).size > 1
const defaults = ref({ ...props.defaults })
const stage = ref(mixedStages ? '' : seed?.costDetail.stage || defaults.value.stage || '')
const templateId = ref('')
watch(project, (_, previous) => {
  templateId.value = ''
  if (!previous) return
  stage.value = ''
  for (const line of lines.value) {
    for (const key of ['person', 'category']) {
      if (
        defaults.value[key] &&
        line[key] === defaults.value[key] &&
        line.fromFilter?.includes(key)
      ) {
        line[key] = blank(kind)[key]
        if (key === 'person') clearPerson(line)
      }
    }
    if (line.qtyBasis) line.qty = ''
    if (line.timesBasis) line.times = ''
  }
  defaults.value = {}
})
watch(stage, () => {
  for (const line of lines.value)
    if (line.qtyBasis && !line.stage && line.qtyBasis !== '全项目有效证书') line.qty = ''
})
const selectedProject = computed(() => props.projects.find(p => p.id === project.value))
const choices = computed(() => stagesFor(selectedProject.value, props.common))
const lookup = computed(() =>
  catalogOptions(
    props.catalog,
    store.financeRecords,
    project.value,
    kind,
    selectedProject.value?.type
  )
)
const sameNames = computed(() => {
  const seen = new Set(),
    duplicates = new Set()
  for (const entry of lookup.value.identities) {
    if (seen.has(entry.label)) duplicates.add(entry.label)
    seen.add(entry.label)
  }
  return duplicates
})
const templateProjects = computed(() => {
  const available = new Set(
    store.financeRecords.filter(r => r.type === '测算').map(r => r.projectId)
  )
  return props.projects.filter(p => p.id !== project.value && available.has(p.id))
})
const allocated = computed(() => allocations(store.financeRecords))
const conversion = computed(() => conversionTotals(resolved.value, sources, allocated.value))
const planned = computed(() => conversion.value.planned)
const previously = computed(() => conversion.value.previously)
const date = ref(original?.date || today())
const busy = ref(false)
const kitBusy = ref(false)
function setKitBusy(value) {
  kitBusy.value = value
}
const sheetMode = ref(false)
const sheet = ref(null)
const pastePending = ref(false)
function setPastePending(value) {
  pastePending.value = value
}
const pasteTool = ref(null)
function handlePaste(event) {
  if (!pasteTool.value || event.target.tagName === 'TEXTAREA' || pastePending.value) return
  const value = event.clipboardData?.getData('text/plain')
  if (value?.includes('\t') || (kind === '工资' && value?.trim().includes('\n'))) {
    event.preventDefault()
    pasteTool.value.accept(value)
  }
}
const problem = ref('')
const title = (converting ? '测算转' : original ? '编辑' : copy ? '复制' : '新增') + kind
const hint =
  kind === '测算'
    ? '固定费用填分类和单价即可。点选项目数据可自动计算数量和天数，手填即可改回。'
    : kind === '工资'
      ? '输入姓名、简拼或岗位，选中人才可带入岗位和单价。也可直接粘贴姓名，统一计薪。'
      : '摘要留空时沿用分类。只填摘要时使用本项目相同摘要的唯一分类，找不到则归入其他。'
let seq = 0
function keyed(line) {
  return { ...line, ...(line.supplied ? { supplied: { ...line.supplied } } : {}), key: ++seq }
}
function withDefaults(line, batch) {
  const fromFilter = []
  for (const key of ['person', 'category']) {
    if (defaults.value[key] && (!batch || (!line[key] && !batch[key]))) {
      line[key] = defaults.value[key]
      if (key === 'person' && defaults.value.personId) {
        line.personId = defaults.value.personId
        line.personLabel = defaults.value.personLabel || ''
      }
      fromFilter.push(key)
    }
  }
  return keyed({ ...line, fromFilter })
}
function initialRows() {
  if (original)
    return [
      keyed({
        ...original.costDetail,
        stage: '',
        title: original.title,
        category: original.category
      })
    ]
  if (copy) return [keyed({ ...copyLine(copy, kind), stage: '' })]
  if (!converting) return [withDefaults(blank(kind))]
  return plans.map(plan => {
    const line = copyLine(plan, kind, true, allocated.value.get(plan.id))
    if (!mixedStages) line.stage = ''
    return keyed(line)
  })
}
const lines = ref(initialRows())
const {
  report,
  days,
  unavailable,
  shared,
  resolved,
  suggestedRates,
  applyRates,
  sharedUnitConflict
} = useCostInputs(
  kind,
  project,
  props.projects,
  () => store.financeRecords,
  lines,
  stage,
  () => props.catalog
)
const needRate = computed(() => kind !== '报销' && lines.value.some(l => l.unit === ''))
const needPerson = computed(() => kind !== '测算' && lines.value.some(l => !l.person))
const needCategory = computed(() => lines.value.some(l => !l.category))
const hasShared = computed(() => Object.values(shared.value).some(v => v !== ''))
const individualStages = computed(() => lines.value.length > 1 || lines.value.some(l => l.stage))
const ratePreview = computed(
  () =>
    suggestedRates.value
      .slice(0, 3)
      .map(s => s.person + ' ' + money(cents(s.rate)) + '/' + s.chargeUnit)
      .join('、') + (suggestedRates.value.length > 3 ? ' 等' : '')
)
function useCount(line, name) {
  line.qtyBasis = name
  line.qty = ''
}
function useDays(line) {
  line.timesBasis = '项目周期'
  line.times = ''
}
function manualNumber(line, field, event) {
  line[field] = event.target.value === '' ? '' : event.target.valueAsNumber
  delete line[field + 'Basis']
}
// Keep a page of inputs mounted even when the pasted payroll has hundreds of lines.
const chunk = 8
const offset = ref(0)
const expanded = ref(new Set())
function toggleRow(key) {
  if (!expanded.value.delete(key)) expanded.value.add(key)
}
function clearRate(line) {
  delete line.rateSource
  releasePick(line, 'unit')
}
const visibleLines = computed(() =>
  lines.value.slice(offset.value, offset.value + chunk).map((line, i) => ({
    line,
    i: offset.value + i,
    row: resolved.value[offset.value + i],
    compact: lines.value.length > 1 && !expanded.value.has(line.key)
  }))
)
watch(
  () => lines.value.length,
  n => {
    if (offset.value >= n) offset.value = Math.floor(Math.max(0, n - 1) / chunk) * chunk
  }
)
const initial = JSON.stringify(lines.value)
const snapshot = () =>
  JSON.stringify([project.value, stage.value, date.value, lines.value, shared.value])
const savedState = snapshot()
const {
  recoverable,
  draftWarning,
  restoreDraft,
  forgetDraft,
  finishDraft,
  canUndo,
  canRedo,
  undo,
  redo,
  historyKey,
  historyInput
} = useCostJournal({
  kind,
  project,
  lines,
  stage,
  date,
  shared,
  keyed,
  confirm,
  enabled: !original && !converting,
  persist: !original && !converting && !copy,
  reset: () => {
    expanded.value.clear()
    splitKey.value = null
    problem.value = ''
  }
})
const total = computed(() => resolved.value.reduce((n, l) => n + (amount(l) || 0), 0))
const incomplete = computed(() => resolved.value.filter(l => !amount(l)).length)
const duplicate = computed(() => {
  const used = new Set(
    store.financeRecords
      .filter(r => r.projectId === project.value && r.id !== original?.id)
      .map(r => r.costDetail?.receipt)
      .filter(Boolean)
  )
  for (const { receipt } of lines.value) {
    if (receipt && used.has(receipt)) return true
    if (receipt) used.add(receipt)
  }
  return false
})
function preventAccidentalSave(event) {
  if (event.target.tagName === 'INPUT' && !event.isComposing) event.preventDefault()
}
function focusLine(i, column = 0) {
  offset.value = Math.floor(i / chunk) * chunk
  nextTick(() => {
    if (sheetMode.value) return sheet.value?.focus(i, column)
    const row = document.querySelectorAll('#cost-entry .line').item(i - offset.value)
    const field = row?.querySelector('.fields input:invalid') || row?.querySelector('.fields input')
    field?.focus()
  })
}
function removeRow(i) {
  if (lines.value.length > 1) lines.value.splice(i, 1)
}
function showDetail(i) {
  problem.value = ''
  sheetMode.value = false
  expanded.value.add(lines.value[i].key)
  focusLine(i)
}
function fillColumn(field, from, to) {
  try {
    fillCostColumn(lines.value, resolved.value, field, from, to, kind)
    problem.value = ''
  } catch (e) {
    problem.value = e.message
  }
}
function appendKit(rows) {
  if (!rows.length) return
  if (!copy && JSON.stringify(lines.value) === initial) lines.value = []
  // A shared payee belongs to the existing rows, never to an unfilled post in a new team.
  if (shared.value.person) {
    for (const line of lines.value) {
      if (line.person) continue
      line.person = shared.value.person
      if (shared.value.personId) {
        line.personId = shared.value.personId
        line.personLabel = shared.value.personLabel || ''
      }
    }
    clearPerson(shared.value)
    shared.value.person = ''
  }
  const index = lines.value.length
  lines.value.push(...rows.map(keyed))
  focusLine(index)
}
function appendRows(rows) {
  if (!rows.length) return
  if (!copy && JSON.stringify(lines.value) === initial) lines.value = []
  else if (!copy && lines.value.length === 1) {
    const first = lines.value[0]
    const empty = blank(kind)
    const reusable = kind === '工资' ? ['unit', 'category'] : ['person', 'category']
    const presets = reusable.filter(k => first[k] !== '' && first[k] !== empty[k])
    if (
      presets.length &&
      Object.keys(empty).every(k => reusable.includes(k) || first[k] === empty[k]) &&
      presets.every(k => rows.some(row => row[k] === '' || row[k] === first[k]))
    ) {
      for (const key of presets) shared.value[key] = first[key]
      if (presets.includes('person') && first.personId) {
        shared.value.personId = first.personId
        shared.value.personLabel = first.personLabel || ''
      }
      lines.value = []
    }
  }
  const index = lines.value.length
  lines.value.push(...rows.map(row => withDefaults(row, shared.value)))
  if (lines.value.length > 1 && index === 0) {
    offset.value = 0
    nextTick(() => {
      const quick = document.querySelector('#cost-entry .quick input')
      if (quick) quick.focus()
      else focusLine(index)
    })
  } else focusLine(index)
}
function reuse() {
  const rows = store.financeRecords.filter(
    r => r.projectId === templateId.value && r.type === '测算'
  )
  appendRows(
    rows.map(r => {
      const line = { ...copyLine(r, kind), stage: '', person: '', memo: '' }
      clearPerson(line)
      const d = r.costDetail
      if (d.qtyBasis) {
        line.stage = d.stage || ''
        useCount(line, d.qtyBasis)
      }
      if (d.timesBasis) useDays(line)
      return line
    })
  )
  templateId.value = ''
}
function add() {
  const last = lines.value.at(-1)
  const balance = planned.value - previously.value - total.value
  lines.value.push(
    keyed({
      ...blank(kind),
      category:
        last.supplied?.category && last.supplied.category.source !== 'category'
          ? blank(kind).category
          : last.category,
      person: kind === '报销' ? last.person : '',
      ...(kind === '报销' && last.personId
        ? { personId: last.personId, personLabel: last.personLabel || '' }
        : {}),
      times: kind === '测算' && !last.chargeUnit ? last.times : 1,
      ...(last.timesBasis && kind === '测算' ? { timesBasis: last.timesBasis } : {}),
      unit: converting && balance > 0 && !incomplete.value ? balance / 100 : '',
      ...(converting ? { title: last.title } : {}),
      planId: last.planId,
      fromFilter: last.fromFilter
    })
  )
  focusLine(lines.value.length - 1)
}
function duplicateLine(i) {
  lines.value.splice(i + 1, 0, keyed({ ...lines.value[i], receipt: '' }))
  focusLine(i + 1)
}
const splitKey = ref(null)
const parts = ref(2)
function split(i) {
  try {
    const rows = splitLine(lines.value[i], parts.value)
    lines.value.splice(i, 1, ...rows.map(keyed))
    splitKey.value = null
    problem.value = ''
    focusLine(i)
  } catch (e) {
    problem.value = e.message
  }
}
const fillKey = ref('category')
const fillValue = ref('')
const numericFill = computed(() => ['unit', 'times'].includes(fillKey.value))
const fillOptions = computed(
  () =>
    lookup.value[
      { person: 'identities', category: 'fees', title: 'titles', vendor: 'vendors' }[fillKey.value]
    ] || []
)
const batchChoice = ref(null)
function resetBatchChoice() {
  batchChoice.value = null
}
function chooseBatch(option) {
  batchChoice.value = option
}
watch(fillKey, () => {
  fillValue.value = ''
  resetBatchChoice()
})
async function fill(onlyEmpty) {
  const key = fillKey.value
  const value = numericFill.value ? Number(fillValue.value) : String(fillValue.value).trim()
  if (
    numericFill.value &&
    (!Number.isFinite(cents(value)) || (key === 'times' && (value < 0.01 || value > 100000)))
  ) {
    problem.value =
      key === 'times' ? '次数须为 0.01 到 100000，最多两位小数' : '单价须为非负金额，最多两位小数'
    return
  }
  if (
    numericFill.value &&
    new Set(
      resolved.value.filter(l => !onlyEmpty || l[key] === '').map(l => chargeUnitName(l, kind))
    ).size > 1
  ) {
    problem.value = '计费单位不同，请分别填写次数和单价'
    return
  }
  if (
    !onlyEmpty &&
    resolved.value.some(l => l[key] !== '' && l[key] != null && l[key] !== value) &&
    !(await confirm({
      title: '覆盖已填写的内容？',
      message: '这会替换草稿中 ' + lines.value.length + ' 行的该项内容。',
      confirmText: '应用全部'
    }))
  )
    return
  const before = resolved.value
  lines.value.forEach((l, i) => {
    if (!onlyEmpty || !String(before[i][key] ?? '').trim()) {
      releasePick(l, key)
      l[key] = value
      if (key === 'person' && batchChoice.value) pickSharedPerson(l, batchChoice.value)
      if (key === 'times') delete l.timesBasis
      if (key === 'unit') clearRate(l)
    }
  })
  if (!onlyEmpty && key in shared.value) shared.value[key] = ''
  if (!onlyEmpty && key === 'person') clearPerson(shared.value)
  problem.value = ''
}
async function canLeave() {
  if (busy.value || kitBusy.value) return false
  if (!pastePending.value && savedState === snapshot()) return true
  const accepted = await confirm({
    title: '放弃未保存的明细？',
    message: '本次编辑和粘贴的内容将丢失。',
    confirmText: '放弃编辑',
    cancelText: '继续填写'
  })
  if (accepted) finishDraft()
  return accepted
}
onBeforeRouteLeave(canLeave)
async function close() {
  if (await canLeave()) emit('close')
}
async function save() {
  if (busy.value || kitBusy.value || pastePending.value) return
  const bad = resolved.value.findIndex(
    l =>
      !amount(l) ||
      !l.category ||
      !l.title ||
      (kind !== '测算' && !l.person) ||
      l.occurred > today()
  )
  if (bad >= 0) {
    problem.value = '请核对第 ' + (bad + 1) + ' 项的必填内容和金额'
    focusLine(bad, -1)
    return
  }
  busy.value = true
  try {
    const records = draftRecords(resolved.value, {
      kind,
      project: project.value,
      date: date.value,
      stage: null,
      original,
      allocated: allocated.value
    })
    await store.saveCosts(records, title)
    finishDraft()
    emit('saved', project.value)
  } catch (e) {
    problem.value = e.message
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.cost-entry,
.line,
label {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.cost-entry {
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
:global(.modal-box:has(.cost-entry .sheet)) {
  width: 1120px;
}
.charge {
  grid-auto-flow: column;
  align-items: center;
}
.charge select {
  padding: 5px 9px;
}
.edits {
  margin-left: auto;
}
.switch {
  display: flex;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  padding: 3px;
  border-radius: 10px;
}
.switch button {
  border: none;
  font-size: 13px;
  cursor: pointer;
  padding: 6px 12px;
  color: var(--text-secondary);
  background: transparent;
  border-radius: 7px;
}
.switch button[aria-pressed='true'] {
  background: var(--bg-primary);
  color: var(--accent);
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.09);
}
label,
.hint {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}
.meta,
.fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.fields {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.wide {
  grid-column: span 2;
}
.line {
  border: 1px solid var(--border-color);
  border-radius: 14px;
  padding: 14px;
  background: var(--bg-primary);
}
.top {
  display: flex;
  gap: 12px;
  align-items: center;
  font-size: 14px;
}
.sum,
.top b {
  margin-right: auto;
}
.top strong {
  color: var(--accent);
}
.entry-tools {
  display: grid;
  gap: 8px;
}
.quick,
.basis {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  font-size: 13px;
  color: var(--text-secondary);
}
.quick {
  padding: 12px 14px;
  background: var(--accent-light);
  border-radius: 12px;
}
.quick b,
.basis button[aria-pressed='true'] {
  color: var(--accent);
}
.quick label {
  flex: 1 1 140px;
  max-width: 220px;
}
.basis button {
  font: inherit;
  cursor: pointer;
  background: var(--bg-secondary);
  color: var(--text-primary);
  border: 1px solid var(--border-color);
  padding: 5px 10px;
  border-radius: 8px;
}
.basis button:hover,
.basis button[aria-pressed='true'] {
  border-color: var(--accent);
  background: var(--accent-light);
}
.line summary,
.batch-edit summary {
  cursor: pointer;
  font-size: 13px;
  color: var(--text-secondary);
}
.line details[open] summary,
.batch-edit[open] summary {
  margin-bottom: 10px;
}
.basis small,
.quick small {
  font-size: 12px;
}
.top,
.reuse,
.conversion {
  flex-wrap: wrap;
}
.reuse,
.conversion {
  display: flex;
  gap: 8px;
  align-items: center;
}
.conversion {
  justify-content: space-between;
  color: var(--accent);
  background: var(--accent-light);
  padding: 12px;
  border-radius: 10px;
  font-size: 13px;
}
.line-action {
  color: var(--accent);
  padding: 5px 0;
  border: 0;
  background: none;
  cursor: pointer;
  font-size: 13px;
}
.line-action:disabled {
  color: var(--text-secondary);
  opacity: 0.5;
  cursor: default;
}
.feedback {
  flex-basis: 100%;
  margin: 0;
  font-size: 13px;
}
.fill .form-input,
.reuse .form-input {
  max-width: 205px;
  flex: 1;
}
.fill .form-input[type='number'] {
  min-width: 76px;
}
.top .remove {
  font-size: 13px;
  padding: 5px 0;
}
.remove,
.problem {
  color: var(--danger);
}
.remove {
  background: none;
  border: 0;
  cursor: pointer;
}
.form-input {
  width: 100%;
  min-width: 0;
}
.compact {
  gap: 4px;
  padding: 8px 12px 12px;
}
.compact .fields {
  gap: 8px;
}
.compact label {
  font-size: 12px;
  gap: 4px;
}
.compact .form-input {
  padding: 6px 8px;
}
@media (min-width: 780px) {
  .compact .wide {
    grid-column: auto;
  }
  .compact .fields {
    grid-template-columns: 1.2fr 1.2fr 1.4fr 0.9fr 0.9fr 1fr;
  }
  .compact[data-kind='工资'] .fields {
    grid-template-columns: 1.1fr 1.1fr 1.2fr 0.75fr 0.8fr 0.95fr 1fr;
  }
  .compact[data-kind='报销'] .fields {
    grid-template-columns: 1fr 1fr 1.4fr 1fr 1.3fr;
  }
}
@media (max-width: 680px) {
  .meta,
  .fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .meta label:first-child {
    grid-column: span 2;
  }
  .sum {
    font-size: 12px;
  }
}
</style>
