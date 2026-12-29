<template>
  <div class="desk-page archive-page">
    <PageHeader title="归档管理" description="按业务查找本地文件，进入分类后可批量上传。">
      <template #actions>
        <button
          v-if="editable && folder && !indexed"
          class="btn-primary"
          :disabled="busy || loading || !!listError"
          @click="upload = true"
        >
          <WorkspaceIcon name="upload" :size="16" />上传文件
        </button>
        <button
          v-if="editable && !indexed"
          :class="folder ? 'btn-secondary' : 'btn-primary'"
          :disabled="busy || loading || !!listError || !taxonomy"
          @click="create"
        >
          <WorkspaceIcon name="plus" :size="16" />{{ folder ? '新建文件夹' : '新建分类' }}
        </button>
        <button class="btn-secondary" @click="openLocal(folder)">
          <WorkspaceIcon name="folder" :size="16" />打开本地目录
        </button>
        <button class="btn-secondary" :disabled="loading || busy" @click="refresh">
          <WorkspaceIcon name="refresh" :size="16" />刷新
        </button>
      </template>
    </PageHeader>
    <nav class="trail" v-if="folder" aria-label="目录层级">
      <button class="plain" @click="browse(parentPath(folder), folder)">
        <WorkspaceIcon name="back" :size="16" />上一级
      </button>
      <button class="plain" @click="browse('')">全部归档</button>
      <template v-for="part in crumbs" :key="part.path">
        <WorkspaceIcon name="next" :size="14" />
        <strong v-if="part.path === folder" aria-current="page">{{ part.name }}</strong>
        <button v-else class="plain" @click="browse(part.path)">{{ part.name }}</button>
      </template>
    </nav>
    <div class="notice" v-if="indexed">
      <span>选手附件按编号归档。同名选手分别存放，请从选手详情添加材料。</span>
      <router-link
        v-if="can('players')"
        class="plain"
        :to="summary?.playerId ? '/players/' + encodeURIComponent(summary.playerId) : '/players'"
        >{{ summary?.playerId ? '查看选手' : '选手管理' }}<WorkspaceIcon name="arrow" :size="14"
      /></router-link>
    </div>
    <div class="tools">
      <label class="archive-search">
        <WorkspaceIcon name="search" :size="17" />
        <input
          type="search"
          v-model="query"
          aria-label="搜索归档"
          :placeholder="folder ? '搜索当前目录及子目录' : '搜索全部文件和文件夹'"
          @keydown.esc="query = ''"
        />
      </label>
      <div class="totals" role="status" v-if="!listError">
        <span v-if="!folder">{{ categories.length }} 个分类</span>
        <template v-if="summary">
          <span v-if="folder">{{ summary.folderCount }} 个子目录</span>
          <span>{{ summary.fileCount }} 个文件</span>
          <strong>{{ bytes(summary.size) }}</strong>
        </template>
        <span v-else-if="!summaryError">正在统计…</span>
      </div>
    </div>
    <div v-if="summary?.partial || summaryError" class="notice" role="status">
      {{
        summaryError
          ? '统计暂不可用，仍可浏览目录。'
          : '部分目录无法读取或包含链接，统计和最近更新只包含可读取的文件。'
      }}
      <button class="plain" @click="reload">重新统计</button>
    </div>
    <div v-if="undo" class="notice" role="status">
      <span>「{{ undo.name }}」已移入回收站</span>
      <button class="plain" :disabled="busy" @click="restore">撤销删除</button>
      <button class="plain" aria-label="关闭提示" @click="undo = null">
        <WorkspaceIcon name="close" :size="16" />
      </button>
    </div>
    <div v-if="term ? searchError : listError" role="alert" class="notice">
      {{ term ? searchError : listError }}
      <button class="plain" @click="term ? find() : reload()">重试</button>
    </div>
    <div v-else-if="term ? searching : loading" role="status" class="empty-state">
      {{ term ? '正在搜索…' : '正在读取目录…' }}
    </div>
    <template v-else>
      <section v-if="home">
        <h3>归档分类</h3>
        <div class="archive-grid">
          <article
            v-for="{ item, info, link, description } in cards"
            :key="item.path"
            class="category"
            :style="{ '--tone': link?.color || 'var(--accent)' }"
          >
            <button
              class="category-body"
              :aria-label="'浏览' + label(item)"
              :data-current-entry="highlight === item.path ? '' : null"
              @click="browse(item.path)"
            >
              <span class="line"
                ><span class="glyph"
                  ><WorkspaceIcon :name="link?.icon || 'folder'" :size="21" /></span
                ><strong>{{ label(item) }}</strong
                ><WorkspaceIcon name="next" :size="16"
              /></span>
              <span class="description">{{ description }}</span>
            </button>
            <div class="card-foot">
              <span>{{ info ? info.fileCount + ' 个文件 · ' + bytes(info.size) : '—' }}</span>
              <router-link v-if="link?.to && can(link.permission)" :to="link.to" class="plain"
                >{{ link.title }}<WorkspaceIcon name="arrow" :size="13"
              /></router-link>
              <button
                v-else-if="link && !link.to && admin"
                class="plain"
                @click="showBackup = true"
              >
                {{ link.title }}<WorkspaceIcon name="arrow" :size="13" />
              </button>
              <div v-else-if="!reserved(item)" class="commands">
                <button
                  v-if="editable"
                  class="plain"
                  :disabled="busy"
                  :aria-label="'重命名' + label(item)"
                  title="重命名"
                  @click="rename(item)"
                >
                  <WorkspaceIcon name="edit" :size="15" />
                </button>
                <button
                  v-if="removable"
                  class="plain remove"
                  :disabled="busy"
                  :aria-label="'删除' + label(item)"
                  title="移入回收站"
                  @click="remove(item)"
                >
                  <WorkspaceIcon name="trash" :size="15" />
                </button>
              </div>
            </div>
          </article>
        </div>
        <p v-if="!cards.length" class="empty-state">当前目录还没有归档分类</p>
      </section>
      <section v-for="section in sections" :key="section.title">
        <div class="section-head">
          <h3>
            {{ section.title }} <span v-if="!section.recent">{{ section.total }}</span>
          </h3>
          <button v-if="term" class="plain" @click="query = ''">退出搜索</button>
          <select v-if="!section.recent && section.total > 1" aria-label="排序方式" v-model="sort">
            <option value="name">按名称</option>
            <option value="modified">最近修改</option>
            <option value="size">从大到小</option>
          </select>
        </div>
        <p v-if="term && truncated" class="note">仅显示前 300 项，请输入更具体的名称。</p>
        <div v-if="section.items.length" class="file-list">
          <article v-for="item in section.items" :key="item.path" class="entry">
            <button
              class="open-item"
              :data-current-entry="!section.recent && highlight === item.path ? '' : null"
              :aria-label="(item.type === 'folder' ? '浏览' : '预览') + label(item)"
              @click="openEntry(item)"
            >
              <WorkspaceIcon
                v-if="item.type === 'folder'"
                class="folder-icon"
                name="folder"
                :size="24"
              />
              <img v-else width="24" height="24" :src="fileIcon(item.name)" alt="" loading="lazy" />
              <span
                ><strong>{{ label(item) }}</strong
                ><small v-if="term || section.recent">{{
                  pathLabel(item.parent, item)
                }}</small></span
              >
            </button>
            <span class="metadata" v-if="item.type === 'file'"
              >{{ bytes(item.size) }} · {{ modifiedAt(item.modified) }}</span
            >
            <span class="metadata" v-else-if="children.has(item.path)"
              >{{ children.get(item.path).fileCount }} 个文件 ·
              {{ bytes(children.get(item.path).size) }}</span
            >
            <div class="commands">
              <button v-if="term || section.recent" class="plain" @click="locate(item)">
                定位
              </button>
              <button class="plain" title="用本地应用打开" @click="openLocal(item.path)">
                打开
              </button>
              <template v-if="!section.recent && !reserved(item) && !indexed">
                <button
                  v-if="editable"
                  class="plain"
                  :disabled="busy"
                  :aria-label="'重命名' + label(item)"
                  title="重命名"
                  @click="rename(item)"
                >
                  <WorkspaceIcon name="edit" :size="16" />
                </button>
                <button
                  v-if="removable"
                  class="plain remove"
                  :disabled="busy"
                  :aria-label="'删除' + label(item)"
                  title="移入回收站"
                  @click="remove(item)"
                >
                  <WorkspaceIcon name="trash" :size="16" />
                </button>
              </template>
            </div>
          </article>
        </div>
        <div v-else class="empty-state">{{ term ? '没有匹配的文件或文件夹' : '目录为空' }}</div>
        <nav class="pager" v-if="!section.recent && pages > 1" aria-label="文件分页">
          <button class="btn-secondary btn-sm" :disabled="page <= 1" @click="page--">上一页</button>
          <span>{{ page }} / {{ pages }}</span>
          <button class="btn-secondary btn-sm" :disabled="page >= pages" @click="page++">
            下一页
          </button>
        </nav>
      </section>
    </template>
    <footer v-if="!folder" class="note">
      <span>业务数据备份不含归档文件。请打开本地目录，另行复制文件。</span>
      <button v-if="admin" class="plain" @click="showExport = true">
        <WorkspaceIcon name="download" :size="15" />导出业务数据
      </button>
    </footer>
    <ArchiveUpload
      v-if="upload"
      :folder="folder"
      :destination="pathLabel(folder)"
      @uploaded="uploaded"
      @close="upload = false"
    />
    <FilePreviewPanel
      v-if="preview"
      :model-value="true"
      source="file"
      archive
      :file-name="preview.name"
      :file-path="preview.path"
      @update:model-value="preview = null"
    />
    <BackupManager v-if="showBackup" @close="showBackup = false" />
    <DataExport v-if="showExport" @close="showExport = false" />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref, shallowRef, watch } from 'vue'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { useToast } from '../composables/useToast'
