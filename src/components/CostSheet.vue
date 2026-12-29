<template>
  <div class="sheet">
    <div class="sheet-help">
      <span
        >回车或 Tab 移到下一格，Shift 反向。Ctrl + D 沿用上行数字，拖动数字格右下角可填充。</span
      >
      <span>点行号编辑详情</span>
    </div>
    <div ref="scroller" class="sheet-scroll">
      <table :aria-label="kind + '快速录入'" @keydown="move">
        <thead>
          <tr>
            <th class="row-id">行</th>
            <th v-for="col in columns" :key="col.key" :style="{ width: col.width + 'px' }">
              {{ col.name }}
            </th>
            <th class="result">金额（元）</th>
            <th class="actions">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ line, row, i } in rows" :key="line.key">
            <td>
              <button
                type="button"
                class="id"
                :aria-label="'第 ' + (i + 1) + ' 行详情'"
                @click="emit('detail', i)"
              >
                {{ i + 1 }}
              </button>
            </td>
            <td
              v-for="(col, index) in columns"
              :key="col.key"
              :data-row="i"
              :data-col="index"
              :class="{
                filling: inRange(i, col.key),
                derived: row[col.key] !== line[col.key] || !!line.supplied?.[col.key]
              }"
              :data-field="col.key"
            >
              <CostLookup
                v-if="col.lookup"
                class="cell"
                v-model.trim="line[col.key]"
                :aria-label="label(i, col)"
                :options="lookup[col.lookup]"
                :maxlength="col.max || 80"
                :placeholder="row[col.key] || col.hint || ''"
                :required="col.required && !row[col.key]"
                @update:model-value="releasePick(line, col.key)"
                @pick="pickCost(line, col.key, $event, kind, shared)"
              />
              <select
                v-else-if="col.key === 'chargeUnit'"
                class="cell"
                :value="line.chargeUnit || ''"
                :aria-label="label(i, col)"
                @change="setChargeUnit(line, $event.target.value)"
              >
                <option value="">
                  {{ kind === '工资' || line.timesBasis ? '默认天' : '默认次' }}
                </option>
                <option v-for="unit in chargeUnits" :key="unit">{{ unit }}</option>
              </select>
              <input
                v-else-if="col.key === 'receipt'"
                class="cell"
                v-model.trim="line.receipt"
                maxlength="300"
                :aria-label="label(i, col)"
              />
              <template v-else>
                <input
                  class="cell numeric"
                  :aria-label="label(i, col)"
                  type="number"
                  :min="col.min ?? 0"
                  :max="col.key === 'times' || col.key === 'qty' ? 100000 : 9999999999"
                  :step="col.key === 'qty' ? 1 : 0.01"
                  :required="row[col.key] === ''"
                  :value="line[col.key] === '' && col.key === 'unit' ? '' : row[col.key]"
                  :placeholder="String(row[col.key] ?? '')"
                  @input="
                    setCostNumber(
                      line,
                      col.key,
                      $event.target.value === '' ? '' : $event.target.valueAsNumber
                    )
                  "
                />
                <span
                  class="handle"
                  title="沿本列拖动填入相同数值"
                  @pointerdown.prevent="start($event, i, col.key)"
                  @pointermove="over"
                  @pointerup="drop"
                  @lostpointercapture="cancelDrag"
                />
              </template>
              <small v-if="col.key === 'person' && row.personLabel">{{ row.personLabel }}</small>
              <small
                v-else-if="col.key === 'person' && !row.personId && sameNames.has(row.person)"
                class="problem"
                >同名，请选人</small
              >
              <small v-if="row[col.key + 'Basis']">{{ row[col.key + 'Basis'] }}</small>
              <small v-if="col.key === 'title' && line.stage">{{ line.stage }}</small>
            </td>
            <td class="result">{{ amount(row) ? money(amount(row)) : '待填' }}</td>
            <td class="actions">
              <button
                type="button"
                :aria-label="'复制第 ' + (i + 1) + ' 行'"
                @click="emit('duplicate', i)"
              >
                复制
              </button>
              <button
                type="button"
                :disabled="count === 1"
                :aria-label="'移除第 ' + (i + 1) + ' 行'"
                @click="emit('remove', i)"
              >
                移除
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import CostLookup from './CostLookup.vue'
import { chargeUnits } from '../utils/costCatalog.js'
import { money, amount } from '../utils/costs.js'
import { pickCost, releasePick } from '../utils/costPick.js'
import { setChargeUnit, setCostNumber } from '../utils/costUnits.js'

