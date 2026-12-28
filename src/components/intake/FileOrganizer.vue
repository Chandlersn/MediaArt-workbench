<template>
  <div>
    <h3>整理选手资料</h3>
    <p class="muted">选择文档、照片、音频或视频。按文件名匹配选手和资料类型，重名请手选。资料将复制到选手当前赛段，原文件保留。</p>
    <p v-if="!context.permissions.canUpload" class="warn">当前账号没有整理资料权限。</p>
    <p v-else-if="!context.players.length">请先导入选手名单。</p>
    <p v-else-if="!allTypes.length">请先在 <RouterLink to="/material-config">资料配置</RouterLink> 中添加选手资料类型和各赛段要求。</p>
    <template v-else>
      <FileDropArea multiple :accept="accepted" button-text="选择资料" hint="可拖入多个文件，按姓名_赛段__资料类型自动命名" :disabled="busy" @change="add" />
      <datalist id="intake-players" v-if="rows.length">
        <option v-for="entry in people" :key="entry[0]" :value="entry[0]" />
      </datalist>
      <template v-if="rows.length">
        <div class="bar">
          <strong>待整理 {{ ready.length }} 份</strong>
          <span class="warn">待确认 {{ unresolved }} 份</span>
          <span class="good">已归档 {{ saved.length }} 份</span>
          <span>跳过重复 {{ duplicates }} 份</span>
          <button v-if="busy" class="btn-secondary push" :disabled="stop" @click="stop = true">{{ stop ? '正在停止…' : '处理完当前文件后停止' }}</button>
          <template v-else>
            <button class="btn-secondary btn-sm push" @click="clear">清空列表</button>
            <button v-if="saved.length && context.permissions.canUndo" class="btn-secondary" @click="run(true)">撤销已归档</button>
            <button class="btn-primary" :disabled="!ready.length" @click="run(false)">整理所选 {{ ready.length }} 份</button>
          </template>
        </div>
        <div class="note" role="status" v-if="summary">{{ summary }}</div>
        <p class="muted">同一选手、同赛段、同类型的整理副本按内容去重。不同版本自动编号。可在离开本页前撤销本次整理。</p>
        <div class="table-box">
          <table>
            <thead><tr><th>选择</th><th>原文件</th><th>选手 / 当前赛段</th><th>资料类型</th><th>状态</th></tr></thead>
            <tbody>
              <tr v-for="r in visible" :key="r.index">
                <td><input type="checkbox" :aria-label="'选择 ' + r.file.name" v-model="r.checked" :disabled="busy || !!r.state || !valid(r)"></td>
                <td>{{ r.file.name }}<small>{{ Math.ceil(r.file.size / 1024) }} KB</small></td>
                <td>
                  <input v-if="!r.state" list="intake-players" v-model="r.label" aria-label="选择归属选手" :placeholder="r.hint"
                    :disabled="busy" @focus="selectLabel" @change="updateType(r)">
                  <span v-else>{{ displayName(r) }}</span>
                  <small v-if="people.has(r.label) && !r.state">{{ displayName(r) }}</small>
                  <small v-else-if="!r.state" class="warn">{{ r.hint }}，请搜索姓名并选择</small>
                </td>
                <td>
                  <select v-model="r.type" :disabled="busy || !!r.state" aria-label="选择资料类型">
                    <option value="">待选择</option><option v-for="name in choices(r)" :key="name">{{ name }}</option>
                  </select>
                </td>
                <td :class="r.error || (!r.state && !valid(r)) ? 'warn' : ''">
                  <span>{{ r.error || r.state || (valid(r) ? (r.checked ? '待归档' : '未选') : '待确认') }}</span>
                  <small v-if="r.receipt">{{ r.receipt.fileName }}</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PageStrip v-model:page="page" :count="rows.length" :size="size" />
      </template>
    </template>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import FileDropArea from '../FileDropArea.vue'
import PageStrip from './PageStrip.vue'
import { accepted, guessType, nameMatcher } from '../../utils/intake.js'
import { fetchWithAuth, post } from '../../services/http.js'
import { getAuthSession } from '../../utils/auth-constants.js'
import { useConfirmDialog } from '../../composables/useConfirmDialog.js'
import { usePlayerStore } from '../../stores/player.js'

const props = defineProps({ context: { type: Object, required: true } })
const emit = defineEmits(['busy'])
const { confirm } = useConfirmDialog()
const store = usePlayerStore()
const rows = ref([])
const page = ref(1)
const size = 15
const busy = ref(false)
const stop = ref(false)
const summary = ref('')
const match = computed(() => nameMatcher(props.context.players))
const description = p => [p.name, props.context.orgNames.get(p.orgId), props.context.projectNames.get(p.projectId),
  p.stage, p.category, p.phone ? '尾号 ' + String(p.phone).slice(-4) : '']
  .filter(Boolean).join(' · ')