import { useConfirmDialog } from '../composables/useConfirmDialog'
import { useArchiveBrowser } from '../composables/useArchiveBrowser.js'
import {
  archiveLinks,
  bytes,
  modifiedAt,
  fileIcon,
  nextCategory,
  playerIndex,
  playerFolder,
  ownerLabel,
  parentPath,
  stripNumber
} from '../utils/archives.js'
import { get, post, put, del } from '../services/http.js'

const ArchiveUpload = defineAsyncComponent(() => import('../components/ArchiveUpload.vue'))
const FilePreviewPanel = defineAsyncComponent(() => import('../components/FilePreviewPanel.vue'))
const BackupManager = defineAsyncComponent(() => import('../components/settings/BackupManager.vue'))
const DataExport = defineAsyncComponent(() => import('../components/settings/DataExport.vue'))

const { success, error } = useToast()
const { confirm, prompt } = useConfirmDialog()
const {
  folder,
  summary,
  loading,
  listError,
  summaryError,
  children,
  categories,
  query,
  term,
  searching,
  searchError,
  truncated,
  sort,
  page,
  pages,
  visible,
  rows,
  highlight,
  find,
  reload,
  browse,
  locate
} = useArchiveBrowser()
const taxonomy = shallowRef(null)
const access = shallowRef(null)
const busy = ref(false)
const undo = ref(null)
const upload = ref(false)
const preview = ref(null)
const showBackup = ref(false)
const showExport = ref(false)
const home = computed(() => !folder.value && !term.value)
const admin = computed(() => access.value?.role === 'admin')
const can = (module, action = 'view') => access.value?.permissions?.[module]?.includes(action)
const editable = computed(() => can('resources', 'edit'))
const removable = computed(() => can('resources', 'delete'))
const indexed = computed(
  () => folder.value === playerIndex || folder.value.startsWith(playerIndex + '/')
)
const reserved = item =>
  !taxonomy.value ||
  taxonomy.value.topDirs.includes(item.path) ||
  item.path === playerIndex ||
  item.path.startsWith(playerIndex + '/')
