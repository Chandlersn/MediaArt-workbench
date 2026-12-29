<template>
  <Modal
    show
    size="large"
    :close-on-overlay="false"
    :title="draft.id ? '资料库设置' : '新建资料库'"
    @close="close"
  >
    <form id="library-settings" @submit.prevent="save" @keydown.enter="stopImplicitSave">
      <div class="pair">
        <label
          >资料库名称<input
            class="form-input"
            v-model="draft.name"
            required
            maxlength="40"
            placeholder="例如 灯光设备"
        /></label>
        <label
          >分组<input
            class="form-input"
            list="library-groups"
            v-model="draft.group"
            maxlength="32"
            placeholder="选择或输入新分组"
        /></label>
        <datalist id="library-groups">
          <option v-for="name in groups" :key="name" :value="name" />
        </datalist>
      </div>
      <label
        >说明<input
          class="form-input"
          v-model="draft.desc"
          maxlength="160"
          placeholder="简单描述本库收录的资料（选填）"
      /></label>
      <div class="appearance">
        <div role="group" aria-label="卡片图标" class="picks">
          <button
            type="button"
            v-for="(label, icon) in icons"
            :key="icon"
            :title="label"
            :aria-label="label + '图标'"
            :aria-pressed="draft.icon === icon"
            @click="chooseIcon(icon)"
          >
            <WorkspaceIcon :name="icon" :size="17" />
          </button>
        </div>
        <div role="group" aria-label="图标颜色" class="picks colors">
          <button
            v-for="(name, hex) in colors"
            type="button"
            :key="hex"
            :title="name"
            :aria-label="name"
            :style="{ '--tone': hex }"
            :aria-pressed="draft.color === hex"
            @click="chooseColor(hex)"
          >
            <WorkspaceIcon v-if="draft.color === hex" name="done" :size="15" />
          </button>
        </div>
      </div>

      <div class="section-title">
        <strong>资料字段</strong>
        <small>{{ draft.fields.length }} / 50</small>
        <button
          type="button"
          class="btn-secondary btn-sm"
          @click="add"
          :disabled="draft.fields.length >= 50"
        >
          <WorkspaceIcon name="plus" :size="15" />添加字段
        </button>
      </div>
      <p class="note">
        每条资料都可填写标题、标签、记录人、说明和业务关联。{{
          used.size
            ? '已有内容的字段可以改名，清空该列内容后可改类型或移除。'
            : '在这里添加本库特有的字段。'
        }}
      </p>
      <div class="field-list">
        <div class="field" v-for="(f, i) in draft.fields" :key="f.key">
          <input
            class="form-input"
            v-model="f.label"
            :aria-label="'字段名称 ' + (i + 1)"
            maxlength="40"
            placeholder="字段名称"
            required
            :ref="el => (fieldRefs[f.key] = el)"
          />
          <select
            class="form-input"
            v-model="f.kind"
            :aria-label="'字段类型 ' + (i + 1)"
            :disabled="used.has(f.key)"
          >
            <option v-for="(name, key) in kinds" :value="key" :key="key">{{ name }}</option>
          </select>
          <div class="field-actions">
            <label
              ><input
                type="checkbox"
                v-model="f.required"
                :aria-label="'必填 ' + (i + 1)"
              />必填</label
            >
            <button
              type="button"
              title="上移"
              :aria-label="'上移字段 ' + (i + 1)"
              @click="move(i, -1)"
              :disabled="!i"
            >
              <WorkspaceIcon name="prev" :size="15" />
            </button>
            <button
              type="button"
              title="下移"
              :aria-label="'下移字段 ' + (i + 1)"
              @click="move(i, 1)"
              :disabled="i === draft.fields.length - 1"
            >
              <WorkspaceIcon name="next" :size="15" />
            </button>
            <button
              type="button"
              :title="used.has(f.key) ? '字段已有内容' : '移除'"
              :aria-label="'移除字段 ' + (i + 1)"
              @click="remove(i)"
              :disabled="used.has(f.key)"
            >
              <WorkspaceIcon name="trash" :size="15" />
            </button>
          </div>
          <textarea
            v-if="f.kind === 'select'"
            class="form-input options"
            v-model="optionText[f.key]"
            :aria-label="'字段选项 ' + (i + 1)"
            placeholder="每行一个选项"
            rows="3"
            required
          />
          <details v-if="f.kind === 'textarea'" class="writing">
            <summary>填写提示与提纲 · {{ reviewSources[reviewSource(draft.id, f)] }}</summary>
            <label>新建时带入
              <select class="form-input" :aria-label="'内容来源 ' + (i + 1)"
                :value="reviewSource(draft.id, f)" @change="f.reviewSource = $event.target.value">
                <option v-for="(name, key) in reviewSources" :key="key" :value="key">{{ name }}</option>
              </select>
            </label>
            <small>选择项目数据后，关联已结项的项目即可带入看板摘要，只补空白处。</small>
            <label>填写提示
              <input class="form-input" :aria-label="'填写提示 ' + (i + 1)" maxlength="240"
                :value="writingOptions(draft.id, f).hint" @input="f.hint = $event.target.value"
                placeholder="例如，建议记录这次的难点和下次做法" />
            </label>
            <label>常用提纲
              <textarea class="form-input" :aria-label="'常用提纲 ' + (i + 1)" rows="4"
                :value="writingOptions(draft.id, f).outline" @input="f.outline = $event.target.value"
                maxlength="4000" placeholder="一行一个小标题，写资料时可一键插入" />
            </label>
          </details>
        </div>
      </div>
    </form>
    <template #footer>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
      <div v-if="draft.id" class="admin">
        <button
          v-if="store.canDelete"
          class="remove"
          :title="rows.length ? '有资料的库不可删除' : '删除空库'"
          :disabled="busy || !!rows.length"
          type="button"
          @click="erase"
        >
          删除空库
        </button>
        <button type="button" class="copy" @click="copy" :disabled="busy" title="只复制字段和设置">
          复制结构
        </button>
      </div>
      <button class="btn-secondary" type="button" :disabled="busy" @click="close">取消</button>
      <button class="btn-primary" type="submit" form="library-settings" :disabled="busy">
        {{ draft.id ? '保存设置' : '创建资料库' }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, computed, nextTick } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useLibraryStore } from '../stores'
