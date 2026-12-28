<template>
  <CustomSelect v-if="field.type === 'select' || field.type === 'boolean'" v-model="value"
    class="extra-input" :aria-label="label" :disabled="disabled" :options="choices" />
  <textarea v-else-if="field.type === 'longText'" v-model="value" class="form-input extra-input"
    :aria-label="label" :disabled="disabled" rows="3" maxlength="4000" placeholder="可以填写多行内容" />
  <input v-else-if="field.type === 'date'" v-model="value" class="form-input extra-input"
    :aria-label="label" :disabled="disabled" type="date" min="0001-01-01" max="9999-12-31" />
  <input v-else v-model="value" class="form-input extra-input" :aria-label="label" :disabled="disabled"
    :inputmode="field.type === 'number' ? 'decimal' : 'text'" maxlength="500"
    :placeholder="field.type === 'number' ? '请输入数字' : '请输入内容'" />
</template>

<script setup>
import { computed } from 'vue'
import CustomSelect from './CustomSelect.vue'

const props = defineProps({ field: { type: Object, required: true }, label: String, disabled: Boolean })
const value = defineModel({ type: String, required: true })
const choices = computed(() => [
  { label: '未填写', value: '' },
  ...(props.field.type === 'boolean' ? ['是', '否'] : props.field.options || []).map(item => ({ label: item, value: item }))
])
</script>

<style scoped>
.extra-input { width: 100%; min-width: 0; max-width: 100%; }
textarea.extra-input { height: auto; resize: vertical; }
</style>
