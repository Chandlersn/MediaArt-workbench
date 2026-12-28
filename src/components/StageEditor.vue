<template>
  <section class="stage-editor" aria-label="赛事阶段">
    <div class="stage-header">
      <h3>赛事阶段</h3>
      <span class="scope">{{ project ? names?.length ? '本项目专用' : '沿用通用阶段' : '通用设置' }}</span>
      <button v-if="!readonly" type="button" class="btn-secondary btn-sm" :disabled="busy" @click="open">
        <WorkspaceIcon name="edit" :size="15" />配置阶段
      </button>
    </div>
    <ol class="sequence">
      <li v-for="(stage, i) in active" :key="stage">
        <span class="step">{{ i + 1 }}</span>{{ stage }}
      </li>
    </ol>
    <p>报名未填写阶段时，默认进入「{{ active[0] }}」。{{ project ? '可为本项目单独设置顺序。' : '项目单独配置的阶段优先。' }}</p>
    <Modal :show="visible" :title="project ? '配置项目阶段' : '配置通用阶段'" :close-on-overlay="false" @close="close">
      <div class="stage-draft">
        <p>{{ project ? '应用后请保存项目。' : '使用通用设置的项目将沿用新顺序。' }}第一项是默认报名阶段。改名或移除只更新选项，已报名选手、场次、历史资料及原名的资料要求会保留。</p>
        <div class="add-line">
          <input ref="entry" aria-label="新阶段名称" v-model="pending" class="form-input" maxlength="50"
            placeholder="例如 校内选拔、作品初审" :disabled="saving" @keydown.enter.prevent="add">
          <button type="button" class="btn-secondary" :disabled="saving || !pending.trim() || !!problem" @click="add">添加阶段</button>
        </div>
        <div v-if="draft.length" ref="list" class="draft-list">
          <div class="draft-row" v-for="(item, i) in draft" :key="item.id">
            <span class="step">{{ i + 1 }}</span>
            <input v-model="item.name" class="form-input" maxlength="50" :aria-label="'第 ' + (i + 1) + ' 阶段'" :disabled="saving">
            <button type="button" class="stage-tool" :disabled="saving || !i" title="提前" :aria-label="'上移 ' + item.name" @click="move(i, -1)">↑</button>
            <button type="button" class="stage-tool" :disabled="saving || i === draft.length - 1" title="延后" :aria-label="'下移 ' + item.name" @click="move(i, 1)">↓</button>
            <button type="button" class="stage-tool remove" :disabled="saving" title="移除" :aria-label="'移除 ' + item.name" @click="draft.splice(i, 1)">
              <WorkspaceIcon name="close" :size="15" />
            </button>
          </div>
        </div>
        <div class="draft-summary">
          <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
          <p v-else>报名起点为「{{ normalized[0] }}」，共 {{ normalized.length }} 个阶段。</p>
          <button type="button" v-if="draft.length" class="reset-stages" :disabled="saving" @click="startOver">清空草稿</button>
        </div>
      </div>
      <template #footer>
        <button type="button" class="reset-stages" :disabled="saving" @click="reset">
          {{ project ? '沿用通用阶段' : '恢复默认顺序' }}
        </button>
        <button type="button" class="btn-secondary" :disabled="saving" @click="close">取消</button>
        <button type="button" class="btn-primary" :disabled="saving || !!problem" @click="apply">
          {{ saving ? '保存中…' : project ? '应用到项目' : '保存阶段' }}
        </button>
      </template>
    </Modal>
  </section>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import { defaultStages, stagesFor, stageListError } from '../utils/stages.js'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({
  names: Array, common: Array, project: Boolean, readonly: Boolean, busy: Boolean,
  save: { type: Function, required: true }
})
const active = computed(() => stagesFor({ stageNames: props.names }, props.common))
const visible = ref(false)
const saving = ref(false)
const draft = ref([])
const entry = ref(null)
const list = ref(null)
const pending = ref('')
const inherit = ref(false)
let id = 0
const normalized = computed(() => {
  const result = draft.value.map(item => item.name.trim())
  if (pending.value.trim()) result.push(pending.value.trim())
  return result
})
const problem = computed(() => stageListError(normalized.value))
function fill(list) {
  draft.value = list.map(name => ({ name, id: ++id }))
  pending.value = ''
}
function open() {
  fill(active.value)
  inherit.value = props.project && !props.names?.length
  visible.value = true
}
function reset() {
  inherit.value = props.project
  fill(props.project ? stagesFor(null, props.common) : defaultStages)
}
function startOver() {
  inherit.value = false
  draft.value = []
  entry.value.focus()
}
function close() {
  if (!saving.value) visible.value = false
}
function add() {
  const name = pending.value.trim()
  if (!name || problem.value || saving.value) return
  draft.value.push({ name, id: ++id })
  pending.value = ''
  entry.value.focus()
  nextTick(() => { if (list.value) list.value.scrollTop = list.value.scrollHeight })
}
function move(index, delta) {
  const item = draft.value.splice(index, 1)[0]
  draft.value.splice(index + delta, 0, item)
}
async function apply() {
  if (saving.value || problem.value) return
  const useCommon = inherit.value && JSON.stringify(normalized.value) === JSON.stringify(stagesFor(null, props.common))
  saving.value = true
  try {
    if (await props.save(useCommon ? [] : normalized.value) !== false) visible.value = false
  } finally { saving.value = false }
}
</script>

