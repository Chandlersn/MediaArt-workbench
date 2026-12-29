<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import {
  saveProposal,
  checkProposal,
  proposalItem,
  archiveCopies
} from '../services/entryProposals.js'

const props = defineProps({ proposal: { type: Object, required: true } })
const emit = defineEmits(['close', 'stop'])
const { library, project, titles, canArchive, job } = props.proposal
const deadline = new Date(job.expires).toLocaleTimeString('zh-CN', { hour12: false })
const rows = ref(props.proposal.rows)
const active = ref(0)
const chosen = computed(() => rows.value[active.value])
const checks = computed(() => checkProposal(rows.value, library, titles))
const selected = computed(() => rows.value.filter(r => r.selected))
const invalid = computed(
  () => rows.value.filter((r, i) => r.selected && checks.value[i].issue).length
)
const same = computed(() => checks.value.filter(c => c.duplicate).length)
const archive = ref(job.archiveRequested)
const dialog = ref()
const saving = ref(false)
const failure = ref('')
const done = ref(false)
const failed = shallowRef([])
const empty = computed(() => !selected.value.length)
function locateIssue() {
  const index = rows.value.findIndex((row, i) => row.selected && checks.value[i].issue)
  if (index !== -1) active.value = index
}
function close() {
  if (saving.value) return
  if (job.status === 'pending') job.status = 'declined'
  emit('close')
}
async function confirm() {
  if (saving.value || done.value || empty.value || invalid.value || job.status !== 'pending') return
  saving.value = true
  try {
    failed.value = await saveProposal(
      props.proposal,
      selected.value.map(proposalItem),
      archive.value
    )
    done.value = true
  } catch {
    if (job.status !== 'expired') job.status = 'error'
    failure.value =
      job.status === 'expired'
        ? '资料库、项目或权限已变化，未收录。请重新读取字段和项目后再提交。'
        : '未能确认收录结果，请先在资料库核对，不要重复提交。'
  } finally {
    saving.value = false
  }
}
async function retry() {
  if (saving.value || !job.saved || job.status !== 'partial') return
  saving.value = true
  try {
    failed.value = await archiveCopies(props.proposal, failed.value)
  } finally {
    saving.value = false
  }
}
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" class="entry-dialog" aria-label="核对助手资料" @cancel.prevent="close">
    <header>
      <div class="mark"><WorkspaceIcon name="book" :size="22" /></div>
      <div class="title">
        <h2>{{ done ? '资料已收录' : '核对助手资料' }}</h2>
        <p>
          {{ library.group }} / {{ library.name }}<span v-if="project"> · {{ project.name }}</span>
        </p>
      </div>
      <button type="button" class="close" :disabled="saving" @click="close" aria-label="关闭核对">
        <WorkspaceIcon name="close" :size="17" />
      </button>
    </header>
    <section v-if="done" class="result" role="status">
      <strong
        >已新增 {{ job.count }} 条资料<span v-if="archive">，已归档 {{ job.archived }} 份副本</span
        >。</strong
      >
      <p v-if="archive && job.archived">
        归档管理 → 业务资料文件 →
        {{ library.id === 'lib_reviews' ? '经验总结' : '业务资料 → ' + library.name }}
      </p>
      <p v-if="failed.length" class="warn">
        {{ failed.length }} 份副本未生成。请检查目录和权限，可在这里重试，也可稍后打开资料详情归档。
      </p>
      <ul v-if="failed.length">
        <li v-for="item in failed" :key="item.id">{{ item.title }}</li>
      </ul>
    </section>
    <div v-else class="review-body">
      <aside>
        <div class="side-head">
          已选 {{ selected.length }} / {{ rows.length }} 条
          <span>请在 {{ deadline }} 前确认</span>
        </div>
        <div v-for="(row, i) in rows" :key="i" class="choice" :class="{ current: i === active }">
          <input
            type="checkbox"
            v-model="row.selected"
            :disabled="saving || !!failure"
            :aria-label="'收录第 ' + (i + 1) + ' 条'"
          />
          <button type="button" :aria-pressed="i === active" @click="active = i">
            <span>{{ i + 1 }}. {{ row.title || '缺少标题' }}</span>
            <small v-if="checks[i].issue">需要补充</small>
            <small v-else-if="checks[i].duplicate">已有同名</small>
          </button>
        </div>
      </aside>
      <section :key="active" class="entry-edit">
        <p v-if="checks[active].issue" class="warn" role="status">{{ checks[active].issue }}</p>
        <p v-if="checks[active].duplicate" class="warn">
          同一范围内已有同名资料。勾选后将新增一条，原资料保留。
        </p>
        <fieldset :disabled="saving || !!failure">
          <label
            >资料标题<input
              class="form-input"
              v-model="chosen.title"
              aria-label="资料标题"
              maxlength="160"
          /></label>
          <label v-for="f in library.fields" :key="f.key">
            <span
              >{{ f.label }} <small v-if="f.required">必填</small>
              <em v-if="chosen.added.includes(f.key)">看板带入</em>
            </span>
            <textarea
              v-if="f.kind === 'textarea'"
              class="form-input"
              rows="2"
              v-model="chosen.fields[f.key]"
              :aria-label="f.label"
            />
            <select
              class="form-input"
              v-else-if="f.kind === 'select'"
              v-model="chosen.fields[f.key]"
              :aria-label="f.label"
            >
              <option value="">请选择</option>
              <option
                v-if="chosen.fields[f.key] && !f.options.includes(chosen.fields[f.key])"
                :value="chosen.fields[f.key]"
              >
                {{ chosen.fields[f.key] }}（待核对）
              </option>
              <option v-for="option in f.options" :key="option" :value="option">
                {{ option }}
              </option>
            </select>
            <input
              v-else
              class="form-input"
              :aria-label="f.label"
              :placeholder="f.kind === 'date' ? '年-月-日' : f.kind === 'number' ? '填写数字' : ''"
              v-model="chosen.fields[f.key]"
            />
          </label>
          <label
            >标签<input
              class="form-input"
              v-model="chosen.tagText"
              placeholder="多个标签用逗号分隔"
          /></label>
          <label>备注<textarea class="form-input" v-model="chosen.description" rows="2" /></label>
        </fieldset>
      </section>
    </div>
    <footer v-if="!done">
      <div class="filing">
        <label v-if="canArchive"
          ><input type="checkbox" v-model="archive" :disabled="saving || !!failure" />
          同时生成归档副本</label
        >
        <p v-if="archive">将另存为本机文本文件。可访问归档目录的人员也能查看副本。</p>
        <p v-else>
          只新增到业务资料库。{{ same ? '同名项请逐条核对。' : '' }}助手仅收到处理状态和数量。
        </p>
        <button v-if="invalid" type="button" class="plain warn" @click="locateIssue">
          定位需要补充的 {{ invalid }} 条资料
        </button>
        <p v-if="failure" class="warn" role="alert">{{ failure }}</p>
      </div>
      <div class="buttons">
        <button class="plain" type="button" :disabled="saving" @click="emit('stop')">
          结束共享
        </button>
        <button class="btn-secondary" type="button" :disabled="saving" @click="close">
          {{ failure ? '关闭' : '拒绝收录' }}
        </button>
        <button
          class="btn-primary"
          v-if="!failure"
          type="button"
          :disabled="saving || !!invalid || empty"
          @click="confirm"
        >
          {{
            saving
              ? '处理中…'
              : (archive ? '确认收录并归档 ' : '确认收录 ') + selected.length + ' 条'
          }}
        </button>
      </div>
    </footer>
    <footer v-else class="buttons">
      <button v-if="failed.length" class="btn-secondary" :disabled="saving" @click="retry">
        重试未归档项
      </button>
      <button class="btn-primary" :disabled="saving" @click="close">完成</button>
    </footer>
  </dialog>
