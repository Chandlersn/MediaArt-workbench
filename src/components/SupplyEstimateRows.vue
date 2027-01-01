<template>
  <section v-if="rows.length" class="supply-estimates" aria-label="物料测算明细">
    <div class="supply-actions">
      <span>已选 {{ chosen }} / {{ rows.length }} 项</span>
      <button
        type="button"
        class="btn-secondary btn-sm"
        :disabled="disabled || !editable.length"
        @click="togglePage"
      >
        {{ allOnPage ? '取消本页' : '选择本页' }}
      </button>
      <button
        type="button"
        class="btn-secondary btn-sm"
        :disabled="disabled || !chosen"
        @click="clear"
      >
        清空选择
      </button>
      <button
        v-if="rows.length > size && firstIssue"
        type="button"
        class="btn-secondary btn-sm"
        :disabled="disabled"
        @click="locateIssue"
      >
        定位待核对项
      </button>
      <input
        v-if="rows.length > size"
        v-model.trim="query"
        type="search"
        class="search-input"
        aria-label="筛选物料"
        placeholder="按名称、规格或单位查找"
      />
    </div>
    <p v-if="rows.length > 200">清单超过 200 项，请分批勾选。翻页和筛选会保留已选项。</p>
    <p v-if="merged">名称、规格和单位相同的物料已合并数量，单价只需填写一次。</p>
    <p v-if="hasQuotes">费用库的报价仅供参考，选用前请核对规格和计量单位。</p>
    <div class="supply-grid supply-heading" aria-hidden="true">
      <span>物料与规格</span><span>数量</span><span>单价（元）</span><span>测算金额</span
      ><span>差额</span>
    </div>
    <div v-for="row in visible" :key="supplyKey(row)" class="supply-grid supply-row">
      <label class="item">
        <input
          type="checkbox"
          :checked="row.selected && !row.locked"
          :disabled="disabled || row.locked"
          :aria-label="'测算' + row.name"
          @change="row.selected = $event.target.checked"
        />
        <span>
          <strong>{{ row.name }}</strong>
          <small v-if="row.model">{{ row.model }}</small>
          <small v-if="row.count > 1">合并 {{ row.count }} 行</small>
        </span>
      </label>
      <span>
        {{ row.quantity }} {{ row.measure || '（未填单位）' }}
        <small v-if="row.previousQuantity && row.previousQuantity !== row.quantity"
          >原 {{ row.previousQuantity }}</small
        >
      </span>
      <div class="rate">
        <input
          :ref="el => remember(row, el)"
          type="number"
          inputmode="decimal"
          min="0.01"
          max="9999999999"
          step="0.01"
          class="form-input"
          placeholder="请输入单价"
          :aria-label="row.name + '单价'"
          :value="row.unit"
          :disabled="disabled || row.locked"
          :aria-invalid="!!row.error && row.selected"
          @keydown.enter.exact.prevent="nextRate(row)"
          @input="setUnit(row, $event.target.value)"
        />
        <select
          v-if="!row.locked && quotes.has(row.name)"
          :aria-label="row.name + '参考价'"
          :disabled="disabled"
          @change="chooseQuote(row, $event.target)"
        >
          <option value="">选用参考价</option>
          <option v-for="item in quotes.get(row.name)" :key="item.id" :value="item.unit">
            {{ money(cents(item.unit)) }} ·
            {{ [item.title || item.name, item.vendor].filter(Boolean).join(' · ') }}
          </option>
        </select>
      </div>
      <span class="value">
        <small class="mobile-label">测算金额</small>
        {{ valid(row) ? money(row.cents) : '—' }}
        <small v-if="row.priorCents != null">原 {{ money(row.priorCents) }}</small>
      </span>
      <span class="value">
        <small class="mobile-label">差额</small>
        <template v-if="row.locked">已转单</template>
        <template v-else-if="!valid(row)">—</template>
        <template v-else-if="row.priorCents == null">新增</template>
        <template v-else-if="row.priorCents === row.cents">无差额</template>
        <strong v-else :class="row.cents > row.priorCents ? 'higher' : 'lower'">
          {{ row.cents > row.priorCents ? '+' : '−'
          }}{{ money(Math.abs(row.cents - row.priorCents)) }}
        </strong>
      </span>
      <small v-if="row.error && (row.selected || row.locked)" class="issue">{{ row.error }}</small>
    </div>
    <p v-if="!visible.length">没有匹配的物料，请修改筛选条件。</p>
    <div v-if="pages > 1" class="supply-actions paging">
      <button type="button" class="btn-secondary btn-sm" :disabled="page <= 1" @click="page--">
        上一页
      </button>
      <span>{{ page }} / {{ pages }}</span>
      <button type="button" class="btn-secondary btn-sm" :disabled="page >= pages" @click="page++">
        下一页
      </button>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { cents, money } from '../utils/costs.js'
