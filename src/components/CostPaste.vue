<template>
  <details ref="panel" class="paste">
    <summary>从表格粘贴<span v-if="text.trim()"> · 尚未加入草稿</span></summary>
    <p v-if="kind === '工资'">
      可以只粘贴一列姓名，或带表头粘贴姓名、天数等列。单价可在草稿里统一填。
    </p>
    <p v-else-if="kind === '报销'">
      可只贴「事项、金额」两列和表头。空白分类按本项目相同摘要匹配，无法确定时用「其他」。
    </p>
    <p v-else>带表头粘贴摘要、数量等列，单价可在草稿里统一填。</p>
    <p>带表头可调整列顺序、指定各行阶段。无表头时依次为 {{ pasteOrder(kind).join('、') }}。</p>
    <textarea
      v-model="text"
      rows="4"
      class="form-input"
      aria-label="粘贴明细"
      placeholder="在此粘贴，每次最多 200 行。粘贴后可预览并选择要加入的明细。"
    />
    <p class="warn" role="alert" v-if="preview.error">{{ preview.error }}</p>
    <template v-if="preview.items">
      <p>
        {{ preview.header ? '已识别表头' : '按默认顺序读取' }} · {{ preview.items.length }} 行，已选
        {{ selected.length }} 项
        <template v-if="selected.length > pendingRates">
          · {{ pendingRates ? '已算 ' : '' }}{{ money(total) }}</template
        >
        <template v-if="pendingRates"> · {{ pendingRates }} 项待填单价</template>
      </p>
      <p v-if="kind === '工资' && preview.baseAmount" class="warn">
        「金额」按基础工资处理，加班费另加一次。若已含加班费，请将该列表头改为「合计」。
      </p>
      <p v-if="omissions" class="warn">{{ omissions }}。仅勾选的行会加入，加入后将清空粘贴区。</p>
      <p v-if="preview.ignored.length" class="warn">
        未使用的列有 {{ preview.ignored.join('、') }}。请确认预览金额，或修改表头。
      </p>
      <p v-if="!preview.items.length" class="warn">未找到明细，请连同表头一起复制。</p>
      <div v-else class="preview">
        <label v-for="item in preview.items" :key="item.index" :class="{ warn: item.error }">
          <input
            type="checkbox"
            :disabled="!!item.error"
            :checked="!!item.line && !excluded.has(item.index)"
            :aria-label="'加入第 ' + item.index + ' 行'"
            @change="toggle(item.index)"
          />
          <span>第 {{ item.index }} 行</span>
          <span v-if="item.error">{{ item.error }}</span>
          <template v-else>
            <span>
              {{
                [
                  item.line.stage,
                  item.line.person,
                  item.line.category,
                  item.line.title,
                  item.line.vendor
                ]
                  .filter(Boolean)
                  .join(' · ')
              }}
              <small v-if="kind !== '报销'"
                >{{ item.line.qty }} × {{ item.line.times }} ×
                {{ item.line.unit === '' ? '单价' : item.line.unit
                }}{{ item.line.extra ? ' + ' + item.line.extra : '' }}</small
              >
              <small v-if="item.note">{{ item.note }}</small>
              <small class="warn" v-if="item.duplicate"
                >与第 {{ item.duplicate }} 行相同，请核对</small
              >
              <small v-if="item.incomplete">草稿待填 {{ item.missing.join('、') }}</small>
            </span>
            <b>{{ item.value == null ? '待算' : money(item.value) }}</b>
          </template>
        </label>
      </div>
    </template>
    <div v-if="text.trim()" class="actions">
      <button type="button" class="btn-secondary" @click="text = ''">清空粘贴</button>
      <button type="button" class="btn-primary" :disabled="!selected.length" @click="append">
        加入草稿（{{ selected.length }} 项）
      </button>
    </div>
  </details>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { money } from '../utils/costs.js'
import { pasteOrder, previewCosts } from '../utils/costPaste.js'

const props = defineProps({ kind: { type: String, required: true } })
const emit = defineEmits(['append', 'pending'])
const panel = ref(null)
const text = ref('')
function accept(value) {
  if (text.value.trim()) return
  panel.value.open = true
  text.value = value
  panel.value.querySelector('textarea').focus()
}
defineExpose({ accept })
const preview = computed(() => {
  if (!text.value.trim()) return {}
  try {
    return previewCosts(text.value, props.kind)
  } catch (e) {
    return { error: e.message }
  }
})
const excluded = ref(new Set())
watch(preview, ({ items = [] }) => {
  excluded.value = new Set(items.filter(item => item.duplicate).map(item => item.index))
  emit('pending', Boolean(text.value.trim()))
})
const selected = computed(() =>
  (preview.value.items || []).filter(item => item.line && !excluded.value.has(item.index))
)
const omissions = computed(() => {
  const items = preview.value.items || []
  const invalid = items.filter(item => item.error && !item.summary).length
  const summaries = items.filter(item => item.summary).length
  const duplicates = items.filter(item => item.duplicate && excluded.value.has(item.index)).length
  return [
    invalid && `${invalid} 行有误`,
    summaries && `${summaries} 行汇总已跳过`,
    duplicates && `${duplicates} 行重复未勾选`
  ]
    .filter(Boolean)
    .join('，')
})
const pendingRates = computed(() => selected.value.filter(item => item.value == null).length)
const total = computed(() => selected.value.reduce((sum, item) => sum + (item.value ?? 0), 0))
function toggle(index) {
  if (!excluded.value.delete(index)) excluded.value.add(index)
}
function append() {
  if (!selected.value.length) return
  emit(
    'append',
    selected.value.map(item => ({ ...item.line, category: item.implicitCategory ? '' : item.line.category }))
  )
  text.value = ''
  panel.value.open = false
}
</script>

<style scoped>
.paste {
  padding: 12px 14px;
  border: 1px solid var(--border-color);
  border-radius: 12px;
  min-width: 0;
  font-size: 13px;
  overflow-wrap: anywhere;
  color: var(--text-secondary);
}
summary {
  color: var(--accent);
  cursor: pointer;
  font-weight: 600;
}
p {
  margin: 8px 0;
  line-height: 1.6;
}
textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 84px;
  resize: vertical;
}
.preview {
  max-height: 220px;
  overflow: auto;
}
.preview label {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  gap: 8px;
  padding: 9px 4px;
  border-bottom: 1px solid var(--border-color);
  align-items: center;
}
.preview label.warn {
  grid-template-columns: auto auto minmax(0, 1fr);
}
small {
  margin-top: 4px;
  display: block;
  font-size: 12px;
}
.warn {
  color: var(--danger);
}
b {
  color: var(--text-primary);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}
@media (max-width: 500px) {
  .preview label {
    grid-template-columns: auto auto minmax(0, 1fr);
  }
  b {
    grid-column: 3;
  }
}
</style>
