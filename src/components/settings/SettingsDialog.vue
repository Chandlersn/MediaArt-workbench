<template>
  <div class="modal-overlay" @click.self="close">
    <div class="modal-content" :class="{ 'modal-lg': large }" role="dialog" aria-modal="true" :aria-label="title">
      <div class="modal-header">
        <h3>{{ title }}</h3>
        <button class="modal-close" aria-label="关闭窗口" :disabled="busy" @click="close">&times;</button>
      </div>
      <div class="modal-body"><slot /></div>
      <div class="modal-footer"><slot name="actions" /></div>
    </div>
  </div>
</template>

<script setup>
const props = defineProps({ title: { type: String, required: true }, large: Boolean, busy: Boolean })
const emit = defineEmits(['close'])
function close() {
  if (!props.busy) emit('close')
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal-content {
  background: var(--bg-secondary);
  border-radius: var(--radius-lg);
  width: 90%;
  max-width: 500px;
  max-height: 80vh;
  overflow: auto;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid var(--border-color);
}

.modal-header h3 {
  font-size: 16px;
  font-weight: 600;
  margin: 0;
}

.modal-close {
  background: none;
  border: none;
  font-size: 24px;
  cursor: pointer;
  color: var(--text-secondary);
}

.modal-body {
  padding: 20px;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 20px;
  border-top: 1px solid var(--border-color);
}

.modal-lg {
  max-width: 600px;
}

.modal-footer { flex-wrap: wrap; }
</style>
