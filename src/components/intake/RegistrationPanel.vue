<template>
  <div>
    <div class="bar">
      <h3>合并报名表</h3>
      <button class="btn-secondary btn-sm push" @click="downloadTemplate">下载空白模板</button>
    </div>
    <p class="muted">可同时选择多份 Excel 和 CSV。自动识别姓名、电话、机构、项目、赛段等列，先核对再导入。</p>
    <p v-if="!context.permissions.canImport" class="warn">当前账号没有选手导入权限。</p>
    <template v-else>
      <FileDropArea multiple accept=".xlsx,.xls,.csv" button-text="选择报名表" :disabled="locked"
        hint="也可以将多个文件拖到这里 · 每份不超过 16 MB" @change="read" />
      <p v-if="reading" role="status">正在本机读取报名表…</p>
      <div v-if="report" role="status" class="note">
        <strong>{{ report }}</strong>
        <div v-for="(e, i) in errors" :key="i" class="warn">{{ e }}</div>
      </div>
      <details v-if="warnings.length" open class="note">
        <summary>请核对未识别的内容（{{ warnings.length }}）</summary>
        <div v-for="(msg, i) in warnings" :key="i">{{ msg }}</div>
      </details>
      <template v-if="rows.length">
        <div class="bar">
          <label>默认项目
            <select v-model="defaults.project" :disabled="locked"><option value="">不指定</option>
              <option v-for="p in context.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </label>
          <label>默认机构
            <select v-model="defaults.org" :disabled="locked"><option value="">不指定</option>
              <option v-for="o in context.organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
          </label>
          <label>默认赛段
            <select v-model="defaults.stage" :disabled="locked">
              <option v-for="s in context.stages" :key="s">{{ s }}</option>
            </select>
          </label>
        </div>
        <p class="muted">默认值仅补空白。机构优先按表内名称、工作表名或文件名匹配。更改默认值或刷新名单会重新勾选。疑似重复项需手动确认，导入仅新增选手。</p>
        <div class="bar">
          <strong>已选 {{ selected.length }} / {{ rows.length }} 人</strong>
          <select v-model="filter" aria-label="筛选导入状态">
            <option value="">全部记录</option><option value="duplicate">疑似重复（{{ duplicates }}）</option>
            <option value="error">需修正（{{ invalid }}）</option><option value="checked">已勾选</option>
          </select>
          <button class="btn-secondary btn-sm" :disabled="locked" @click="choose(true)">仅选无冲突项</button>
          <button class="btn-secondary btn-sm" :disabled="locked" @click="choose(false)">全不选</button>
          <button class="btn-primary push" :disabled="saving || !selected.length" @click="save">
            {{ saving ? '正在导入…' : pending ? '原批次重试' : '导入所选 ' + selected.length + ' 人' }}
          </button>
        </div>
        <p class="warn" v-if="pending && !saving">提交结果未知，可原批次重试。重新读取前请先核对名单。
          <button class="btn-secondary btn-sm" @click="reset">结束本批次并刷新</button>
        </p>
        <div class="table-box">
          <table>
            <thead><tr><th>选择</th><th>姓名 / 来源</th><th>机构 / 项目</th><th>类别 / 赛段</th><th>联系电话</th><th>核对结果</th></tr></thead>
            <tbody>
              <tr v-for="r in visible" :key="r.index">
                <td><input type="checkbox" :aria-label="'导入 ' + r.player.name" v-model="r.checked" :disabled="locked || !!r.error"></td>
                <td><b>{{ r.player.name || '缺少姓名' }}</b><small>{{ r.source }}</small></td>
                <td>{{ context.orgNames.get(r.player.org_id) || '未分配' }}<small>{{ context.projectNames.get(r.player.project_id) || '未分配' }}</small></td>
                <td>{{ [r.player.category, r.player.level].filter(Boolean).join(' · ') || '—' }}<small>{{ r.player.stage }}</small></td>
                <td>{{ r.player.phone || '—' }}</td>
                <td :class="r.error || r.duplicate ? 'warn' : 'good'">{{ r.error || (r.duplicate ? '疑似重复' : '可导入') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <PageStrip v-model:page="page" :count="filtered.length" :size="size" />
      </template>
    </template>
  </div>
</template>
<script setup>
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import FileDropArea from '../FileDropArea.vue'
import PageStrip from './PageStrip.vue'
import { previewRegistration, readRegistrations } from '../../utils/registration.js'
import { newImportId } from '../../utils/importCsv.js'
import { fetchWithAuth } from '../../services/http.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'

const props = defineProps({ context: { type: Object, required: true } })
const emit = defineEmits(['busy', 'imported'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const entries = shallowRef([])
const defaults = reactive({ org: '', project: '', stage: '初赛' })
const rows = ref([])
const warnings = ref([])
const errors = ref([])
const report = ref('')
const filter = ref('')
const page = ref(1)
const size = 20
const pending = shallowRef(null)
const saving = ref(false)
const reading = ref(false)
const locked = computed(() => reading.value || saving.value || !!pending.value)
const selected = computed(() => rows.value.filter(r => r.checked && !r.error))
const invalid = computed(() => rows.value.filter(r => r.error).length)
const duplicates = computed(() => rows.value.filter(r => r.duplicate && !r.error).length)
const filtered = computed(() => !filter.value ? rows.value : rows.value.filter(r => r[filter.value] && (filter.value !== 'duplicate' || !r.error)))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch(filter, () => { page.value = 1 })
watch([entries, defaults, () => props.context], () => {
  if (pending.value) return
  if (!props.context.orgNames.has(defaults.org)) defaults.org = ''
  if (!props.context.projectNames.has(defaults.project)) defaults.project = ''
  rows.value = previewRegistration(entries.value, props.context, defaults)
  filter.value = ''
  page.value = 1
})
function choose(enabled) {
  for (const r of rows.value) r.checked = enabled && !r.error && !r.duplicate
}
async function downloadTemplate() {
  try {
    const { utils, writeFile } = await import('xlsx')
    const book = utils.book_new()
    const columns = ['姓名', '性别', '机构', '所属项目', '赛段', '类别', '级别', '联系电话', '身份证号', '备注']
    const sheet = utils.aoa_to_sheet([columns])
    sheet['!cols'] = [14, 9, 24, 24, 12, 12, 12, 20, 26, 30].map(wch => ({ wch }))
    for (let i = 2; i <= 501; i++) {
      for (const col of ['H', 'I']) sheet[col + i] = { t: 's', v: '', z: '@' }
    }
    sheet['!ref'] = 'A1:J501'
    utils.book_append_sheet(book, sheet, '报名名单')
    writeFile(book, '选手报名表模板.xlsx')
  } catch (e) { toast.error(e.message) }
}
async function read(e) {
  const files = Array.from(e.target.files)
  e.target.value = ''
  if (locked.value || !files.length) return
  reading.value = true
  emit('busy', true)
  report.value = ''
  warnings.value = []
  entries.value = []
  try {
    const data = await readRegistrations(files)
    entries.value = data.entries
    warnings.value = data.warnings
  } catch (err) { toast.error(err.message) }
  finally { reading.value = false; emit('busy', false) }
}
function reset() {
  pending.value = null
  entries.value = []
  warnings.value = []
  emit('imported')
}
async function save() {
  if (saving.value || !selected.value.length) return
  const session = getAuthSession()
  if (!pending.value) {
    const dupes = selected.value.filter(r => r.duplicate).length
    const message = '将新增 ' + selected.value.length + ' 位选手，跳过 ' + (rows.value.length - selected.value.length) +
      ' 行。' + (dupes ? '其中含 ' + dupes + ' 位疑似重复选手。' : '')
    if (!await confirm({ title: '确认合并名单', message, confirmText: '确认导入' }) || session !== getAuthSession()) return
    pending.value = {
      id: newImportId(), session,
      body: JSON.stringify({ players: selected.value.map(r => r.player), rosterRevision: props.context.revision })
    }
  }
  if (session !== pending.value.session) return
  saving.value = true
  emit('busy', true)
  try {
    const res = await fetchWithAuth('/api/import-players', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Import-Id': pending.value.id }, body: pending.value.body
    })
    const result = await res.json()
    if (session !== getAuthSession()) return
    if (!res.ok || !result.success) {
      if (res.status < 500) pending.value = null
      throw new Error(result.message || '导入失败')
    }
    report.value = '已导入 ' + result.imported + ' 人，失败 ' + result.failed + ' 人，跳过 ' + (rows.value.length - selected.value.length) + ' 行'
    errors.value = result.errors || []
    reset()
  } catch (e) { toast.error(e.message) }
  finally { saving.value = false; emit('busy', false) }
}
</script>
