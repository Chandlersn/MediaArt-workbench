<template>
  <CostLibrary
    :initial-kind="kind"
    :items="items"
    :busy="saving"
    :can-edit="canEdit"
    :error="error"
    :saved-id="savedId"
    :save-token="saveToken"
    @close="emit('close')"
    @save="saveItem"
  />
</template>
<script setup>
import { ref } from 'vue'
import CostLibrary from './CostLibrary.vue'
import { useFinanceStore } from '../stores/finance'
import { useToast } from '../composables/useToast'

const props = defineProps({ kind: String, items: Array, canEdit: Boolean })
const emit = defineEmits(['close'])
const store = useFinanceStore()
const toast = useToast()
const saving = ref(false)
const error = ref('')
const savedId = ref('')
const saveToken = ref(0)
async function saveItem(item) {
  if (!props.canEdit || saving.value) return
  saving.value = true
  error.value = ''
  try {
    await store.saveCatalogItem(item)
    savedId.value = item.id
    saveToken.value++
    toast.success(item.archived ? '已停用，历史单据保留' : '资料已保存')
  } catch (e) {
    error.value = e.message
  } finally {
    saving.value = false
  }
}
</script>
