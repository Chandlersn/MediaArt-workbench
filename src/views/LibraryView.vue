<template>
  <div class="desk-page library-detail">
    <PageHeader :title="lib?.name || '业务资料库'" :description="lib?.desc || lib?.group || ''">
      <template #actions>
        <router-link class="btn-secondary" to="/libraries"
          ><WorkspaceIcon name="back" :size="16" />全部资料库</router-link
        >
        <template v-if="lib">
          <router-link v-if="store.canEdit" class="btn-primary" :to="addRoute"
            ><WorkspaceIcon name="plus" :size="16" />新增资料</router-link
          >
          <AgentEntryButton v-if="store.canEdit" :library-id="lib.id" :library-name="lib.name" />
          <button v-if="store.canEdit" class="btn-secondary" @click="openSettings">
            <WorkspaceIcon name="settings" :size="16" />资料库设置
          </button>
          <button
            v-if="filtered.length"
            class="btn-secondary"
            @click="download"
            :disabled="exporting"
          >
            <WorkspaceIcon name="download" :size="16" />导出 Excel
          </button>
        </template>
      </template>
    </PageHeader>
    <div v-if="!lib" role="status" class="empty-state">
      {{ !ready ? '正在读取资料…' : store.error || '资料库不存在或当前账号没有查看权限。' }}
    </div>
    <template v-else>
      <div class="bar">
        <input
          type="search"
          v-model="query"
          class="form-input"
          placeholder="搜索标题、字段内容、标签或记录人"
          aria-label="在本库搜索"
        />
        <select v-if="tags.length" class="form-input" v-model="tag" aria-label="筛选标签">
          <option value="">全部标签</option>
          <option v-for="name in tags" :key="name">{{ name }}</option>
        </select>
        <select v-if="choices.length" class="form-input" v-model="option" aria-label="筛选字段">
          <option value="">全部选项</option>
          <optgroup v-for="f in choices" :key="f.key" :label="f.label">
            <option v-for="(v, i) in f.options" :key="v" :value="f.key + '-' + i">
              {{ f.label }} · {{ v }}
            </option>
          </optgroup>
        </select>
        <select class="form-input" aria-label="资料排序" v-model="sort">
          <option value="recent">最近更新</option>
          <option value="title">按标题</option>
          <option value="created">最近创建</option>
        </select>
        <div class="toggle">
          <button :aria-pressed="!table" @click="table = false">
            <WorkspaceIcon name="home" :size="15" />卡片
          </button>
          <button :aria-pressed="table" @click="table = true">
            <WorkspaceIcon name="layout" :size="15" />表格
          </button>
        </div>
      </div>
      <div class="info">
        <span
          >{{ lib.group || '未分组' }} ·
          {{
            filtered.length === rows.length
              ? '共 ' + rows.length + ' 条资料'
              : '匹配 ' + filtered.length + ' / ' + rows.length + ' 条资料'
          }}</span
        >
        <button v-if="query || tag || option" class="link" @click="clear">清除筛选</button>
      </div>
      <div v-if="!filtered.length" class="empty-state">
        <WorkspaceIcon :name="lib.icon" :size="30" :style="{ color: lib.color }" />
        <h3>{{ rows.length ? '没有匹配的资料' : '这里还没有资料' }}</h3>
        <p v-if="!rows.length && lib.fields.length">
          可填写{{
            lib.fields
              .slice(0, 5)
              .map(f => f.label)
              .join('、')
          }}{{ lib.fields.length > 5 ? '等内容' : '' }}。
        </p>
        <router-link v-if="!rows.length && store.canEdit" class="btn-primary" :to="addRoute"
          >新增第一条资料</router-link
        >
        <button v-if="rows.length" class="btn-secondary" @click="clear">查看全部</button>
      </div>
      <div v-else-if="table" class="table-container">
        <table>
          <thead>
            <tr>
              <th>标题</th>
              <th v-for="field in lib.fields" :key="field.key">{{ field.label }}</th>
              <th>标签</th>
              <th>记录人</th>
              <th>更新日期</th>
              <th v-if="store.canEdit">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visible" :key="row.id">
              <td>
                <router-link class="link" :to="recordLink(row)">{{ row.title }}</router-link>
              </td>
              <td v-for="field in lib.fields" :key="field.key">
                {{ row.fields?.[field.key] ?? '' }}
              </td>
              <td>{{ row.tags?.join('、') }}</td>
              <td>{{ row.author }}</td>
              <td>{{ recordDate(row) }}</td>
              <td v-if="store.canEdit">
                <router-link class="link" :to="recordLink(row) + '/edit'">编辑</router-link>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-else class="records">
        <article class="library-card" v-for="row in visible" :key="row.id">
          <router-link :to="recordLink(row)" class="body">
            <strong>{{ row.title }}</strong>
            <p v-if="row.description">{{ row.description }}</p>
            <dl v-if="lib.fields.length">
              <div v-for="field in previewFields(lib, row)" :key="field.label">
                <dt>{{ field.label }}</dt>
                <dd>{{ field.value }}</dd>
              </div>
            </dl>
            <div v-if="row.tags?.length" class="tags">
              <span v-for="t in row.tags.slice(0, 5)" :key="t">{{ t }}</span>
            </div>
          </router-link>
          <div class="byline">
            <small>{{ [row.author, recordDate(row)].filter(Boolean).join(' · ') }}</small>
            <router-link
              v-if="store.canEdit"
              class="link"
              :to="recordLink(row) + '/edit'"
              :aria-label="'编辑' + row.title"
              >编辑</router-link
            >
          </div>
        </article>
      </div>
      <div class="pages" v-if="pages > 1">
        <button class="btn-secondary btn-sm" :disabled="page <= 1" @click="page--">上一页</button>
        <span>{{ page }} / {{ pages }}</span>
        <button class="btn-secondary btn-sm" :disabled="page >= pages" @click="page++">
          下一页
        </button>
      </div>
    </template>
    <LibrarySettings
      v-if="settings"
      :library="settings"
      @close="settings = false"
      @saved="saved"
      @deleted="deleted"
    />
  </div>
