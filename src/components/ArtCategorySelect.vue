<template>
  <div class="category-heading">
    <label :for="typing ? inputId : undefined">艺术类别 *</label>
    <button type="button" :disabled="disabled" @click="typing ? cancel() : start()">
      {{ typing ? '取消输入' : '手动输入' }}
    </button>
  </div>
  <CustomSelect
    v-if="!typing"
    ref="picker"
    aria-label="类别"
    :model-value="selected"
    :options="options"
    :disabled="disabled"
    style="width: 100%"
    @change="choose"
  />
  <template v-else>
    <input
      :id="inputId"
      ref="input"
      class="form-input"
      type="text"
      aria-label="自定义艺术类别"
      :aria-describedby="hintId"
      :disabled="disabled"
      v-model="draft"
      :list="listId"
      placeholder="例如 街舞、书法、器乐"
      autocomplete="off"
      @keydown.esc.stop="cancel"
    />
    <datalist :id="listId">
      <option v-for="name in names" :key="name" :value="name" />
    </datalist>
    <small :id="hintId" class="category-hint">
      {{
        selected && names.includes(selected)
          ? `将沿用「${selected}」`
          : '保存选手后，可在下拉列表中再次选用。'
      }}
    </small>
  </template>
</template>

<script setup>
import { computed, nextTick, ref, useId } from 'vue'
import CustomSelect from './CustomSelect.vue'
import { resolveCategory } from '../utils/artCategories.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  names: { type: Array, required: true },
  disabled: Boolean
})
const emit = defineEmits(['update:modelValue'])
const inputId = useId()
const hintId = useId()
const listId = useId()
const input = ref(null)
const picker = ref(null)
const typing = ref(false)
const draft = computed({
  get: () => props.modelValue,
  set: text => emit('update:modelValue', text)
})
const selected = computed(() => resolveCategory(draft.value, props.names))
const options = computed(() => {
  const items = props.names.map(label => ({ value: label, label }))
  if (selected.value && !props.names.includes(selected.value))
    items.push({ value: selected.value, label: selected.value })
  // A number cannot collide with any user-entered category, including "-1".
  return [{ value: '', label: '请选择' }, { value: -1, label: '自定义类别…' }, ...items]
})
let previous = ''
function start() {
  previous = props.modelValue
  typing.value = true
  nextTick(() => {
    input.value?.focus()
    input.value?.select()
  })
}
function cancel(event) {
  if (event?.isComposing || props.disabled) return
  draft.value = previous
  typing.value = false
  nextTick(() => picker.value?.$el.querySelector('[role=combobox]')?.focus())
}
function choose(choice) {
  if (choice === -1) start()
  else draft.value = choice
}
</script>

<style scoped>
.category-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.category-heading button {
  font: inherit;
  font-size: 13px;
  color: var(--accent);
  cursor: pointer;
  background: none;
  border: 0;
  padding: 0;
}
.category-heading button:enabled:hover {
  text-decoration: underline;
}
.category-heading button:disabled {
  opacity: 0.5;
  cursor: default;
}
.category-hint {
  color: var(--text-secondary);
  line-height: 1.45;
  overflow-wrap: anywhere;
}
</style>
