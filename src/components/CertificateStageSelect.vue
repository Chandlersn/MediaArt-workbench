<template>
  <CustomSelect v-bind="$attrs" :model-value="modelValue" :aria-label="label" :disabled="disabled" :options="options" @change="select" />
  <Modal :show="open" title="自定义证书阶段" size="small" @close="open = false">
    <label class="round-name">阶段名称
      <input v-model="name" class="form-input" aria-label="证书阶段名称" placeholder="例如 作品联评" maxlength="50" @keydown.enter.prevent="apply">
    </label>
    <p v-if="name && invalid" class="round-error" role="alert">{{ invalid }}</p>
    <p class="round-note">只用于本次制证。常用阶段可以在项目表单或「资料配置」里设置。</p>
    <template #footer>
      <button type="button" class="btn-secondary" @click="open = false">取消</button>
      <button type="button" class="btn-primary" :disabled="!!invalid || disabled" @click="apply">使用此阶段</button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref } from 'vue'
import CustomSelect from './CustomSelect.vue'
import Modal from './Modal.vue'
import { stageError, withHistory } from '../utils/stages.js'
import { ROUND_ORDER } from '../utils/certificateLedger.js'
defineOptions({ inheritAttrs: false })
const props = defineProps({
  modelValue: String, label: String, names: { type: Array, required: true }, disabled: Boolean
})
const emit = defineEmits(['update:modelValue'])
const open = ref(false)
const name = ref('')
const invalid = computed(() => stageError(name.value.trim()))
const options = computed(() => [
  ...withHistory(ROUND_ORDER, [...props.names, props.modelValue])
    .filter(value => value !== '__custom__').map(value => ({ label: value, value })),
  { value: '__custom__', label: '自定义阶段…' }
])
function select(value) {
  if (value === '__custom__') {
    name.value = ''
    open.value = true
  } else emit('update:modelValue', value)
}
function apply() {
  if (props.disabled || invalid.value) return
  emit('update:modelValue', name.value.trim())
  open.value = false
}
</script>

<style scoped>
.round-name { display: grid; gap: 8px; }
.round-note, .round-error { font-size: 13px; line-height: 1.65; color: var(--text-secondary); margin: 10px 0 0; }
.round-error { color: var(--danger); }
</style>
