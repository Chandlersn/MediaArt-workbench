<script setup>
import { computed, ref, nextTick } from 'vue'
import { useToast } from '../composables/useToast.js'
import { entryInstruction } from '../utils/entryTools.js'
import WorkspaceIcon from './WorkspaceIcon.vue'
import Modal from './Modal.vue'

const props = defineProps({ libraryId: String, libraryName: String, projectId: String })
const instruction = computed(() => entryInstruction(props))
const manual = ref(false)
const sample = ref(null)
const toast = useToast()
async function copy() {
  try {
    await navigator.clipboard.writeText(instruction.value)
    toast.success('已复制。粘贴到已连接工作台的 Codex 或 WorkBuddy，并附上要整理的材料。')
  } catch {
    manual.value = true
    await nextTick()
    sample.value?.select()
  }
}
</script>
<template>
  <button
    class="btn-secondary"
    type="button"
    title="复制当前范围的整理指令，粘贴到已连接的 Codex 或 WorkBuddy。资料和归档由你确认。"
    @click="copy"
  >
    <WorkspaceIcon name="copy" :size="16" />复制助手指令
  </button>
  <Modal :show="manual" title="用外部助手整理资料" size="large" @close="manual = false">
    <p>复制以下文字，连同材料发给已连接工作台的 Codex 或 WorkBuddy。在工作台核对后才会保存。</p>
    <textarea
      ref="sample"
      class="form-input"
      rows="11"
      aria-label="助手指令"
      readonly
      :value="instruction"
      @focus="$event.target.select()"
    />
    <template #footer><button class="btn-primary" @click="manual = false">完成</button></template>
  </Modal>
</template>
<style scoped>
p {
  margin: 0 0 12px;
  line-height: 1.6;
  color: var(--text-secondary);
}
textarea.form-input {
  height: auto;
  line-height: 1.7;
}
</style>