const categoryName = name => taxonomy.value?.labels?.[name] ?? stripNumber(name)
function label(item) {
  if (item.type !== 'folder') return item.name
  if (item.path === playerIndex) return '按选手编号'
  if (playerFolder(item.path)) return ownerLabel(item, item.path)
  return parentPath(item.path) ? item.name : categoryName(item.name)
}
function pathPart(name, index, parts, item) {
  if (!index) return categoryName(name)
  if (parts[0] + '/' + parts[1] === playerIndex) {
    if (index === 1) return '按选手编号'
    if (index === 2) return ownerLabel(item, parts.join('/'))
  }
  return name
}
const pathLabel = (path, item = summary.value) =>
  path
    ? path
        .split('/')
        .map((name, i, parts) => pathPart(name, i, parts, item))
        .join(' / ')
    : '全部归档'
const crumbs = computed(() =>
  folder.value
    ? folder.value.split('/').map((name, i, parts) => ({
        name: pathPart(name, i, parts, summary.value),
        path: parts.slice(0, i + 1).join('/')
      }))
    : []
)
const cards = computed(() =>
  categories.value.map(item => ({
    item,
    info: children.value.get(item.path),
    link: archiveLinks.get(item.name),
    description: taxonomy.value?.descriptions?.[item.name] || '自定义分类'
  }))
)
const sections = computed(() => {
  const lists = []
  if (!home.value || rows.value.length)
    lists.push({
      title: term.value ? '搜索结果' : folder.value ? '目录内容' : '根目录文件',
      items: visible.value,
      total: rows.value.length
    })
  if (home.value && summary.value?.recent.length)
    lists.push({ title: '最近更新', items: summary.value.recent, recent: true })
  return lists
})

