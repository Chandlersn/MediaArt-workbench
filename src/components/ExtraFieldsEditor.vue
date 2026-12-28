<template>
  <section class="form-section extra-fields" aria-label="自定义字段">
    <div class="extra-head">
      <div>
        <h3>自定义字段</h3>
        <p v-if="!rows.length">可补充{{ meta.example }}等信息。</p>
        <p v-else>随{{ meta.title }}一起保存。常用字段会出现在新建{{ meta.title }}的表单中。</p>
      </div>
      <button type="button" class="btn-secondary" :disabled="disabled || rows.length >= 100" @click="open()">
        <WorkspaceIcon name="plus" :size="16" />添加字段
      </button>
    </div>

    <div v-if="suggestions.length" class="suggestions">
      <span>从常用字段添加</span>
      <button v-for="field in suggestions" :key="field.name" type="button" :disabled="disabled || rows.length >= 100"
        @click="rows = [...rows, blankField(field)]"><WorkspaceIcon name="plus" :size="14" />{{ field.name }}</button>
    </div>

    <div v-if="rows.length" class="form-grid extra-grid">
      <div v-for="(field, i) in rows" :key="fieldKey(field.name)" class="form-group" :class="{ wide: field.type === 'longText' }">
        <div class="extra-label">
          <span>{{ field.name }}</span>
          <small v-if="isPinned(field)">常用</small>
          <div class="tools">
            <button type="button" :aria-label="'编辑字段 ' + field.name" title="编辑字段" :disabled="disabled" @click="open(i)">
              <WorkspaceIcon name="edit" :size="15" />
            </button>
            <button type="button" class="remove" :aria-label="'移除字段 ' + field.name" title="移除字段" :disabled="disabled" @click="askRemove(i)">
              <WorkspaceIcon name="close" :size="15" />
            </button>
          </div>
        </div>
        <FieldValueInput :field="field" :label="field.name" :model-value="field.value" :disabled="disabled"
          @update:model-value="changeValue(i, $event)" />
        <small v-if="valueError(field)" class="field-error" role="alert">{{ valueError(field) }}</small>
      </div>
    </div>

    <Modal :show="editing" :title="index < 0 ? '添加自定义字段' : '编辑自定义字段'" :close-on-overlay="false" @close="editing = false">
      <form :id="formId" class="field-draft" @submit.prevent="apply">
        <label>字段名称
          <input v-model="name" aria-label="字段名称" class="form-input" :placeholder="'例如' + meta.example.split('、')[0]" maxlength="60">
        </label>
        <div class="draft-item">
          <span>字段类型</span>
          <CustomSelect v-model="type" aria-label="字段类型" :options="fieldTypes" />
        </div>
        <label v-if="type === 'select'">下拉选项
          <textarea v-model="optionsText" aria-label="下拉选项" class="form-input" rows="4" placeholder="每行输入一个选项" />
        </label>
        <div class="draft-item">
          <span>字段内容 <small>选填</small></span>
          <FieldValueInput v-model="value" :field="draft" label="字段内容" />
          <template v-if="value && valueError(draft)">
            <span class="field-error">{{ valueError(draft) }}</span>
            <button type="button" class="clear" @click="value = ''">清空原内容</button>
          </template>
        </div>
        <label class="pin">
          <input v-model="pinned" type="checkbox" aria-label="设为常用字段">
          <span>设为常用字段<small>以后新建{{ meta.title }}时自动显示，内容留空。已保存的其他{{ meta.title }}保持原样。</small></span>
        </label>
        <p v-if="error" class="field-error" role="alert">{{ error }}</p>
      </form>
      <template #footer>
        <button type="button" class="btn-secondary" @click="editing = false">取消</button>
        <button type="submit" class="btn-primary" :form="formId">{{ index < 0 ? '添加到表单' : '应用修改' }}</button>
      </template>
    </Modal>

    <Modal :show="removing" title="移除自定义字段" size="small" @close="removing = false">
      <div v-if="removing" class="field-draft">
        <p>保存后将从当前{{ meta.title }}移除「{{ rows[index].name }}」及其内容。其他记录不受影响。</p>
        <label v-if="isPinned(rows[index])" class="pin">
          <input v-model="unpin" type="checkbox">同时取消常用，以后新建{{ meta.title }}时不再显示
        </label>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary" @click="removing = false">取消</button>
        <button type="button" class="btn-danger" @click="remove">确认移除</button>
      </template>
    </Modal>
  </section>
</template>