<style scoped>
.stage-editor { min-width: 0; margin-bottom: 22px; }
.stage-header, .sequence, .sequence li, .draft-row, .add-line { display: flex; gap: 8px; align-items: center; }
.stage-header, .sequence { flex-wrap: wrap; }
.stage-header h3 { margin: 0; font-size: 17px; }
.scope, .stage-editor p, .stage-draft p { color: var(--text-secondary); font-size: 13px; line-height: 1.65; margin: 0; overflow-wrap: anywhere; }
.stage-header button { margin-left: auto; }
.sequence { list-style: none; margin: 14px 0 10px; padding: 0; }
.sequence li { background: var(--bg-primary); border: 1px solid var(--border); color: var(--text-primary); font-size: 13px; padding: 6px 11px 6px 6px; border-radius: 10px; max-width: 100%; overflow-wrap: anywhere; }
.sequence li:first-child { background: var(--accent-light); color: var(--accent); }
.step { display: inline-grid; place-items: center; flex-shrink: 0; width: 23px; height: 23px; border-radius: 7px; font-size: 12px; font-weight: 600; background: var(--accent-light); color: var(--accent); }
.stage-draft, .draft-list { display: grid; gap: 12px; min-width: 0; }
.draft-summary { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.draft-summary .reset-stages { margin: 0; flex-shrink: 0; }
.draft-list { gap: 6px; max-height: min(40vh, 360px); overflow-y: auto; padding: 4px 6px 4px 0; }
.draft-row, .add-line, .stage-draft .form-input { min-width: 0; }
.stage-draft .form-input { flex: 1; }
.stage-tool, .reset-stages { cursor: pointer; border: 0; color: var(--text-secondary); background: transparent; }
.stage-tool { border-radius: 8px; width: 32px; height: 32px; font-size: 18px; display: grid; place-items: center; padding: 0; }
.stage-tool:disabled { opacity: .3; cursor: default; }
.stage-tool:not(:disabled):hover { color: var(--accent); background: var(--accent-light); }
.stage-tool.remove:hover, .stage-draft .problem { color: var(--danger); }
.reset-stages { margin-right: auto; padding: 4px 0; color: var(--accent); font-size: 13px; }
@media (max-width: 480px) {
  .draft-row { gap: 3px; }
  .stage-tool { width: 28px; }
  .stage-draft .form-input { padding-inline: 6px; }
}
</style>