function loadContext() {
  get('/api/permissions/me')
    .then(data => {
      access.value = data
    })
    .catch(() => {
      access.value = null
      error('无法读取操作权限，请刷新重试')
    })
  get('/api/archive-taxonomy')
    .then(data => {
      taxonomy.value = data
    })
    .catch(() => {
      error('分类信息加载失败，请刷新重试')
    })
}
onMounted(loadContext)
function refresh() {
  loadContext()
  reload()
}
watch(folder, () => {
  upload.value = false
  preview.value = null
})

async function openLocal(path) {
  try {
    const result = await post('/api/open-archive', { path })
    if (!result.success) error(result.message || '打开失败')
  } catch (e) {
    error(e.message)
  }
}
function openEntry(item) {
  if (item.type === 'folder') browse(item.path)
  else preview.value = item
}

async function change(request, done) {
  if (busy.value) return
  busy.value = true
  try {
    const result = await request()
    if (!result.success) throw new Error(result.message || '操作失败')
    done(result)
    await reload()
  } catch (e) {
    error(e.message)
  } finally {
    busy.value = false
  }
}

function validTitle(title, exclude) {
  if (!title) return false
  if (/[\\/:*?"<>|]|[.]$/.test(title)) {
    error('名称不能包含路径分隔符、特殊符号或以句点结尾')
    return false
  }
  if (
    !folder.value &&
    categories.value.some(
      row => row.path !== exclude && label(row).toLowerCase() === title.toLowerCase()
    )
  ) {
    error('该分类已存在')
    return false
  }
  return true
}
async function create() {
  const where = folder.value
  const title = (
    await prompt({
      title: where ? '新建文件夹' : '新建分类',
      message: where
        ? '保存到 ' + pathLabel(where)
        : '创建后会在归档首页显示，系统自动添加目录序号。',
      placeholder: where ? '文件夹名称' : '分类名称'
    })
  )?.trim()
  if (where !== folder.value || !validTitle(title)) return
  const path = where
    ? where + '/' + title
    : nextCategory([...categories.value.map(row => row.name), ...taxonomy.value.topDirs], title)
  await change(
    () => post('/api/create-folder', { path }),
    () => {
      query.value = ''
      success(where ? '已创建文件夹' : '已创建分类')
    }
  )
}
async function rename(item) {
  const directory = item.type === 'folder'
  const root = directory && !parentPath(item.path)
  const title = (
    await prompt({
      title: '重命名' + (root ? '分类' : directory ? '文件夹' : '文件'),
      message: directory ? '改名可能影响原有关联，请确认后保存。' : '请保留文件扩展名。',
      defaultValue: label(item),
      placeholder: '新名称'
    })
  )?.trim()
  if (title === label(item) || !validTitle(title, item.path)) return
  const name = root ? (item.name.match(/^\d+_/)?.[0] || '') + title : title
  await change(
    () =>
      directory
        ? put('/api/rename-folder', { oldPath: item.path, newPath: name })
        : put('/api/rename-file', { path: item.path, newName: name }),
    () => success('已重命名')
  )
}
async function remove(item) {
  if (
    !(await confirm({
      title: '移入回收站',
      message:
        '确定将「' +
        label(item) +
        '」' +
        (item.type === 'folder' ? '及其全部内容' : '') +
        '移入回收站？',
      confirmText: '移入回收站',
      type: 'danger'
    }))
  )
    return
  await change(
    () => del('/api/delete-' + item.type + '?scope=archive&path=' + encodeURIComponent(item.path)),
    result => {
      undo.value =
        result.trash_id && can('settings', 'edit')
          ? { id: result.trash_id, name: label(item) }
          : null
      if (!undo.value) success('已移入回收站')
    }
  )
}
function restore() {
  const { id } = undo.value
  change(
    () => post('/api/trash/restore', { id }),
    result => {
      undo.value = null
      success(result.message || '已恢复')
    }
  )
}
function uploaded() {
  query.value = ''
  reload()
}
</script>

<style scoped>
.archive-page {
  color: var(--text-primary);
  font-size: 14px;
  min-width: 0;
}
h3 {
  margin: 0;
  font-size: 16px;
}
section,
.note,
.notice,
.tools,
.trail {
  margin-block: var(--desk-gap);
}
section > h3,
.section-head {
  margin-bottom: 12px;
}
.tools,
.totals,
.note,
.notice,
.trail,
.line,
.commands,
.section-head,
.card-foot,
.open-item,
.archive-search,
.pager,
.plain {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tools,
.notice,
.note,
.section-head,
.trail,
.totals,
.card-foot {
  flex-wrap: wrap;
}
.totals,
.note,
.metadata,
.card-foot,
small,
.trail,
.description,
h3 span {
  font-size: 13px;
  color: var(--text-secondary);
}
.totals {
  gap: 16px;
  font-variant-numeric: tabular-nums;
}
.totals strong,
.trail strong {
  color: var(--text-primary);
}
.trail,
.note,
.notice,
.category,
.entry {
  overflow-wrap: anywhere;
}
.totals,
.section-head select,
.line > :last-child,
.commands {
  margin-left: auto;
}
.archive-search {
  flex: 1 1 280px;
  max-width: 520px;
  padding: 0 12px;
  color: var(--text-secondary);
}
.archive-search,
.category,
.file-list,
.notice {
  border: 1px solid var(--border);
  background: var(--surface);
  border-radius: var(--desk-radius);
  min-width: 0;
}
.archive-search input {
  border: 0;
  background: transparent;
  color: var(--text-primary);
  flex: 1;
  width: 0;
  min-width: 0;
  padding: 11px 0;
  outline: none;
  box-shadow: none;
}
.archive-search:focus-within {
  border-color: var(--accent);
}
.plain,
.category-body,
.open-item {
  background: none;
  border: none;
  color: inherit;
  padding: 0;
  cursor: pointer;
  text-align: left;
  font: inherit;
}
.plain {
  gap: 4px;
  min-height: 30px;
  color: var(--accent);
  font-size: 13px;
  justify-content: center;
}
.commands {
  gap: 4px;
}
.commands button {
  min-width: 32px;
}
.commands .plain {
  color: var(--text-secondary);
}
.plain:hover,
.open-item:hover,
.commands button:hover {
  color: var(--accent);
  text-decoration: underline;
}
.commands .remove:hover {
  color: var(--danger, #c24343);
}
button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.notice {
  padding: 10px 14px;
}
.archive-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 245px), 1fr));
  gap: 14px;
}
.category {
  display: flex;
  flex-direction: column;
  transition:
    border-color 0.16s,
    box-shadow 0.16s;
}
.category:hover,
.category:focus-within {
  border-color: color-mix(in srgb, var(--tone) 55%, var(--border));
  box-shadow: 0 4px 18px rgb(24 40 70 / 5%);
}
.category-body {
  border-radius: inherit;
  padding: 16px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}
