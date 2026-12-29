<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { getAuthSession } from '../utils/auth-constants.js'
import {
  sheetOptions,
  readSheet,
  handoffSheet,
  sheetWorkbook,
  sheetFilename
} from '../utils/activitySheets.js'

const props = defineProps({
  kind: { type: String, required: true },
  projectId: String,
  title: { type: String, required: true },
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  disabled: Boolean
})
const choice = ref(0)
const busy = ref('')
const notice = ref('')
const failed = ref(false)
const bridge = window.electronAPI
let alive = true
onBeforeUnmount(() => {
  alive = false
})
watch(
  () => [props.title, props.rows, choice.value],
  () => {
    notice.value = ''
  }
)
const messages = {
  busy: '批印坊资料库正在使用。退出批印坊后重试，或导出 Excel 手动导入。',
  unavailable: '未找到可用的批印坊。请点上方「批印坊」检查连接，或导出 Excel。',
  pending: '其他表格正在交接，请稍后重试。',
  invalid: '请检查列名、单元格和数据量。表格较大时可以导出 Excel。',
  conflict: '同源数据已在批印坊中更改或存在多份。请先核对，原表未覆盖。',
  partial: '表格已导入，请到批印坊核对打印列，无需再次导入。',
  failed: '无法读取批印坊资料库。请检查连接或导出 Excel。'
}
async function run(action) {
  if (props.disabled || busy.value || !props.rows.length) return
  busy.value = action
  notice.value = ''
  failed.value = false
  const session = getAuthSession()
  try {
    const data = readSheet(props, choice.value)
    if (action === 'export') {
      const { utils, writeFile } = await import('xlsx')
      if (!alive || session !== getAuthSession()) return
      writeFile(sheetWorkbook(utils, data), sheetFilename(data.title), { compression: true })
      notice.value = '已导出 ' + data.rows.length + ' 行明细。'
    } else {
      if (!bridge?.printPressHandoff)
        throw new Error('自动交接需要 Windows 桌面版。可导出 Excel 后在批印坊中导入。')
      const result = await bridge.printPressHandoff(handoffSheet(data))
      if (!alive || session !== getAuthSession() || result?.state === 'cancelled') return
      if (!['imported', 'reused'].includes(result?.state))
        throw new Error(messages[result?.state] || '交接结果未确认，请先在批印坊核对已有数据。')
      notice.value =
        (result.state === 'reused' ? '已复用' : '已移交') +
        '「' +
        (result.name || data.title) +
        '」。' +
        (result.opened ? '请在批印坊选择模板。' : '请手动打开批印坊。')
    }
  } catch (error) {
    failed.value = true
    notice.value =
      action === 'send' && !(error instanceof Error)
        ? '请先在批印坊核对导入结果。'
        : error.message || '操作未完成，请稍后重试。'
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="sheet-actions">
    <label
      >输出用途
      <select class="form-input" v-model="choice" :disabled="!!busy" aria-label="输出用途">
        <option v-for="(preset, index) in sheetOptions[kind]" :key="preset.name" :value="index">
          {{ preset.name }}
        </option>
      </select>
    </label>
    <button
      type="button"
      class="btn-secondary"
      :disabled="disabled || !rows.length || !!busy"
      @click="run('export')"
    >
      <WorkspaceIcon name="download" :size="16" />{{
        busy === 'export' ? '正在导出…' : '导出 Excel'
      }}
    </button>
    <button
      type="button"
      class="btn-primary"
      :disabled="disabled || !rows.length || !!busy"
      @click="run('send')"
    >
      <WorkspaceIcon name="print" :size="16" />{{ busy === 'send' ? '正在交接…' : '交给批印坊' }}
    </button>
    <p v-if="choice && !notice">
      仅输出{{
        [...sheetOptions[kind][choice].fields, ...(sheetOptions[kind][choice].blank || [])].join(
          '、'
        )
      }}
    </p>
    <p v-if="notice" :role="failed ? 'alert' : 'status'">{{ notice }}</p>
  </div>
</template>

<style scoped>
.sheet-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
}
.sheet-actions label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.sheet-actions select {
  width: auto;
  max-width: 100%;
  height: 38px;
}
.sheet-actions p {
  flex-basis: 100%;
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--text-secondary);
  overflow-wrap: anywhere;
  text-align: right;
}
.sheet-actions p[role='alert'] {
  color: var(--danger);
}
@media (max-width: 580px) {
  .sheet-actions {
    justify-content: flex-start;
  }
  .sheet-actions p {
    text-align: left;
  }
}
</style>