</template>

<style scoped>
.entry-dialog {
  padding: 0;
  margin: auto;
  width: min(930px, 95vw);
  max-height: 92vh;
  overflow: hidden;
  background: var(--surface);
  color: var(--text-primary);
  border: 1px solid var(--border);
  border-radius: 18px;
  box-shadow: var(--shadow-xl);
  overflow-wrap: anywhere;
}
.entry-dialog[open] {
  display: flex;
  flex-direction: column;
}
.entry-dialog::backdrop {
  background: var(--overlay);
  backdrop-filter: blur(3px);
}
header,
footer,
.buttons,
.choice,
.filing label {
  display: flex;
  align-items: center;
  gap: 12px;
}
header,
footer,
.result {
  padding: 18px 23px;
}
header {
  border-bottom: 1px solid var(--border);
}
.mark {
  display: grid;
  place-items: center;
  background: var(--accent-light);
  color: var(--accent);
  width: 42px;
  height: 42px;
  border-radius: 12px;
  flex-shrink: 0;
}
.title {
  flex: 1;
  min-width: 0;
}
h2 {
  margin: 0 0 4px;
  font-size: 18px;
}
p {
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.65;
}
button {
  cursor: pointer;
}
.close,
.choice button,
.plain {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  padding: 4px;
}
.review-body {
  display: grid;
  grid-template-columns: minmax(200px, 30%) minmax(0, 1fr);
  min-height: 0;
}
aside,
.entry-edit,
.result {
  overflow: auto;
  overscroll-behavior: contain;
  min-width: 0;
}
aside {
  padding: 15px;
  background: var(--bg-secondary);
}
.entry-edit {
  padding: 20px 24px;
  min-height: 220px;
  max-height: 58vh;
}
.side-head {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0 0 10px 6px;
}
.side-head span {
  display: block;
  margin-top: 4px;
  font-size: 12px;
}
.entry-edit > .warn {
  margin-bottom: 12px;
}
.choice {
  padding: 8px 11px;
  gap: 8px;
  border: 1px solid transparent;
  border-radius: 10px;
}
.choice.current {
  background: var(--accent-light);
  color: var(--accent);
  border-color: var(--accent);
}
.choice button {
  flex: 1;
  text-align: left;
  font-size: 14px;
  min-width: 0;
  overflow-wrap: anywhere;
}
small,
.warn {
  color: var(--danger);
  font-size: 13px;
}
.choice small {
  display: block;
  margin-top: 5px;
}
fieldset {
  min-width: 0;
  padding: 0;
  border: 0;
  margin: 0;
  display: grid;
  gap: 14px;
}
label {
  display: grid;
  gap: 6px;
  font-size: 13px;
  min-width: 0;
}
textarea.form-input {
  resize: vertical;
  height: auto;
  field-sizing: content;
  min-height: 58px;
  max-height: 26vh;
  line-height: 1.75;
}
.form-input {
  min-width: 0;
}
label em {
  font-style: normal;
  background: var(--accent-light);
  color: var(--accent);
  border-radius: 6px;
  padding: 3px 7px;
  margin-left: 4px;
  font-size: 12px;
}
footer {
  border-top: 1px solid var(--border);
  flex-wrap: wrap;
  justify-content: space-between;
  overflow: auto;
}
.filing {
  flex: 1;
  min-width: min(100%, 260px);
}
.filing label {
  gap: 6px;
  margin-bottom: 4px;
}
.buttons {
  justify-content: flex-end;
  flex-wrap: wrap;
  margin-left: auto;
}
.plain {
  color: var(--text-secondary);
  font-size: 13px;
}
.plain.warn {
  color: var(--danger);
  text-decoration: underline;
}
input[type='checkbox'] {
  accent-color: var(--accent);
  width: 16px;
  height: 16px;
  cursor: pointer;
}
@media (max-width: 680px) {
  .review-body {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
  }
  aside {
    max-height: 17vh;
    padding: 8px;
  }
  .entry-edit,
  header,
  footer {
    padding: 12px;
  }
  .entry-edit {
    min-height: 0;
  }
  .buttons {
    gap: 6px;
  }
  .choice {
    padding: 2px 6px;
  }
  .side-head {
    margin-bottom: 3px;
  }
  .side-head span {
    display: inline;
    margin-left: 8px;
  }
  footer {
    max-height: 32vh;
  }
}
</style>
