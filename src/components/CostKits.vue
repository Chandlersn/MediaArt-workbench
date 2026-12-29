<template>
  <details class="kits" @paste.stop>
    <summary>常用组合</summary>
    <div v-if="available.length" class="section">
      <div class="actions">
        <select class="form-input" aria-label="选择常用组合" v-model="selectedId" :disabled="busy">
          <option value="">选择常用组合</option>
          <option v-for="kit in available" :key="kit.id" :value="kit.id">
            {{ kit.target === '工资' ? '团队' : '费用' }} · {{ kit.name }}（{{
              kit.lines.length
            }}
            条）{{ kit.archived ? ' · 已停用' : '' }}
          </option>
        </select>
        <button
          type="button"
          v-if="selected"
          class="btn-secondary"
          :disabled="busy"
          @click="toggle"
        >
          {{ selected.archived ? '恢复组合' : '停用组合' }}
        </button>
      </div>
      <template v-if="preview.length">
        <p v-if="dynamic">以当前项目和阶段重新取数，缺少数据时请手填。</p>
        <p v-if="duplicates" class="warning">{{ duplicates }} 条明细可能重复，已默认取消勾选。</p>
        <div class="preview">
          <label v-for="({ row, warning, duplicate }, i) in preview" :key="i">
            <input
              type="checkbox"
              :checked="included(i)"
              :aria-label="'使用组合第 ' + (i + 1) + ' 行'"
              :disabled="busy"
              @change="toggleRow(i)"
            />
            <span>
              {{ [personName(row), row.title, row.category].filter(Boolean).join(' · ') }}
              <small v-if="warning || duplicate" class="warning">{{
                [warning, duplicate ? '可能重复' : ''].filter(Boolean).join(' · ')
              }}</small>
            </span>
            <b
              >{{ row.qtyBasis || row.qty }} × {{ row.timesBasis || row.times }} ×
              {{ money(cents(row.unit)) }} / {{ chargeUnitName(row, kind) }}</b
            >
          </label>
        </div>
        <div class="actions">
          <span>加入后仍可修改和叠加其他组合</span>
          <button
            type="button"
            class="btn-primary"
            :disabled="busy || !chosen.length"
            @click="append"
          >
            加入草稿（{{ chosen.length }} 条）
          </button>
        </div>
      </template>
    </div>
    <div class="section">
      <div class="actions">
        <input
          type="text"
          class="form-input"
          aria-label="组合名称"
          maxlength="80"
          :disabled="busy"
          v-model="name"
          :placeholder="kind === '工资' ? '组合名称，如现场执行团队' : '组合名称，如赛事物料包'"
        />
        <button
          type="button"
          class="btn-secondary"
          :disabled="busy || !name.trim() || !!previous?.archived"
          @click="save"
        >
          {{ busy ? '保存中…' : previous ? '确认更新组合' : '保存组合' }}
        </button>
      </div>
      <p v-if="previous?.archived" class="warning">同名组合已停用，先恢复或换一个名称。</p>
      <p v-else-if="previous" class="warning">
        将用当前 {{ lines.length }} 条明细替换「{{ previous.name }}」中的
        {{ previous.lines.length }} 条，已保存的单据保持原样。
      </p>
      <p v-else>
        把当前 {{ lines.length }} 条草稿存为{{
          kind === '工资' ? '团队' : '费用组合'
        }}，可跨项目复用。仅保留人员、分类、摘要、数量、计费依据和单价。
      </p>
      <p v-if="hasExtra">加班费按本次实际发生额记录，不计入组合。</p>
    </div>
    <p v-if="error" class="warning" role="alert">{{ error }}</p>
    <p v-else-if="message" class="message" role="status">{{ message }}</p>
  </details>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { cents, chargeUnitName, money, personName } from '../utils/costs.js'
import { findKit, makeKit, previewKit } from '../utils/costKits.js'

const props = defineProps({
  kind: { type: String, required: true },
  lines: { type: Array, required: true },
  kits: { type: Array, default: () => [] },
  catalog: { type: Array, default: () => [] },
  persist: { type: Function, required: true }
})
const emit = defineEmits(['append', 'busy'])
const busy = ref(false)
const selectedId = ref('')
const name = ref('')
const error = ref('')
const message = ref('')
const overrides = ref(new Map())
const available = computed(() =>
  props.kits.filter(k => k.target === props.kind || (props.kind === '测算' && k.target === '工资'))
)
const selected = computed(() => available.value.find(k => k.id === selectedId.value))
const previous = computed(() => findKit(props.kits, props.kind, name.value))
const hasExtra = computed(() => props.lines.some(l => l.extra > 0))
const preview = computed(() => previewKit(selected.value, props.kind, props.catalog, props.lines))
const dynamic = computed(() => preview.value.some(({ row }) => row.qtyBasis || row.timesBasis))
const duplicates = computed(() => preview.value.filter(item => item.duplicate).length)
function included(i) {
  const { duplicate, archivedFee } = preview.value[i]
  return overrides.value.get(i) ?? !(duplicate || archivedFee)
}
const chosen = computed(() => preview.value.filter((_, i) => included(i)))
function toggleRow(i) {
  overrides.value.set(i, !included(i))
}
function clearFeedback() {
  error.value = ''
  message.value = ''
}
watch([selectedId, name], clearFeedback, { flush: 'sync' })
watch(selected, () => overrides.value.clear())

async function write(item, success) {
  busy.value = true
  emit('busy', true)
  try {
    await props.persist(item)
    selectedId.value = ''
    name.value = ''
    message.value = success
  } catch (e) {
    error.value = e.message || '保存失败，请重试'
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
function save() {
  if (busy.value) return
  clearFeedback()
  try {
    const kit = makeKit(props.kind, name.value, props.lines, previous.value)
    write(kit, '已保存「' + kit.name + '」，共 ' + kit.lines.length + ' 条。草稿仍需单独保存。')
  } catch (e) {
    error.value = e.message
  }
}
function toggle() {
  if (busy.value || !selected.value) return
  clearFeedback()
  const item = selected.value
  write(
    { ...item, archived: !item.archived },
    (item.archived ? '已恢复' : '已停用') + '「' + item.name + '」'
  )
}
function append() {
  if (busy.value || !chosen.value.length) return
  const rows = chosen.value.map(item => item.row)
  emit('append', rows)
  selectedId.value = ''
  message.value = '已加入 ' + rows.length + ' 条，核对后即可保存。'
}
</script>

<style scoped>
.kits {
  min-width: 0;
  font-size: 13px;
  padding: 12px 14px;
  color: var(--text-secondary);
  border: 1px solid var(--border-color);
  border-radius: 12px;
  overflow-wrap: anywhere;
}
summary,
.message {
  color: var(--accent);
  font-weight: 600;
}
summary {
  cursor: pointer;
}
.section {
  margin-top: 10px;
}
.section + .section {
  padding-top: 10px;
  border-top: 1px solid var(--border-color);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.actions .form-input {
  flex: 1 1 190px;
  min-width: 0;
  max-width: 100%;
}
p {
  margin: 8px 0 0;
}
.preview {
  margin: 8px 0;
  overflow: auto;
  max-height: 190px;
}
.preview label {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 4px 10px;
  align-items: center;
  padding: 8px 4px;
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
}
small {
  display: block;
  margin-top: 4px;
  font-size: 12px;
}
b {
  color: var(--text-primary);
  font-weight: 500;
}
.warning {
  color: var(--danger);
}
@media (max-width: 560px) {
  .preview label {
    grid-template-columns: auto minmax(0, 1fr);
  }
  b {
    grid-column: 2;
  }
}
</style>
