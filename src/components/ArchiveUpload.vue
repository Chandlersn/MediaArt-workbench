<template>
  <Modal show title="上传归档文件" :close-on-overlay="false" @close="close">
    <div class="upload-stack">
      <strong>保存到 {{ destination }}</strong>
      <FileDropArea
        multiple
        :disabled="busy"
        @change="add"
        button-text="选择文件"
        hint="可多选，也可以拖放到这里"
      />
      <p>已按文件名填写标题，可直接上传。遇到重名会自动编号，保留已有文件。</p>
      <div v-for="(row, index) in queue" :key="row.id" class="upload-row">
        <label>
          {{ row.file.name }} · {{ bytes(row.file.size) }}
          <input
            v-model="row.title"
            :disabled="busy"
            :aria-label="'文件标题 ' + (index + 1)"
            placeholder="文件标题"
          />
        </label>
        <button
          type="button"
          :aria-label="'移除 ' + row.file.name"
          class="btn-secondary btn-sm"
          :disabled="busy"
          @click="queue.splice(index, 1)"
        >
          <WorkspaceIcon name="close" :size="15" />
        </button>
        <span v-if="row.error" role="alert">{{ row.error }}</span>
      </div>
      <p role="status" v-if="busy || feedback">
        {{ busy ? '正在上传 ' + progress + ' / ' + queue.length : feedback }}
      </p>
    </div>
    <template #footer>
      <button class="btn-secondary" :disabled="busy" @click="close">取消</button>
      <button
        class="btn-primary"
        :disabled="busy || !queue.length || queue.some(row => !row.title.trim())"
        @click="submit"
      >
        {{ busy ? '正在上传…' : '上传' + (queue.length ? ' ' + queue.length + ' 个文件' : '') }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, onBeforeUnmount } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { fetchWithAuth } from '../services/http.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { bytes } from '../utils/archives.js'
import { useToast } from '../composables/useToast'
import FileDropArea from './FileDropArea.vue'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({ folder: { type: String, required: true }, destination: String })
const emit = defineEmits(['uploaded', 'close'])
const { success } = useToast()
const busy = ref(false)
const queue = ref([])
const progress = ref(0)
const feedback = ref('')
let nextId = 0
let active = true
const close = () => {
  if (!busy.value) emit('close')
}
onBeforeRouteLeave(() => !busy.value)
onBeforeRouteUpdate(() => !busy.value)
onBeforeUnmount(() => {
  active = false
})

function add(event) {
  for (const file of event.target.files) {
    queue.value.push({
      id: ++nextId,
      file,
      title: file.name.replace(/\.[^.]+$/, '') || file.name,
      error: ''
    })
  }
  feedback.value = ''
}

async function submit() {
  if (busy.value || !props.folder) return
  busy.value = true
  progress.value = 0
  const session = getAuthSession()
  let numbered = 0
  for (const row of queue.value) {
    if (!active || session !== getAuthSession()) return
    progress.value++
    row.error = ''
    try {
      const data = new FormData()
      data.append('file', row.file)
      data.append('targetPath', props.folder)
      data.append('scope', 'archive')
      data.append('title', row.title.trim())
      const response = await fetchWithAuth('/api/upload', { method: 'POST', body: data })
      const result = await response.json()
      if (!response.ok || !result.success) throw new Error(result.message || '上传失败')
      if (result.renamed) numbered++
    } catch (e) {
      row.error = e.message
    }
  }
  if (!active || session !== getAuthSession()) return
  busy.value = false
  const failed = queue.value.filter(row => row.error)
  const count = queue.value.length - failed.length
  queue.value = failed
  feedback.value =
    '已归档 ' + count + ' 个文件' + (numbered ? '，其中 ' + numbered + ' 个重名文件已编号' : '')
  if (count) emit('uploaded')
  if (failed.length) {
    feedback.value += '。请检查上方失败项后重试。'
  } else {
    success(feedback.value)
    close()
  }
}
</script>

<style scoped>
.upload-stack,
.upload-row label {
  display: grid;
  gap: 10px;
  min-width: 0;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.upload-stack p {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
}
.upload-row {
  display: grid;
  align-items: end;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px;
}
.upload-row span {
  grid-column: 1/-1;
  color: var(--danger, #c24343);
}
.upload-row input {
  width: 100%;
  min-width: 0;
}
</style>
