<template>
  <Teleport to="body">
    <TransitionGroup name="message">
      <div role="status" v-for="msg in messages" :key="msg.id" :class="['message-box', `message-${msg.type}`]">
        <WorkspaceIcon class="message-icon" :name="icons[msg.type] || 'help'" :size="19" />
        <span class="message-text">{{ msg.message }}</span>
      </div>
    </TransitionGroup>
  </Teleport>
</template>

<script setup>
import WorkspaceIcon from './WorkspaceIcon.vue'
import { useMessage } from '../composables/useMessage'

const { messages } = useMessage()

const icons = { success: 'done', warning: 'warning', error: 'warning', info: 'help' }
</script>

<style scoped>
.message-box {
  max-width:calc(100vw - 32px);
  overflow-wrap:anywhere;
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 16px 32px;
  background: var(--surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  display: flex;
  align-items: center;
  gap: 12px;
  z-index: 9999;
  border: 2px solid;
}

.message-success {
  color:var(--success);
  border-color: var(--success, #22c55e);
}

.message-error {
  color:var(--danger);
  border-color: var(--danger, #ef4444);
}

.message-warning {
  color:var(--warning);
  border-color: var(--warning, #f59e0b);
}

.message-info {
  color:var(--accent);
  border-color: var(--accent, #3b82f6);
}

.message-icon {
  font-size: 24px;
}

.message-text {
  font-size: 16px;
  color: var(--text-primary);
  font-weight: 500;
}

.message-enter-active,
.message-leave-active {
  transition: all 0.3s ease;
}

.message-enter-from {
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.8);
}

.message-leave-to {
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.8);
}
</style>
