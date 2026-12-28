<template>
  <div>
    <div class="bar">
      <h3>合并报名表</h3>
      <button class="btn-secondary btn-sm push" @click="downloadTemplate">下载空白模板</button>
    </div>
    <p class="muted">可同时选择多份 Excel 和 CSV。模板包含常用字段，也可自行增加「自定义·字段名」列。先核对再导入。</p>
    <p v-if="!context.permissions.canImport" class="warn">当前账号没有选手导入权限。</p>
    <template v-else>
      <FileDropArea multiple accept=".xlsx,.xls,.csv" button-text="选择报名表" :disabled="locked"
        hint="也可以将多个文件拖到这里 · 每份不超过 16 MB" @change="read" />
      <p v-if="reading" role="status">正在本机读取报名表…</p>
      <div v-if="report" role="status" class="note">
        <strong>{{ report }}</strong>
        <div v-for="(e, i) in errors" :key="i" class="warn">{{ e }}</div>
      </div>
      <div v-if="importedScopes.length" class="bar">
        <select v-if="importedScopes.length > 1" v-model="scopeIndex" aria-label="选择导入项目和赛段">
          <option value="">请选择导入项目和赛段</option>
          <option v-for="(scope, i) in importedScopes" :key="i" :value="i">{{ scopeTitle(scope) }}</option>
        </select>
        <strong v-else>{{ scopeTitle(importedScopes[0]) }}</strong>
        <template v-if="selectedScope">
          <template v-if="selectedScope.stage && context.projectNames.has(selectedScope.projectId)">
            <RouterLink v-if="context.permissions.canViewEvents" class="btn-primary btn-sm"
              :to="{ path: '/events', query: { project: selectedScope.projectId, stage: selectedScope.stage, tab: 'plan' } }">去编排</RouterLink>
            <RouterLink v-if="context.permissions.canFollow" class="btn-secondary btn-sm"
              :to="{ path: '/intake', query: { project: selectedScope.projectId, stage: selectedScope.stage, tab: 'reminders' } }">核对资料</RouterLink>
          </template>
          <span v-else>请先在 <RouterLink to="/players">选手列表</RouterLink> 补全所属项目和赛段。</span>
        </template>
      </div>
      <details v-if="warnings.length" open class="note">
        <summary>请核对未识别的内容（{{ warnings.length }}）</summary>
        <div v-for="(msg, i) in warnings" :key="i">{{ msg }}</div>
      </details>
      <template v-if="rows.length || route.query.project || route.query.org || route.query.stage">
        <div class="bar">
          <label>默认项目
            <select :value="project" @change="setDefault('project', $event.target.value)" :disabled="locked" aria-label="默认项目"><option value="">不指定</option>
              <option v-for="p in context.projects" :key="p.id" :value="p.id">{{ p.name }}</option>
            </select>
          </label>
          <label>默认机构
            <select :value="org" @change="setDefault('org', $event.target.value)" :disabled="locked" aria-label="默认机构"><option value="">不指定</option>
              <option v-for="o in context.organizations" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
          </label>
          <label>默认赛段
            <select :value="stage" @change="setDefault('stage', $event.target.value)" :disabled="locked" aria-label="默认赛段">
              <option v-if="!project && (!route.query.stage || stage)" value="">按各项目的首阶段</option>
              <option v-else-if="!stage" value="" disabled>请选择赛段</option>
              <option v-for="s in stageChoices" :key="s">{{ s }}</option>
            </select>
          </label>
        </div>
        <p v-if="(route.query.project && !project) || (route.query.org && !org) || (route.query.stage && route.query.stage !== stage)" role="alert" class="warn">原项目、机构或赛段已不可用，请核对当前默认值。</p>
        <p class="muted">默认值仅补空白。机构优先按表内名称、工作表名或文件名匹配。疑似重复项需手动确认，导入仅新增选手。</p>
        <p v-if="reviewCount" class="warn">有 {{ reviewCount }} 行属于其他项目，空白赛段按对应项目的第一阶段显示，请核对后手动勾选。</p>
        <p v-if="unassignedWorks" class="warn">有 {{ unassignedWorks }} 位选手填写了作品或指导老师，但未分配项目。导入前指定项目，评奖时才能自动带入这些信息。</p>
      </template>
      <template v-if="rows.length">
        <div class="bar">
          <strong>已选 {{ selected.length }} / {{ rows.length }} 人</strong>
          <select v-model="filter" aria-label="筛选导入状态">
            <option value="">全部记录</option><option value="duplicate">疑似重复（{{ duplicates }}）</option>
            <option v-if="reviewCount" value="review">跨项目待核对（{{ reviewCount }}）</option>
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
            <thead><tr><th>选择</th><th>姓名 / 来源</th><th>机构 / 项目</th><th>类别 / 赛段</th><th v-if="hasWork">作品名称 / 指导老师</th><th v-if="hasExtra">自定义字段</th><th>联系电话</th><th>核对结果</th></tr></thead>
            <tbody>
              <tr v-for="r in visible" :key="r.index">
                <td><input type="checkbox" :aria-label="'导入 ' + r.player.name" v-model="r.checked" @change="markChoice(r)" :disabled="locked || !!r.error"></td>
                <td><b>{{ r.player.name || '缺少姓名' }}</b><small>{{ r.source }}</small></td>
                <td>{{ context.orgNames.get(r.player.org_id) || '未分配' }}<small>{{ context.projectNames.get(r.player.project_id) || '未分配' }}</small></td>
                <td>{{ [r.player.category, r.player.level].filter(Boolean).join(' · ') || '—' }}<small>{{ r.player.stage }}</small></td>
                <td v-if="hasWork">{{ r.player.customFields?.workName || '—' }}<small>{{ r.player.customFields?.instructor || '—' }}</small></td>
                <td v-if="hasExtra"><small v-for="[name, value] in r.extras" :key="name">{{ name }} · {{ value }}</small></td>
                <td>{{ r.player.phone || '—' }}</td>
                <td :class="r.error || r.duplicate || r.review ? 'warn' : 'good'">{{ r.error || (r.duplicate ? '疑似重复' : r.review ? '跨项目待核对' : '可导入') }}</td>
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
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FileDropArea from '../FileDropArea.vue'
import PageStrip from './PageStrip.vue'
import { previewRegistration, readRegistrations } from '../../utils/registration.js'
import { newImportId } from '../../utils/importCsv.js'
import { extraHeader } from '../../utils/extraFields.js'
import { stagesFor } from '../../utils/stages.js'
import { fetchWithAuth } from '../../services/http.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { useToast } from '../../composables/useToast.js'

