<template>
  <Teleport to="body">
    <div v-for="dialog in dialogs" :key="dialog.id" class="confirm-dialog-overlay" @click.self="dialog.onCancel && dialog.onCancel()">
      <div v-dialog-focus role="dialog" aria-modal="true" :aria-label="dialog.title" @keydown.tab="trapDialogTab"
        @keydown.esc.stop="dialog.onCancel()" class="confirm-dialog" :class="`confirm-dialog-${dialog.type}`">
        <div class="confirm-dialog-header">
          <span class="confirm-dialog-icon"><WorkspaceIcon :name="getIcon(dialog.type)" :size="19" /></span>
          <h3 class="confirm-dialog-title">{{ dialog.title }}</h3>
        </div>
        <div class="confirm-dialog-body">
          <p v-if="dialog.message">{{ dialog.message }}</p>
          <input
            v-if="dialog.input"
            v-model="dialog.inputValue"
            class="confirm-dialog-input"
            :placeholder="dialog.inputPlaceholder"
            @keyup.enter="dialog.onConfirm"
          />
        </div>
        <div class="confirm-dialog-footer">
          <button
            v-if="dialog.cancelText"
            class="btn-secondary"
            @click="dialog.onCancel"
          >
            {{ dialog.cancelText }}
          </button>
          <button
            class="btn-primary"
            :class="{ 'btn-danger': dialog.type === 'danger' || dialog.type === 'warning' }"
            @click="dialog.onConfirm"
          >
            {{ dialog.confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { vDialogFocus, trapDialogTab } from '../utils/dialogFocus.js'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { useConfirmDialog } from '../composables/useConfirmDialog'

const { dialogs } = useConfirmDialog()

const getIcon = (type) => {
  const icons = { warning: 'help', danger: 'close', info: 'help', success: 'done' }
  return icons[type] || icons.info
}
</script>

<style scoped>
.confirm-dialog-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--overlay);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 9998;
}

.confirm-dialog {
  animation:wb-rise .18s ease-out;
  background: var(--surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  width: 400px;
  max-width: 90vw;
  overflow: hidden;
}

.confirm-dialog-header {
  background:var(--banner);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px 24px;
  border-bottom: 1px solid var(--border-light);
}

.confirm-dialog-icon {
  display:grid;
  place-items:center;
  width:34px;
  height:34px;
  color:var(--accent);
  background:var(--accent-light);
  border-radius:50%;
}
.confirm-dialog-danger .confirm-dialog-icon,.confirm-dialog-warning .confirm-dialog-icon {
  color:var(--danger);
  background:var(--danger-light);
}

.confirm-dialog-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.confirm-dialog-body {
  padding: 24px;
}

.confirm-dialog-body p {
  margin: 0;
  font-size: 14px;
  color: var(--text-secondary);
  overflow-wrap:anywhere;
  line-height: 1.6;
}

.confirm-dialog-input {
  width: 100%;
  margin-top: 14px;
  padding: 10px 12px;
  font-size: 14px;
  font-family: inherit;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text-primary);
  box-sizing: border-box;
  transition: all var(--transition-fast);
}

.confirm-dialog-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-light, rgba(59, 130, 246, 0.15));
}

.confirm-dialog-footer {
  flex-wrap:wrap;
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 16px 24px;
  background: var(--bg-secondary);
}

</style>