import { supplyKey, supplyQuotes } from '../utils/supplyEstimates.js'

const props = defineProps({
  rows: { type: Array, required: true },
  catalog: { type: Array, default: () => [] },
  disabled: Boolean
})
const query = ref('')
const page = ref(1)
const size = 20
const quotes = computed(() => supplyQuotes(props.catalog))
const hasQuotes = computed(() => props.rows.some(row => quotes.value.has(row.name)))
const merged = computed(() => props.rows.some(row => row.count > 1))
const chosen = computed(() => props.rows.filter(row => row.selected && !row.locked).length)
const firstIssue = computed(() => props.rows.find(row => row.selected && !row.locked && row.error))
const filtered = computed(() => {
  const key = query.value.toLowerCase()
  return key
    ? props.rows.filter(row =>
        [row.name, row.model, row.measure].some(text => text.toLowerCase().includes(key))
      )
    : props.rows
})
const pages = computed(() => Math.ceil(filtered.value.length / size))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const editable = computed(() => visible.value.filter(row => !row.locked))
const allOnPage = computed(() => editable.value.length && editable.value.every(row => row.selected))
const valid = row => Number.isSafeInteger(row.cents) && row.cents > 0
watch(
  () => props.rows,
  () => {
    query.value = ''
    page.value = 1
  }
)
watch(query, () => {
  page.value = 1
})
function togglePage() {
  const selected = !allOnPage.value
  for (const row of editable.value) row.selected = selected
}
function clear() {
  for (const row of props.rows) row.selected = false
}
function setUnit(row, value) {
  row.unit = value === '' ? '' : Number(value)
  row.selected = true
}
function chooseQuote(row, field) {
  if (field.value) setUnit(row, field.value)
  field.value = ''
}
const inputs = new Map()
function remember(row, el) {
  if (el) inputs.set(row, el)
  else inputs.delete(row)
}
async function focusRate(row) {
  const index = filtered.value.indexOf(row)
  if (index < 0) return
  page.value = Math.floor(index / size) + 1
  await nextTick()
  const input = inputs.get(row)
  input?.focus()
  input?.select()
}
function nextRate(row) {
  const index = filtered.value.indexOf(row)
  const next = filtered.value.find((item, i) => i > index && !item.locked)
  if (next) focusRate(next)
}
async function locateIssue() {
  query.value = ''
  await nextTick()
  focusRate(firstIssue.value)
}
</script>

<style scoped>
.supply-estimates {
  min-width: 0;
  font-size: 13px;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.supply-actions,
.item {
  display: flex;
  align-items: center;
  gap: 9px;
}
.supply-actions {
  flex-wrap: wrap;
  padding: 8px 0;
}
.paging {
  justify-content: flex-end;
}
.search-input {
  max-width: 280px;
  margin-left: auto;
}
.supply-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(0, 0.85fr) minmax(104px, 1fr) repeat(
      2,
      minmax(0, 1fr)
    );
  align-items: center;
  gap: 6px 12px;
  padding: 10px;
  overflow-wrap: anywhere;
}
.supply-heading {
  background: var(--bg-secondary);
  border-radius: 8px;
}
.supply-heading span:nth-last-child(-n + 2),
.value {
  text-align: right;
}
.supply-row {
  border-bottom: 1px solid var(--border);
}
small,
p,
.supply-heading {
  color: var(--text-secondary);
  font-size: 12px;
}
small {
  display: block;
  margin-top: 3px;
}
p {
  margin: 4px 0 10px;
}
.item {
  cursor: pointer;
}
.item input {
  flex-shrink: 0;
  accent-color: var(--accent);
}
.rate select,
.rate input {
  width: 100%;
  min-height: 32px;
  padding: 5px 8px;
  font-size: 13px;
}
.rate select {
  margin-top: 4px;
}
.issue {
  color: var(--danger);
  grid-column: 1 / -1;
}
.higher {
  color: var(--warning);
}
.lower {
  color: var(--teal);
}
.mobile-label {
  display: none;
}
@media (max-width: 760px) {
  .supply-heading {
    display: none;
  }
  .supply-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding: 12px 0;
  }
  .item {
    grid-column: 1 / -1;
  }
  .mobile-label {
    display: block;
  }
  .value {
    text-align: left;
  }
}
</style>