const label = p => description(p) + ' [' + p.id + ']'
function displayName(row) {
  const p = people.value.get(row.label)
  return p ? description(p) : row.label
}
function selectLabel(event) { event.target.select() }
const people = computed(() => new Map(props.context.players.map(p => [label(p), p])))
const allTypes = computed(() => [...new Set([
  ...props.context.types.map(t => t.name), ...Object.values(props.context.stageMaterials).flat()
].filter(Boolean))])
function choices(row) {
  const p = people.value.get(row.label)
  if (!p) return allTypes.value
  const allowed = allTypes.value.filter(name => {
    const type = props.context.types.find(t => t.name === name)
    return !type?.orgId || type.orgId === p.orgId
  })
  const required = props.context.stageMaterials[p.stage]
  if (!Array.isArray(required) || !required.length) return allowed
  return allowed.sort((a, b) => Number(required.includes(b)) - Number(required.includes(a)))
}
function valid(row) { return people.value.has(row.label) && !!row.type && choices(row).includes(row.type) && row.file.size > 0 }
const ready = computed(() => rows.value.filter(r => r.checked && !r.state && valid(r)))
const saved = computed(() => rows.value.filter(r => r.state === '已归档'))
const duplicates = computed(() => rows.value.filter(r => r.state === '重复已跳过').length)
const unresolved = computed(() => rows.value.filter(r => !r.state && !valid(r)).length)
const visible = computed(() => rows.value.slice((page.value - 1) * size, page.value * size))
function updateType(r) {
  const options = choices(r)
  if (!options.includes(r.type)) r.type = guessType(r.file.name, options)
  r.error = ''
}
function add(event) {
  const files = Array.from(event.target.files)
  event.target.value = ''
  if (busy.value) return
  for (const file of files) {
    const hits = match.value(file.name)
    const conflict = hits.length === 1 && props.context.stages.some(stage =>
      file.name.includes(stage) && !String(hits[0].stage || '').includes(stage))
    const row = { index: rows.value.length, file, label: hits.length === 1 && !conflict ? label(hits[0]) : '',
      hint: conflict ? '赛段可能不符' : hits.length > 1 ? '匹配到多位选手' : '未匹配',
      checked: true, state: '', receipt: null }
    updateType(row)
    if (!file.size) row.error = '空文件'
    rows.value.push(row)
  }
}
async function clear() {
  if (saved.value.length && !await confirm({ title: '清空列表', message: '已归档文件会保留。清空后请在选手详情中管理文件。' })) return
  rows.value = []
  page.value = 1
  summary.value = ''
}
async function save(row) {
  const p = people.value.get(row.label)
  const fields = { playerId: p.id, playerName: p.name, stage: p.stage || '', orgId: p.orgId || '',
    projectId: p.projectId || '', materialType: row.type }
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  body.append('file', row.file)
  const res = await fetchWithAuth('/api/data/intake-file', { method: 'POST', body })
  const data = await res.json()
  if (!res.ok || !data.success) throw new Error(data.message || '归档失败')
  if (data.duplicate) { row.state = '重复已跳过'; return }
  row.receipt = { ...fields, fileName: data.fileName, receipt: data.receipt }
  row.state = '已归档'
}
async function run(undo) {
  if (busy.value) return
  const session = getAuthSession()
  const batch = undo ? saved.value : ready.value
  const title = undo ? '撤销整理' : '确认归档'
  const message = undo ? '将本页已整理的 ' + batch.length + ' 份副本移入回收站，已修改的文件会保留。'
    : '将复制 ' + batch.length + ' 份资料。请确认选手和赛段正确。'
  if (!batch.length || !await confirm({ title, message, confirmText: title })) return
  busy.value = true
  stop.value = false
  emit('busy', true)
  let count = 0
  let failures = 0
  try {
    for (const row of batch) {
      if (stop.value || session !== getAuthSession()) break
      summary.value = '处理进度 ' + (count + 1) + ' / ' + batch.length + ' · ' + row.file.name
      row.error = ''
      try {
        if (undo) {
          await post('/api/data/intake-undo', row.receipt)
          row.state = '已撤销'
        } else await save(row)
      } catch (e) { row.error = e.message; failures++ }
      count++
    }
    summary.value = (count < batch.length ? '已停止' : '处理完成') + ' · 共处理 ' + count + ' 份，失败 ' + failures + ' 份'
    store.invalidateMissingMaterialsCache()
  } finally {
    busy.value = false
    emit('busy', false)
  }
}
onBeforeUnmount(() => { stop.value = true })
</script>