const props = defineProps({
  kind: String,
  rows: Array,
  count: Number,
  lookup: Object,
  shared: Object,
  sameNames: Set
})
const emit = defineEmits(['focus', 'duplicate', 'remove', 'detail', 'fill', 'add'])
const scroller = ref(null)
const columns = computed(() => {
  const wage = props.kind === '工资',
    claim = props.kind === '报销'
  const who = {
    key: 'person',
    name: wage ? '领取人' : claim ? '报销人' : '人员 / 岗位',
    lookup: 'people',
    required: wage || claim,
    hint: '姓名或岗位',
    width: 116
  }
  const title = {
    key: 'title',
    name: wage ? '岗位 / 摘要' : '费用摘要',
    lookup: 'titles',
    required: true,
    max: 300,
    width: 124
  }
  const category = { key: 'category', name: '费用分类', lookup: 'fees', required: true, width: 100 }
  const list = wage
    ? [who, title, category]
    : claim
      ? [who, category, title]
      : [category, title, who]
  if (!claim)
    list.push(
      { key: 'qty', name: wage ? '人数' : '数量', width: 56, min: 1 },
      { key: 'times', name: '次数', width: 59, min: 0.01 },
      { key: 'chargeUnit', name: '计费单位', width: 76 }
    )
  list.push({ key: 'unit', name: claim ? '实报金额' : '单价', width: 85 })
  if (wage) list.push({ key: 'extra', name: '加班费', width: 72 })
  if (claim)
    list.push(
      { key: 'vendor', name: '商户', lookup: 'vendors', max: 120, width: 118 },
      { key: 'receipt', name: '凭证编号', width: 113 }
    )
  return list
})
const label = (i, col) => '第 ' + (i + 1) + ' 行' + col.name
function focus(i, column = 0) {
  const cells = scroller.value?.querySelectorAll('tbody td[data-row="' + i + '"]')
  const cell =
    column < 0
      ? Array.from(cells || []).find(el => el.querySelector('input:invalid')) || cells?.[0]
      : cells?.[column]
  const field = cell?.querySelector('input, select')
  field?.focus()
  field?.select?.()
}
defineExpose({ focus })
function move(event) {
  if (event.isComposing || event.defaultPrevented) return
  const cell = event.target.closest('td[data-row]')
  if (!cell) return
  const i = Number(cell.dataset.row),
    c = Number(cell.dataset.col)
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'd') {
    event.preventDefault()
    if (i > 0) emit('fill', columns.value[c].key, i - 1, i)
    return
  }
  if (!['Enter', 'Tab'].includes(event.key)) return
  const size = columns.value.length
  const target = i * size + c + (event.shiftKey ? -1 : 1)
  if (event.key === 'Tab' && (target < 0 || target >= props.count * size)) return
  event.preventDefault()
  if (target === props.count * size) emit('add')
  else if (target >= 0) emit('focus', Math.floor(target / size), target % size)
}
const drag = ref(null)
function start(e, i, key) {
  if (!e.isPrimary || e.button !== 0) return
  e.currentTarget.setPointerCapture(e.pointerId)
  drag.value = { from: i, to: i, key, pointer: e.pointerId }
}
function over(e) {
  const active = drag.value
  if (active?.pointer !== e.pointerId) return
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('td[data-row]')
  active.to =
    target && scroller.value.contains(target) && target.dataset.field === active.key
      ? Number(target.dataset.row)
      : active.from
}
function cancelDrag() {
  drag.value = null
}
function drop(e) {
  const active = drag.value
  if (active?.pointer !== e.pointerId) return
  over(e)
  if (active.from !== active.to) emit('fill', active.key, active.from, active.to)
  cancelDrag()
}
const inRange = (i, key) =>
  drag.value?.key === key && (i - drag.value.from) * (i - drag.value.to) <= 0
</script>
<style scoped>
.sheet {
  min-width: 0;
}
.sheet-help {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 8px;
}
.sheet-scroll {
  overflow: auto;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  background: var(--surface);
}
table {
  width: 100%;
  min-width: 868px;
  border-spacing: 0;
  table-layout: fixed;
  font-size: 13px;
  color: var(--text-primary);
}
td,
th {
  padding: 0;
  text-align: left;
  border-bottom: 1px solid var(--border-color);
  border-right: 1px solid var(--border-color);
  position: relative;
}
td:last-child,
th:last-child {
  border-right: none;
}
tbody tr:last-child td {
  border-bottom: none;
}
th {
  background: var(--bg-secondary);
  font-size: 12px;
  color: var(--text-secondary);
  padding: 10px 5px;
}
tr:focus-within,
.filling {
  background: var(--accent-light);
}
td:focus-within {
  box-shadow: inset 0 0 0 2px var(--accent);
  background: var(--surface);
}
td :deep(.cell) {
  width: 100%;
  min-width: 0;
  display: block;
  border: none;
  box-sizing: border-box;
  background: transparent;
  color: var(--text-primary);
  outline: none;
  border-radius: 0;
  font: inherit;
  height: 41px;
  padding: 6px;
}
td :deep(.cell::placeholder),
.derived :deep(.cell) {
  color: var(--accent);
  opacity: 1;
}
.cell.numeric {
  text-align: right;
  appearance: textfield;
  font-variant-numeric: tabular-nums;
}
select.cell {
  cursor: pointer;
  appearance: auto;
}
.cell::-webkit-inner-spin-button {
  appearance: none;
}
td small {
  display: block;
  overflow-wrap: anywhere;
  padding: 0 5px 6px;
  color: var(--text-secondary);
}
td small.problem {
  color: var(--danger);
}
.row-id {
  width: 34px;
  text-align: center;
}
.result {
  width: 98px;
  text-align: right;
  padding-right: 8px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.actions {
  width: 79px;
  text-align: center;
  white-space: nowrap;
}
button {
  border: none;
  background: transparent;
  padding: 7px 4px;
  font-size: 12px;
  color: var(--accent);
  cursor: pointer;
}
.id {
  width: 100%;
  height: 38px;
}
button:disabled {
  opacity: 0.4;
  cursor: default;
}
.handle {
  opacity: 0;
  touch-action: none;
  user-select: none;
  position: absolute;
  bottom: 0;
  right: 0;
  width: 9px;
  height: 9px;
  background: var(--accent);
  border: 1px solid var(--surface);
  cursor: crosshair;
}
td:hover .handle,
td:focus-within .handle {
  opacity: 1;
}
</style>