const props = defineProps({ context: { type: Object, required: true } })
const emit = defineEmits(['busy', 'imported'])
const { confirm } = useConfirmDialog()
const toast = useToast()
const entries = shallowRef([])
const route = useRoute()
const router = useRouter()
const project = computed(() => props.context.projectNames.has(route.query.project) ? route.query.project : '')
const org = computed(() => props.context.orgNames.has(route.query.org) ? route.query.org : '')
const stageChoices = computed(() => {
  const { projects, players, commonStages } = props.context
  const choices = stagesFor(projects.find(p => p.id === project.value), commonStages)
  const requested = route.query.stage
  if (requested && !choices.includes(requested) &&
      players.some(p => (!project.value || p.projectId === project.value) && p.stage === requested)) {
    return [...choices, requested]
  }
  return choices
})
const stage = computed(() => {
  const requested = route.query.stage
  if (!requested) return project.value ? stageChoices.value[0] : ''
  return stageChoices.value.includes(requested) ? requested : ''
})
function setDefault(key, value) {
  const query = { ...route.query, [key]: value || undefined }
  if (key === 'project' && value !== route.query.project) {
    if (route.query.project) delete query.org
    delete query.stage
  }
  router.replace({ path: '/intake', query })
}
const importedScopes = shallowRef([])
const scopeIndex = ref('')
const selectedScope = computed(() => importedScopes.value[scopeIndex.value])
function scopeTitle(scope) {
  return [props.context.projectNames.get(scope.projectId) || '未分配项目', scope.stage || '未分配赛段', scope.count + ' 人'].join(' · ')
}
const rows = ref([])
const hasWork = computed(() => rows.value.some(r => r.player.customFields))
const hasExtra = computed(() => rows.value.some(r => r.extras.length))
const unassignedWorks = computed(() => rows.value.filter(r => !r.error && r.player.customFields && !r.player.project_id).length)
const skipped = new Set()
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
const reviewCount = computed(() => rows.value.filter(r => r.review && !r.error).length)
const filtered = computed(() => !filter.value ? rows.value : rows.value.filter(r =>
  r[filter.value] && (filter.value === 'error' || !r.error)))
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch(filter, () => { page.value = 1 })
watch([entries, project, org, stage, () => props.context], () => {
  if (pending.value) return
  const next = previewRegistration(entries.value, props.context, {
    project: project.value, org: org.value, stage: route.query.stage ? stage.value : undefined
  })
  for (const row of next) if (skipped.has(row.index)) row.checked = false
  rows.value = next
  filter.value = ''
  page.value = 1
})
function markChoice(row) {
  if (row.checked) skipped.delete(row.index)
  else skipped.add(row.index)
}
function choose(enabled) {
  for (const r of rows.value) {
    r.checked = enabled && !r.error && !r.duplicate && !r.review
    markChoice(r)
  }
}
async function downloadTemplate() {
  try {
    const { utils, writeFile } = await import('xlsx')
    const book = utils.book_new()
    const extras = props.context.extraDefaults.map(extraHeader)
    const columns = ['姓名', '性别', '机构', '所属项目', '赛段', '类别', '级别', '联系电话', '身份证号', '备注', '作品名称', '指导老师', ...extras]
    const sheet = utils.aoa_to_sheet([columns])
    sheet['!cols'] = [14, 9, 24, 24, 12, 12, 12, 20, 26, 30, 32, 20, ...extras.map(() => 22)].map(wch => ({ wch }))
    const textCols = ['H', 'I', ...extras.map((_, i) => utils.encode_col(i + 12))]
    for (let i = 2; i <= 501; i++) {
      for (const col of textCols) sheet[col + i] = { t: 's', v: '', z: '@' }
    }
    sheet['!ref'] = 'A1:' + utils.encode_col(columns.length - 1) + '501'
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
  importedScopes.value = []
  skipped.clear()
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
    importedScopes.value = result.importedScopes || []
    scopeIndex.value = importedScopes.value.length === 1 ? 0 : ''
    reset()
  } catch (e) { toast.error(e.message) }
  finally { saving.value = false; emit('busy', false) }
}
</script>
