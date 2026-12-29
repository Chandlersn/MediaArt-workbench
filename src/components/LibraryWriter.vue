<script setup>
import { computed, nextTick, ref, useId } from 'vue'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { writingOptions } from '../utils/libraryWriting.js'

const props = defineProps({
  libraryId: String,
  field: { type: Object, required: true },
  modelValue: { type: String, default: '' },
  disabled: Boolean
})
const emit = defineEmits(['update:modelValue'])
const content = computed({
  get: () => props.modelValue,
  set: text => emit('update:modelValue', text)
})
const enlarged = ref(false)
const inline = ref(null)
const inputId = useId()
const editor = ref(null)
const options = computed(() => writingOptions(props.libraryId, props.field))
const lead = computed(() => props.libraryId === 'lib_reviews' && props.field.key === 'retrospect')
const count = computed(() => Array.from(content.value.trim()).length)
const canInsert = computed(
  () => options.value.outline.trim() && !content.value.includes(options.value.outline.trim())
)
async function toggle(expand) {
  const active = enlarged.value ? editor.value : inline.value
  const range = [active.selectionStart, active.selectionEnd]
  enlarged.value = expand
  await nextTick()
  const target = expand ? editor.value : inline.value
  target?.focus()
  target?.setSelectionRange(...range)
}
async function insert(text) {
  const next = content.value + (content.value && !content.value.endsWith('\n') ? '\n' : '')
  content.value = next + text
  await nextTick()
  const target = enlarged.value ? editor.value : inline.value
  target.focus()
  const position = next.length + text.split('\n')[0].length
  target.setSelectionRange(position, position)
}
</script>

<template>
  <section class="writer" :class="{ lead }">
    <div class="row">
      <label :for="inputId"> {{ field.label }} <small v-if="field.required">必填</small> </label>
      <span class="count">{{ count }} 字</span>
      <button
        v-if="canInsert"
        type="button"
        class="btn-text"
        @click="insert(options.outline.trim())"
      >
        插入提纲
      </button>
      <button
        type="button"
        class="btn-text"
        :aria-label="'展开写作 ' + field.label"
        @click="toggle(true)"
      >
        <WorkspaceIcon name="edit" :size="15" />展开写作
      </button>
    </div>
    <textarea
      ref="inline"
      :id="inputId"
      class="form-input"
      v-model="content"
      :disabled="disabled"
      :rows="lead ? 7 : 4"
      :placeholder="options.hint || '可直接粘贴文字，保留换行'"
      :aria-label="field.label"
      :required="field.required"
    />
    <div v-if="lead" class="starts">
      <span>快速起笔</span>
      <button
        v-for="label in ['值得保留', '遇到的问题', '下次行动']"
        :key="label"
        type="button"
        @click="insert('• ' + label + '  ')"
      >
        ＋ {{ label }}
      </button>
    </div>
    <Modal
      :show="enlarged"
      size="xlarge"
      :title="field.label"
      :close-on-overlay="false"
      @close="toggle(false)"
    >
      <textarea
        ref="editor"
        class="form-input manuscript"
        :aria-label="'展开编辑 ' + field.label"
        :placeholder="options.hint || '可直接粘贴文字，保留换行'"
        v-model="content"
        :disabled="disabled"
      />
      <template #footer>
        <span class="count">{{ count }} 字 · 关闭后保留在表单中</span>
        <button
          v-if="canInsert"
          class="btn-secondary"
          type="button"
          @click="insert(options.outline.trim())"
        >
          插入提纲
        </button>
        <button type="button" class="btn-primary" @click="toggle(false)">完成编辑</button>
      </template>
    </Modal>
  </section>
</template>

<style scoped>
.writer {
  min-width: 0;
  display: grid;
  gap: 9px;
  grid-column: 1/-1;
}
.row,
.starts {
  display: flex;
  align-items: center;
  gap: 6px 12px;
  flex-wrap: wrap;
}
.row label {
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 600;
}
.lead label {
  font-size: 16px;
}
small {
  color: var(--danger);
}
.count,
.starts {
  color: var(--text-secondary);
  font-size: 12px;
  margin-right: auto;
}
.row .btn-text:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.row .btn-text {
  cursor: pointer;
  background: transparent;
  border: 0;
  font: inherit;
  font-weight: 500;
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  padding: 0;
  min-height: 28px;
}
.starts button {
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-size: 12px;
  padding: 5px 9px;
  cursor: pointer;
}
.starts button:hover {
  color: var(--accent);
  border-color: var(--accent);
}
textarea.form-input {
  line-height: 1.85;
  padding: 12px 14px;
  font-size: 14px;
  min-width: 0;
  height: auto;
  resize: vertical;
}
textarea.manuscript {
  height: min(59vh, 620px);
  min-height: 160px;
  font-size: 16px;
  padding: 18px;
}
</style>
