<script>
import { archiveRecord } from '../services/libraryArchive.js'

// The record is already saved. Failing here must never trigger another write to the library.
export async function archiveCopy(item) {
  try {
    const { relativePath, reused } = await archiveRecord(item)
    return { relativePath, reused }
  } catch (error) {
    return { error: error?.message || '请检查归档目录后重试' }
  }
}
</script>

<script setup>
import WorkspaceIcon from './WorkspaceIcon.vue'

defineProps({ result: Object, busy: Boolean, previous: Boolean })
const emit = defineEmits(['retry'])
</script>

<template>
  <div v-if="result" class="archive-notice" :role="result.error ? 'alert' : 'status'">
    <WorkspaceIcon name="archive" :size="18" />
    <div>
      <strong v-if="result.error">资料已保存，归档副本未生成</strong>
      <strong v-else
        >{{ previous ? '上一条资料 · ' : ''
        }}{{ result.reused ? '内容未变，已复用归档副本' : '已生成归档副本' }}</strong
      >
      <p>{{ result.error || result.relativePath }}</p>
    </div>
    <button
      v-if="result.error"
      type="button"
      class="btn-secondary"
      :disabled="busy"
      @click="emit('retry')"
    >
      {{ busy ? '归档中…' : '重试归档' }}
    </button>
  </div>
</template>

<style scoped>
.archive-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: var(--desk-gap);
  padding: 14px 16px;
  border-radius: 12px;
  background: var(--accent-light);
  color: var(--accent);
}
.archive-notice[role='alert'] {
  background: color-mix(in srgb, var(--danger) 7%, var(--surface));
  color: var(--danger);
}
.archive-notice div {
  min-width: 0;
  flex: 1 1 200px;
  overflow-wrap: anywhere;
}
p {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 4px 0 0;
}
</style>