import { makeFieldKey, validateLibrary } from '../utils/businessLibraries.js'
import { reviewSources, reviewSource, writingOptions } from '../utils/libraryWriting.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({ library: Object, group: String })
const emit = defineEmits(['saved', 'deleted', 'close'])
const store = useLibraryStore()
const { confirm } = useConfirmDialog()
const icons = {
  folder: '文件夹',
  book: '手册',
  team: '团队',
  building: '场地',
  parcel: '物料',
  stage: '赛事',
  calendar: '日程',
  monitor: '设备',
  images: '图像',
  check: '清单'
}
const colors = {
  '#3868c9': '蓝色',
  '#0d876b': '绿色',
  '#8752b5': '紫色',
  '#be6928': '橙色',
  '#c54668': '玫红色',
  '#526881': '灰蓝色'
}
const kinds = {
  text: '单行文字',
  textarea: '多行文字',
  number: '数字',
  date: '日期',
  select: '单选',
  url: '网址'
}
const groups = computed(() => [...new Set(store.libraries.map(lib => lib.group).filter(Boolean))])
const draft = ref(
  props.library
    ? JSON.parse(JSON.stringify(props.library))
    : {
        name: '',
        group: props.group || '',
        desc: '',
        icon: 'folder',
        color: '#3868c9',
        fields: []
      }
)
const rows = computed(() => (draft.value.id ? store.itemsByCategory(draft.value.id) : []))
const used = computed(() => {
  const keys = new Set()
  for (const row of rows.value)
    for (const [key, value] of Object.entries(row.fields || {})) {
      if (value !== null && value !== '' && value !== undefined) keys.add(key)
    }
  return keys
})
const optionText = ref(
  Object.fromEntries(draft.value.fields.map(f => [f.key, (f.options || []).join('\n')]))
)
const fieldRefs = Object.create(null)
const busy = ref(false)
const problem = ref('')
const snapshot = () => JSON.stringify([draft.value, optionText.value])
let initial = snapshot()
function chooseColor(color) {
  draft.value.color = color
}
function chooseIcon(icon) {
  draft.value.icon = icon
}
function add() {
  const key = makeFieldKey()
  draft.value.fields.push({ key, label: '', kind: 'text', required: false })
  nextTick(() => fieldRefs[key]?.focus())
}
function move(i, dir) {
  const fields = draft.value.fields
  fields.splice(i + dir, 0, fields.splice(i, 1)[0])
}
function remove(i) {
  const field = draft.value.fields[i]
  if (used.value.has(field.key)) return
  delete optionText.value[field.key]
  draft.value.fields.splice(i, 1)
}
function copy() {
  if (draft.value.id === 'lib_reviews') {
    for (const field of draft.value.fields) {
      if (field.kind === 'textarea') Object.assign(field, writingOptions(draft.value.id, field), { reviewSource: reviewSource(draft.value.id, field) })
    }
  }
  delete draft.value.id
  delete draft.value.position
  draft.value.name = draft.value.name.slice(0, 35) + ' 副本'
  problem.value = ''
  nextTick(() => document.querySelector('#library-settings input')?.select())
}
function stopImplicitSave(e) {
  if (e.target.tagName === 'INPUT' && !e.isComposing) e.preventDefault()
}
async function canLeave() {
  if (busy.value) return false
  return (
    initial === snapshot() ||
    confirm({
      title: '放弃资料库设置？',
      message: '尚未保存的更改将丢失。',
      confirmText: '放弃修改',
      cancelText: '继续编辑'
    })
  )
}
onBeforeRouteLeave(canLeave)
async function close() {
  if (await canLeave()) emit('close')
}
async function save() {
  if (busy.value || !store.canEdit) return
  const lib = {
    ...draft.value,
    name: draft.value.name.trim(),
    desc: draft.value.desc.trim(),
    group: draft.value.group.trim(),
    fields: draft.value.fields.map(f => {
      const def = { ...f, label: f.label.trim() }
      if (f.kind === 'select')
        def.options = (optionText.value[f.key] || '')
          .split(/\r?\n/)
          .map(s => s.trim())
          .filter(Boolean)
      else delete def.options
      if (def.kind !== 'textarea') {
        delete def.reviewSource
        delete def.hint
        delete def.outline
      }
      return def
    })
  }
  problem.value = validateLibrary(lib, store.libraries)
  if (problem.value) return
  for (const def of lib.fields) {
    if (def.kind === 'select' && used.value.has(def.key)) {
      const removed = rows.value.find(
        r => r.fields?.[def.key] && !def.options.includes(r.fields[def.key])
      )
      if (removed) {
        problem.value =
          '「' + def.label + '」中仍有资料使用选项「' + removed.fields[def.key] + '」，请保留该选项'
        return
      }
    }
  }
  busy.value = true
  try {
    const saved = await store.saveLibrary(lib)
    initial = snapshot()
    emit('saved', saved)
  } catch (e) {
    problem.value = e.message
  } finally {
    busy.value = false
  }
}
async function erase() {
  if (busy.value || !draft.value.id || rows.value.length || !store.canDelete) return
  if (
    !(await confirm({
      title: '删除空库？',
      message: '将删除「' + props.library.name + '」及其字段设置。',
      confirmText: '确认删除',
      type: 'danger'
    }))
  )
    return
  busy.value = true
  try {
    await store.deleteLibrary(draft.value.id)
    initial = snapshot()
    emit('deleted')
  } catch (e) {
    problem.value = e.message
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
#library-settings {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 15px;
  color: var(--text-primary);
  font-size: 14px;
}
.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
label {
  display: grid;
  min-width: 0;
  gap: 6px;
  color: var(--text-secondary);
  font-size: 13px;
}
.form-input {
  width: 100%;
  min-width: 0;
}
.appearance,
.picks,
.field-actions,
.section-title,
.admin {
  display: flex;
  align-items: center;
  gap: 6px;
}
.appearance,
.section-title {
  gap: 12px;
  flex-wrap: wrap;
  justify-content: space-between;
}
.section-title {
  border-top: 1px solid var(--border);
  padding-top: 14px;
}
.section-title small {
  margin-right: auto;
  color: var(--text-secondary);
}
.picks {
  flex-wrap: wrap;
}
.picks button,
.field-actions button {
  display: grid;
  place-items: center;
  border: 1px solid transparent;
  width: 30px;
  height: 30px;
  padding: 0;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  border-radius: 8px;
  cursor: pointer;
}
.picks button[aria-pressed='true'],
.field-actions button:enabled:hover {
  background: var(--accent-light);
  color: var(--accent);
  border-color: var(--accent);
}
.colors button,
.colors button[aria-pressed='true'] {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--tone);
  color: white;
  border: 0;
}
.note {
  margin: -6px 0 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.field-list {
  display: grid;
  gap: 10px;
}
.field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 130px auto;
  gap: 10px;
  align-items: center;
}
.field-actions {
  justify-content: flex-end;
}
.writing {
  grid-column: 1 / -1;
  min-width: 0;
  font-size: 13px;
  color: var(--text-secondary);
}
.writing summary { cursor: pointer; color: var(--accent); }
.writing label { display: grid; gap: 6px; margin-top: 12px; }
.writing[open] { padding: 12px; background: var(--bg-secondary); border-radius: 10px; }
.writing small { display: block; line-height: 1.6; margin-top: 6px; }
.field-actions label {
  display: flex;
  align-items: center;
  cursor: pointer;
  margin-right: 8px;
}
.field-actions button:not(:last-child) svg {
  transform: rotate(90deg);
}
.field-actions button:disabled,
.remove:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.options,
.problem {
  grid-column: 1/-1;
  resize: vertical;
}
.admin {
  margin-right: auto;
  gap: 14px;
}
.remove,
.copy {
  cursor: pointer;
  border: none;
  font-size: 13px;
  padding: 5px 0;
  background: none;
}
.remove,
.problem {
  color: var(--danger);
}
.copy {
  color: var(--accent);
}
.problem {
  flex-basis: 100%;
  margin: 0;
  overflow-wrap: anywhere;
}
@media (max-width: 590px) {
  .pair {
    grid-template-columns: minmax(0, 1fr);
  }
  .field {
    grid-template-columns: minmax(0, 1fr) 108px;
    background: var(--bg-secondary);
    border-radius: 12px;
    padding: 10px;
  }
  .field-actions {
    grid-column: 1/-1;
    justify-content: space-between;
  }
  .admin {
    flex-basis: 100%;
    justify-content: space-between;
  }
}
</style>