<script setup>
import { computed, ref, useId, watch } from 'vue'
import { blankField, definitionOf, fieldError, fieldKey, fieldOptions, fieldScopes, fieldTypes, updateDefaults, valueError } from '../utils/extraFields.js'
import CustomSelect from './CustomSelect.vue'
import FieldValueInput from './FieldValueInput.vue'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({ scope: { type: String, required: true }, disabled: Boolean })
const rows = defineModel({ type: Array, required: true })
const defaults = defineModel('defaults', { type: Array, required: true })
const meta = computed(() => fieldScopes[props.scope])
const formId = useId()
const index = ref(-1)
const name = ref('')
const value = ref('')
const type = ref('text')
const optionsText = ref('')
const pinned = ref(false)
const editing = ref(false)
const removing = ref(false)
const unpin = ref(false)
const error = ref('')
const draft = computed(() => ({
  name: name.value.trim(), type: type.value, value: value.value,
  ...(type.value === 'select' ? { options: fieldOptions(optionsText.value) } : {})
}))
const definitions = computed(() => new Map(defaults.value.map(f => [fieldKey(f.name), f])))
watch([draft, pinned], () => { error.value = '' })
const suggestions = computed(() => {
  const used = new Set(rows.value.map(f => fieldKey(f.name)))
  return defaults.value.filter(f => !used.has(fieldKey(f.name)))
})

function isPinned(field) {
  if (!field) return false
  const stored = definitions.value.get(fieldKey(field.name))
  return stored && JSON.stringify(definitionOf(stored)) === JSON.stringify(definitionOf(field))
}

function changeValue(i, next) {
  const copy = rows.value.slice()
  copy[i] = { ...copy[i], value: next }
  rows.value = copy
}

function open(i = -1) {
  const field = rows.value[i]
  index.value = i
  name.value = field?.name ?? ''
  type.value = field?.type ?? 'text'
  optionsText.value = field?.options?.join('\n') ?? ''
  value.value = field?.value ?? ''
  pinned.value = !!isPinned(field)
  error.value = ''
  editing.value = true
}

function apply() {
  const item = draft.value
  const previous = rows.value[index.value]
  const others = rows.value.filter((_, i) => i !== index.value)
  if (valueError(item)) return
  error.value = fieldError(props.scope, item, others)
  if (error.value) return
  try {
    defaults.value = updateDefaults(defaults.value, isPinned(previous) ? previous.name : null, item, pinned.value)
  } catch (e) {
    error.value = e.message
    return
  }
  others.splice(index.value === -1 ? others.length : index.value, 0, item)
  rows.value = others
  editing.value = false
}

function askRemove(i) {
  index.value = i
  unpin.value = false
  removing.value = true
}

function remove() {
  const item = rows.value[index.value]
  if (unpin.value) defaults.value = updateDefaults(defaults.value, item.name, item, false)
  rows.value = rows.value.filter((_, i) => i !== index.value)
  removing.value = false
}
</script>

<style scoped>
.extra-fields { border-top: 1px solid var(--border); padding-top: 18px; }
.extra-head, .extra-label, .tools, .suggestions, .suggestions button, .pin { display: flex; align-items: center; gap: 8px; }
.extra-head { justify-content: space-between; flex-wrap: wrap; }
.extra-head h3 { font-size: 17px; margin: 0; }
.extra-head p, .suggestions, .pin small, .draft-item small { font-size: 13px; color: var(--text-secondary); }
.extra-head p { margin: 4px 0 0; }
.suggestions { margin-top: 14px; flex-wrap: wrap; }
.suggestions button, .extra-label small { background: var(--accent-light); color: var(--accent); padding: 3px 8px; border-radius: 8px; }
.suggestions button { border: 0; cursor: pointer; font-size: 13px; max-width: 100%; overflow-wrap: anywhere; }
.extra-grid { margin-top: 16px; }
.extra-label > span, .field-draft { overflow-wrap: anywhere; }
.extra-label small { white-space: nowrap; font-weight: 500; font-size: 12px; }
.tools { margin-left: auto; gap: 2px; flex-shrink: 0; }
.tools button, .clear { border: 0; background: transparent; color: var(--text-secondary); cursor: pointer; }
.tools button { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 8px; }
.tools button:hover { background: var(--accent-light); color: var(--accent); }
.tools .remove:hover { background: var(--danger-light); color: var(--danger); }
.field-draft, .draft-item, .field-draft label:not(.pin) { display: grid; gap: 8px; min-width: 0; }
.field-draft { gap: 16px; line-height: 1.55; color: var(--text-primary); }
.field-draft textarea { resize: vertical; height: auto; }
.pin { align-items: flex-start; padding: 12px; border-radius: 10px; background: var(--bg-primary); cursor: pointer; }
.pin input { margin-top: 4px; accent-color: var(--accent); }
.pin small { display: block; margin-top: 3px; }
.wide { grid-column: 1 / -1; }
.field-error, .clear { font-size: 13px; color: var(--danger); margin: 0; }
.clear { justify-self: start; color: var(--accent); }
</style>
