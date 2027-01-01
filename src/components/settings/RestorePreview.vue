<template>
  <SettingsDialog v-dialog-focus title="核对恢复范围" large :busy="saving" @close="close"
    @keydown.tab="trapDialogTab" @keydown.esc.stop="close">
    <div class="restore">
      <p class="source">{{ source.name }}</p>
      <p v-if="problem" class="warning" role="alert">{{ problem }}</p>
      <p v-else-if="!preview" role="status">正在对比备份与当前数据…</p>
      <template v-else>
        <p v-if="!changed.length">备份所含数据与本机记录未发现差异。</p>
        <template v-else>
          <p>将用备份替换下列数据。数量按记录统计，配置按设置项统计。</p>
          <table aria-label="恢复前后差异">
            <thead><tr><th>数据</th><th>新增</th><th>修改</th><th>删除</th></tr></thead>
            <tbody>
              <tr v-for="s in changed" :key="s.key">
                <th scope="row">{{ label(s.key) }}</th>
                <td>{{ s.added }}</td>
                <td>{{ s.updated }}</td>
                <td :class="{ warning: s.removed }">{{ s.removed }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="changed.some(s => s.key === 'users')" class="warning">
            账号及登录信息也将恢复，请确认能使用备份中的管理员账号登录。
          </p>
        </template>
        <details v-if="same.length || preview.preservedSections.length">
          <summary>其他数据范围</summary>
          <p v-if="same.length">备份内未发现差异的有{{ same.map(s => label(s.key)).join('、') }}。</p>
          <p v-if="preview.preservedSections.length">以下数据不在备份内，将保留本机内容。{{ preview.preservedSections.map(label).join('、') }}。</p>
        </details>
        <p class="note">确认后先保存当前业务快照。保存失败会停止恢复。附件、打印历史和提交链接保持不变。</p>
      </template>
    </div>
    <template #actions>
      <button class="btn-secondary" :disabled="saving" @click="close">取消</button>
      <button v-if="problem" class="btn-primary" @click="load">重新预览</button>
      <button v-else class="btn-primary btn-danger" :disabled="!preview || saving" @click="apply">
        {{ saving ? '正在备份并恢复…' : '确认恢复' }}
      </button>
    </template>
  </SettingsDialog>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { post } from '../../services/http.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { vDialogFocus, trapDialogTab } from '../../utils/dialogFocus.js'
import SettingsDialog from './SettingsDialog.vue'

const props = defineProps({ source: { type: Object, required: true } })
const emit = defineEmits(['close', 'restored'])
const labels = {
  projects: '项目', organizations: '机构', players: '选手', eventRuns: '场次',
  eventEntries: '出场、签到及成绩', certificates: '证书', deliveries: '交付单', finances: '收支与结算',
  costCatalog: '成本资料', users: '账号', notifications: '通知', config: '业务设置', auditLogs: '操作日志',
  workItems: '工作事项', materialTypes: '资料类型', knowledge: '资料库及记录', templates: '模板',
  checklistState: '清单进度', checklists: '清单', projectChecklists: '项目清单', certSettings: '证书设置',
  printTemplates: '历史打印模板', archiveConfig: '归档设置', archiveMappings: '归档映射',
  projectFieldDefaults: '项目常用字段', organizationFieldDefaults: '机构常用字段', playerFieldDefaults: '选手常用字段'
}
const label = key => labels[key] || key
const session = getAuthSession()
let active = true
const current = () => active && session === getAuthSession()
const preview = shallowRef(null)
const saving = ref(false)
const problem = ref('')
const changed = computed(() => preview.value.sections.filter(s => s.added || s.updated || s.removed))
const same = computed(() => preview.value.sections.filter(s => !s.added && !s.updated && !s.removed))

function close() {
  if (!saving.value) emit('close')
}

async function load() {
  if (!current()) return
  preview.value = null
  problem.value = ''
  try {
    const data = await post('/api/data/restore-preview', props.source.payload)
    if (!current()) return
    if (!data.success || !data.previewVersion || !data.sections?.length || !Array.isArray(data.preservedSections)) {
      throw new Error('无法确认备份内容，请核对工作台版本。')
    }
    preview.value = data
  } catch (e) {
    problem.value = e.message
  }
}

async function apply() {
  if (!preview.value || saving.value || !current()) return
  saving.value = true
  const payload = props.source.payload
  try {
    const result = await post(payload.backup_name ? '/api/data/restore' : '/api/data/import',
      { ...payload, previewVersion: preview.value.previewVersion })
    if (!result.success) throw new Error(result.message || '恢复失败')
    if (current()) emit('restored', result.rollbackBackup)
  } catch (e) {
    preview.value = null
    problem.value = e.message
    saving.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => { active = false })
</script>

<style scoped>
.restore { display: grid; gap: 12px; font-size: 14px; line-height: 1.6; color: var(--text-primary); }
.restore p { margin: 0; }
.source { overflow-wrap: anywhere; font-weight: 600; }
.restore table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.restore th, .restore td { padding: 6px; border-bottom: 1px solid var(--border-color); text-align: right; }
.restore th:first-child { text-align: left; }
.restore tbody th { font-weight: normal; }
.restore summary { color: var(--accent); cursor: pointer; }
.restore details p { margin-top: 6px; }
.restore details, .note { font-size: 13px; color: var(--text-secondary); }
.warning { color: var(--danger); font-weight: 600; }
</style>