.line {
  font-size: 16px;
  width: 100%;
  min-width: 0;
}
.line strong {
  min-width: 0;
}
.line > :last-child {
  color: var(--text-secondary);
}
.glyph {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: color-mix(in srgb, var(--tone) 12%, var(--surface));
  color: color-mix(in srgb, var(--tone) 86%, var(--text-primary));
}
.description {
  line-height: 1.6;
}
.card-foot {
  justify-content: space-between;
  padding: 7px 0;
  border-top: 1px solid var(--border);
  margin: 0 16px;
  gap: 4px;
  font-size: 12px;
  min-height: 45px;
}
.card-foot .plain {
  font-size: 12px;
  text-decoration: none;
}
.section-head select {
  max-width: 144px;
  width: auto;
  padding: 6px 10px;
}
.entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
}
.entry + .entry {
  border-top: 1px solid var(--border);
}
.entry .commands {
  grid-column: 3;
}
.entry:has([data-current-entry]) {
  background: var(--accent-light);
}
.open-item {
  min-width: 0;
  border-radius: 5px;
}
.open-item > span {
  min-width: 0;
}
.open-item small {
  display: block;
  margin-top: 4px;
}
.open-item strong {
  font-weight: 550;
}
.open-item img,
.folder-icon {
  flex: none;
  color: var(--accent);
}
.metadata {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.pager {
  justify-content: center;
  margin-top: 14px;
}
.note {
  justify-content: space-between;
  line-height: 1.65;
  padding-bottom: 12px;
}
@media (max-width: 950px) {
  .entry {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 6px 10px;
  }
  .entry .commands {
    grid-column: 2;
    grid-row: 1/3;
  }
  .entry .metadata {
    grid-column: 1;
  }
  .totals {
    margin-left: 0;
  }
}
@media (max-width: 620px) {
  .entry {
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }
  .entry .commands {
    margin-left: 0;
    gap: 14px;
  }
  .section-head select {
    margin-left: 0;
  }
  .totals {
    gap: 9px;
  }
}
</style>
