<template>
  <Modal
    :show="show"
    :title="'批量导入' + label"
    size="large"
    :close-on-overlay="false"
    @close="close"
  >
    <div v-if="step === 1" class="prepare-template">
      <strong>用当前{{ label }}字段生成空白表</strong>
      <p>下载时读取最新保存的常用字段。Excel 可直接选择下拉选项，CSV 只保留表头。</p>
      <div class="template-buttons">
        <button class="btn-primary" :disabled="busy" @click="download('xlsx')">
          <WorkspaceIcon name="download" :size="16" />下载 Excel 模板
        </button>
        <button class="btn-secondary" :disabled="busy" @click="download('csv')">
          {{ scope === 'players' ? '下载CSV模板' : '下载 CSV 模板' }}
        </button>
      </div>
      <div class="field-info" v-if="downloaded" role="status">
        <strong v-if="downloaded.fields.length"
          >已包含 {{ downloaded.fields.length }} 个常用字段</strong
        >
        <span v-else>目前没有常用字段，已生成基础模板。</span>
        <div v-for="field in downloaded.fields" :key="field.name">
          {{ field.name }} · {{ fieldHint(field) }}
        </div>
      </div>
      <p class="bi-hint">填写时保留第一行列名，顺序可调整。自己加列请用「自定义·字段名」。</p>
    </div>
    <div v-else-if="step === 2">
      <p class="bi-lead">选择填好的 Excel 或 CSV 文件</p>
      <FileDropArea
        accept=".xlsx,.xls,.csv"
        :disabled="busy"
        :file-name="file?.name"
        @change="onFileSelect"
      />
      <p class="bi-hint">
        支持一张可见工作表，CSV 支持 UTF-8 和 GBK。{{
          scope === 'players'
            ? '多份报名表可到「报名与资料」一起查重。'
            : '同名的' + label + '会跳过，不会重复创建。'
        }}
      </p>
    </div>
    <div v-else-if="step === 3 && batch">
      <p v-if="!batch.checks" class="bi-lead">
        预览前 {{ batch.sample.length }} 行 · 共 {{ batch.rows.length + batch.errors.length }} 条
      </p>
      <p v-for="note in batch.notes" :key="note" class="bi-hint notice">{{ note }}</p>
      <div v-if="batch.issues.length" class="bi-errors" role="alert">
        <strong
          >有 {{ batch.issueCount }} 处内容与当前设置不符{{
            batch.issueCount > 10 ? '，仅显示前 10 处' : ''
          }}。请修正文件再上传。</strong
        >
        <div v-for="(msg, i) in batch.issues" :key="i">{{ msg }}</div>
      </div>
      <div v-if="!batch.checks && batch.errors.length" class="bi-errors">
        <strong>以下 {{ batch.errors.length }} 条记录会跳过</strong>
        <div v-for="(msg, i) in batch.errors.slice(0, 10)" :key="i">{{ msg }}</div>
      </div>
      <PlayerImportReview
        v-if="batch.checks"
        :batch="batch"
        :selected="selected"
        :locked="busy || retrying"
        @choose="choose"
        @toggle="toggle"
      />
      <div v-else class="bi-table-wrap">
        <table class="bi-table preview-table">
          <thead>
            <tr>
              <th v-for="h in batch.headers" :key="h">{{ h }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, i) in batch.sample" :key="i">
              <td v-for="h in batch.headers" :key="h">{{ row[h] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <div v-else-if="result">
      <p class="bi-lead">导入结果</p>
      <p class="bi-result-ok">成功导入：{{ result.imported }} 条</p>
      <p v-if="result.skipped" class="bi-hint">未勾选 {{ result.skipped }} 条</p>
      <p v-if="result.failed > 0" class="bi-result-fail">跳过 / 失败：{{ result.failed }} 条</p>
      <div v-if="result.errors?.length" class="bi-errors">
        <p class="bi-errors-title">未导入明细：</p>
        <ul>
          <li v-for="(err, i) in result.errors.slice(0, 30)" :key="i">{{ err }}</li>
        </ul>
        <p v-if="result.errors.length > 30" class="bi-hint">
          还有 {{ result.errors.length - 30 }} 条未列出
        </p>
      </div>
    </div>
    <p v-if="problem" class="bi-errors" role="alert">{{ problem }}</p>
    <template #footer>
      <template v-if="step === 1">
        <button class="btn-secondary" :disabled="busy" @click="close">取消</button>
        <button class="btn-secondary" :disabled="busy" @click="move(2)">我已填好，去上传</button>
      </template>
      <template v-else-if="step === 2">
        <button class="btn-secondary" :disabled="busy" @click="move(1)">上一步</button>
        <button class="btn-primary" :disabled="!file || busy" @click="preview">
          {{ busy ? '正在核对…' : '预览' }}
        </button>
      </template>
      <template v-else-if="step === 3">
        <button class="btn-secondary" :disabled="busy || retrying" @click="move(2)">上一步</button>
        <button
          class="btn-primary"
          :disabled="!selectionCount || !!batch.issues.length || busy"
          @click="submit"
        >
          {{
            busy
              ? '导入中…'
              : retrying
                ? '原批次重试'
                : scope === 'players'
                  ? '确认导入'
                  : '确认导入 ' + batch.rows.length + ' 条'
          }}
        </button>
      </template>
      <button v-else class="btn-primary" @click="close">完成</button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, shallowRef, computed, watch } from 'vue'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import FileDropArea from './FileDropArea.vue'
import PlayerImportReview from './PlayerImportReview.vue'
import { importLabels } from '../utils/importTemplates.js'
import { fieldTypes } from '../utils/extraFields.js'
import { downloadImportTemplate, previewBatch, submitBatch } from '../services/importTemplates.js'

const props = defineProps({
  show: Boolean,
  scope: { type: String, required: true },
  projectId: String
})
const emit = defineEmits(['update:show', 'imported'])
const label = computed(() => importLabels[props.scope])
const step = ref(1)
const busy = ref(false)
const problem = ref('')
const file = shallowRef(null)
const downloaded = shallowRef(null)
const batch = shallowRef(null)
const result = shallowRef(null)
const selected = ref(new Set())
const retrying = ref(false)
const selectionCount = computed(() =>
  batch.value?.checks ? selected.value.size : batch.value?.rows.length
)
function choose(enabled) {
  selected.value = new Set(
    enabled ? batch.value.checks.filter(r => r.checked).map(r => r.index) : []
  )
}
function toggle(index) {
  if (busy.value || retrying.value || batch.value.checks[index].error) return
  if (selected.value.has(index)) selected.value.delete(index)
  else selected.value.add(index)
}

function fieldHint(field) {
  if (field.type === 'select') return field.options.join('、')
  if (field.type === 'boolean') return '是 / 否'
  if (field.type === 'date') return '日期，如 2028-05-01'
  return fieldTypes.find(item => item.value === field.type)?.label
}
function move(next) {
  step.value = next
  problem.value = ''
}
function close() {
  if (!busy.value) emit('update:show', false)
}
watch(
  () => props.show,
  () => {
    move(1)
    retrying.value = false
    selected.value.clear()
    file.value = batch.value = result.value = downloaded.value = null
  }
)

async function download(format) {
  if (busy.value) return
  busy.value = true
  downloaded.value = null
  problem.value = ''
  try {
    downloaded.value = await downloadImportTemplate(props.scope, format, props.projectId)
    if (props.scope === 'players' && format === 'csv') move(2)
  } catch (err) {
    problem.value = err.message
  } finally {
    busy.value = false
  }
}

function onFileSelect(event) {
  file.value = event.target.files?.[0]
  problem.value = ''
}

async function preview() {
  if (!file.value || busy.value) return
  busy.value = true
  try {
    batch.value = await previewBatch(props.scope, file.value, props.projectId)
    if (batch.value.checks) choose(true)
    move(3)
  } catch (err) {
    problem.value = err.message
  } finally {
    busy.value = false
  }
}

async function submit() {
  if (busy.value || batch.value.issues.length || !selectionCount.value) return
  busy.value = true
  problem.value = ''
  try {
    const { checks, errors } = batch.value
    const rows = checks
      ? checks.filter(r => selected.value.has(r.index) && !r.error).map(r => r.player)
      : batch.value.rows
    const data = await submitBatch({ ...batch.value, rows })
    retrying.value = false
    if (!data.success) {
      if (['field_revision_conflict', 'roster_revision_conflict'].includes(data.code)) move(2)
      problem.value = data.message || data.error || '导入失败'
      return
    }
    if (checks) data.skipped = checks.length - rows.length - errors.length
    result.value = data
    move(4)
    if (data.imported > 0) emit('imported', data)
  } catch (err) {
    retrying.value = true
    problem.value = (err.message || '提交结果未知') + '。请在此重试同一批次，避免重复导入。'
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.prepare-template {
  display: grid;
  gap: 12px;
}
.prepare-template p {
  margin: 0;
  color: var(--text-secondary);
  line-height: 1.7;
  font-size: 14px;
}
.template-buttons {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.field-info {
  display: grid;
  gap: 7px;
  max-height: 180px;
  overflow: auto;
  padding: 14px 16px;
  background: var(--accent-light);
  border-radius: 10px;
  font-size: 13px;
}
.field-info strong {
  color: var(--accent);
}
.notice {
  color: var(--warning-text);
  margin-bottom: 8px;
}
.bi-errors,
.field-info,
.notice {
  overflow-wrap: anywhere;
}

.bi-lead {
  margin-bottom: 12px;
  font-size: 14px;
  color: var(--text-primary);
}
.bi-hint {
  margin-top: 10px;
  font-size: 12px;
  color: var(--text-tertiary);
  line-height: 1.6;
}
.bi-table-wrap {
  max-height: 260px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.bi-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.bi-table th,
.bi-table td {
  padding: 7px 10px;
  text-align: left;
  border-bottom: 1px solid var(--border-light, var(--border));
  white-space: nowrap;
}
.bi-table th {
  position: sticky;
  top: 0;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  font-weight: 500;
}
.bi-result-ok {
  font-size: 14px;
  color: var(--text-primary);
}
.bi-result-fail {
  margin-top: 6px;
  font-size: 14px;
  color: var(--danger, #d9534f);
}
.bi-errors {
  color: var(--danger);
  font-size: 13px;
  line-height: 1.7;
  margin-top: 12px;
}
.bi-errors-title {
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 6px;
}
.bi-errors ul {
  margin: 0;
  padding-left: 18px;
  max-height: 200px;
  overflow: auto;
  font-size: 13px;
  color: var(--danger, #d9534f);
  line-height: 1.7;
}
</style>