</template>
<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useLibraryStore } from '../stores'
import { useToast } from '../composables/useToast.js'
import {
  recordDate,
  recordLink,
  previewFields,
  normalizeTerm,
  matchesRecord,
  exportRecords
} from '../utils/libraryRecords.js'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import LibrarySettings from '../components/LibrarySettings.vue'
import AgentEntryButton from '../components/AgentEntryButton.vue'
const route = useRoute()
const router = useRouter()
const store = useLibraryStore()
const toast = useToast()
const ready = ref(false)
const lib = computed(
  () => ready.value && store.libraries.find(item => item.id === route.params.libraryId)
)
const rows = computed(() => (lib.value ? store.itemsByCategory(lib.value.id) : []))
const addRoute = computed(() => ({ path: '/libraries/new', query: { library: lib.value.id } }))
const settings = ref(null)
function openSettings() {
  // Keep the dialog mounted until the deletion and its audit log have both completed.
  settings.value = lib.value
}
const query = ref('')
const tag = ref('')
const option = ref('')
const sort = ref('recent')
const table = ref(false)
const exporting = ref(false)
const page = ref(1)
const pageSize = 24
const tags = computed(() =>
  [...new Set(rows.value.flatMap(row => row.tags || []))].sort((a, b) =>
    a.localeCompare(b, 'zh-CN')
  )
)
const choices = computed(() => lib.value?.fields?.filter(f => f.kind === 'select') || [])
const collator = new Intl.Collator('zh-CN', { numeric: true })
const filtered = computed(() => {
  const term = normalizeTerm(query.value)
  const field = choices.value.find(f => option.value.startsWith(f.key + '-'))
  const selected = field?.options[Number(option.value.split('-')[1])]
  const list = rows.value.filter(
    row =>
      (!tag.value || row.tags?.includes(tag.value)) &&
      (!field || row.fields?.[field.key] === selected) &&
      (!term || matchesRecord(term, row, store.canLink))
  )
  if (sort.value === 'title') return list.sort((a, b) => collator.compare(a.title, b.title))
  const time = row =>
    String((sort.value === 'recent' && row.updatedAt) || row.createdAt || row.date || '')
  return list.sort((a, b) => time(b).localeCompare(time(a)))
})
const pages = computed(() => Math.ceil(filtered.value.length / pageSize))
const visible = computed(() =>
  filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize)
)
watch([query, tag, sort, option], () => {
  page.value = 1
})
function clear() {
  query.value = tag.value = option.value = ''
}
function entriesSaved(event) {
  if (
    !settings.value &&
    route.name === 'Library' &&
    lib.value &&
    event.detail?.libraryId === lib.value.id
  )
    store.loadItems()
}
onMounted(async () => {
  window.addEventListener('workbench:entries-saved', entriesSaved)
  await store.loadItems()
  ready.value = true
})
onBeforeUnmount(() => window.removeEventListener('workbench:entries-saved', entriesSaved))
async function saved(item) {
  settings.value = false
  option.value = ''
  toast.success('资料库设置已保存')
  await nextTick()
  if (item.id !== route.params.libraryId) router.push('/libraries/' + item.id)
}
async function deleted() {
  settings.value = false
  toast.success('空资料库已删除')
  await nextTick()
  router.replace('/libraries')
}
async function download() {
  if (exporting.value) return
  exporting.value = true
  try {
    await exportRecords(lib.value, filtered.value, store.canLink)
  } catch (e) {
    toast.error('导出失败，' + e.message)
  } finally {
    exporting.value = false
  }
}
</script>
<style scoped>
.bar,
.info,
.pages,
.toggle,
.toggle button,
.tags,
.byline {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.bar .form-input {
  min-width: 0;
  width: auto;
}
.bar input.form-input {
  flex: 1 1 240px;
  max-width: 460px;
}
.bar select {
  max-width: min(100%, 200px);
}
.toggle {
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: 11px;
  margin-left: auto;
}
.toggle button,
.link {
  border: 0;
  cursor: pointer;
  font-size: 13px;
  background: none;
  text-decoration: none;
}
.toggle button {
  padding: 7px 12px;
  gap: 5px;
  color: var(--text-secondary);
  border-radius: 8px;
}
.toggle button[aria-pressed='true'] {
  background: var(--accent-light);
  color: var(--accent);
}
.info {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 18px 0 12px;
  overflow-wrap: anywhere;
}
.link {
  color: var(--accent);
  padding: 0;
}
.link:hover {
  text-decoration: underline;
}
.records {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(310px, 100%), 1fr));
  gap: var(--desk-gap);
}
.library-card {
  display: flex;
  flex-direction: column;
  overflow-wrap: anywhere;
  transition:
    border-color 0.2s,
    box-shadow 0.2s;
}
.library-card:hover,
.library-card:focus-within {
  border-color: var(--accent);
  box-shadow: var(--shadow-md);
}
.body {
  padding: 18px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
  flex: 1;
  color: var(--text-primary);
  text-decoration: none;
}
.body strong {
  font-size: 16px;
}
.body p {
  margin: 0;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.body p,
dl,
.byline {
  color: var(--text-secondary);
  font-size: 13px;
}
dl {
  display: grid;
  gap: 7px;
  margin: 0;
}
dl:empty {
  display: none;
}
dl div {
  display: grid;
  grid-template-columns: 32% minmax(0, 1fr);
  gap: 10px;
}
dt,
dd {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin: 0;
}
dd {
  color: var(--text-primary);
}
.byline {
  padding: 12px 0;
  margin: 0 18px;
  border-top: 1px solid var(--border);
  justify-content: space-between;
}
.byline small {
  font-size: 12px;
}
.tags {
  gap: 6px;
  margin-top: auto;
}
.tags span {
  color: var(--accent);
  background: var(--accent-light);
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 12px;
}
.table-container {
  overflow-x: auto;
}
table {
  width: 100%;
  font-size: 13px;
  border-collapse: collapse;
}
td,
th {
  min-width: 115px;
  max-width: 310px;
  text-align: left;
  overflow-wrap: anywhere;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}
th {
  color: var(--text-secondary);
  background: var(--bg-secondary);
  font-size: 12px;
}
td:first-child {
  min-width: 170px;
  font-weight: 600;
}
.pages {
  margin-top: 18px;
  justify-content: center;
}
.empty-state h3 {
  color: var(--text-primary);
  font-size: 16px;
  margin: 10px 0;
}
.empty-state p {
  margin: 0 0 16px;
  overflow-wrap: anywhere;
}
@media (max-width: 650px) {
  .toggle {
    margin-left: 0;
  }
  .bar .form-input {
    max-width: 100%;
  }
  .bar input.form-input {
    flex-basis: 100%;
  }
  .bar select {
    flex: 1 1 110px;
  }
}
</style>
