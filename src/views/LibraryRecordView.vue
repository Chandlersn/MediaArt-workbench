<template>
  <div class="desk-page record" :aria-busy="loading || removing || archiving">
    <PageHeader :title="item?.title || '资料详情'" :description="library?.name || '业务资料库'">
      <template #actions>
        <RouterLink class="btn-secondary" :to="back">
          <WorkspaceIcon name="back" :size="16" />{{ library ? '返回所属库' : '返回业务资料库' }}
        </RouterLink>
        <button
          v-if="item && allowed && !archive?.error"
          class="btn-secondary"
          :disabled="removing || archiving"
          @click="makeCopy"
        >
          <WorkspaceIcon name="archive" :size="16" />{{ archiving ? '归档中…' : '生成归档副本' }}
        </button>
        <RouterLink
          v-if="item && store.canEdit && !removing && !archiving"
          class="btn-primary"
          :to="edit"
        >
          <WorkspaceIcon name="edit" :size="16" />编辑资料
        </RouterLink>
        <button
          v-if="item && store.canDelete"
          class="btn-danger"
          :disabled="removing || archiving"
          @click="remove"
        >
          <WorkspaceIcon name="trash" :size="16" />删除资料
        </button>
      </template>
    </PageHeader>
    <LibraryArchiveNotice
      v-if="item && allowed"
      :result="archive"
      :busy="archiving || removing"
      @retry="makeCopy"
    />
    <div v-if="loading" class="empty-state" role="status">正在读取资料…</div>
    <div v-else-if="failure || !item" class="empty-state" role="alert">
      <p>{{ failure || '未找到这条资料，可能已被删除。' }}</p>
      <button v-if="failure" class="btn-secondary" @click="load">重新加载</button>
    </div>
    <div v-else class="layout">
      <article class="detail-section">
        <h3>资料内容</h3>
        <dl v-if="entries.length" class="fields">
          <div v-for="field in entries" :key="field.key">
            <dt>{{ field.label }}</dt>
            <dd>
              <a v-if="field.url" :href="field.url" rel="noopener noreferrer" target="_blank">{{
                field.value
              }}</a>
              <template v-else>{{ field.value }}</template>
            </dd>
          </div>
        </dl>
        <p v-else class="muted">暂未填写详细内容</p>
      </article>
      <aside>
        <section class="detail-section">
          <h3>收录信息</h3>
          <dl class="meta">
            <div>
              <dt>所属资料库</dt>
              <dd>
                <RouterLink :to="back">{{ library?.name || '业务资料库' }}</RouterLink>
              </dd>
            </div>
            <div>
              <dt>记录人</dt>
              <dd>{{ item.author || '未填写' }}</dd>
            </div>
            <div>
              <dt>收录时间</dt>
              <dd>{{ formatTime(item.createdAt) }}</dd>
            </div>
            <div>
              <dt>更新时间</dt>
              <dd>{{ formatTime(item.updatedAt) }}</dd>
            </div>
          </dl>
          <div v-if="item.tags?.length" class="tags" aria-label="标签">
            <span v-for="(tag, i) in item.tags" :key="i">{{ tag }}</span>
          </div>
        </section>
        <section v-if="links.length" class="detail-section">
          <h3>关联业务</h3>
          <ul>
            <li v-for="(link, i) in links" :key="i">
              <span>{{ link.label }}</span>
              <RouterLink v-if="link.to" :to="link.to">{{ link.name }}</RouterLink>
              <span v-else>{{ link.name }}</span>
            </li>
          </ul>
        </section>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import LibraryArchiveNotice, { archiveCopy } from '../components/LibraryArchiveNotice.vue'
import { canArchive } from '../services/libraryArchive.js'
import { getAuthSession } from '../utils/auth-constants.js'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'
import { useLibraryStore } from '../stores'
import { libraryLinks } from '../utils/dataHelpers.js'
import { historicalLabels } from '../utils/businessLibraries.js'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id)
const store = useLibraryStore()
const toast = useToast()
const { confirm } = useConfirmDialog()
const loading = ref(true)
const failure = ref('')
const removing = ref(false)
const archiving = ref(false)
const archive = ref(null)
const allowed = computed(() => canArchive(store))
const item = computed(() => (!loading.value && !failure.value ? store.getItemById(id) : null))
const library = computed(() => store.libraries.find(l => l.id === item.value?.type))
const back = computed(() =>
  library.value ? '/libraries/' + encodeURIComponent(library.value.id) : '/libraries'
)
const edit = { name: 'LibraryEdit', params: { id } }

const links = computed(() =>
  (Array.isArray(item.value?.links) ? item.value.links : []).filter(Boolean).map(link => {
    const info = Object.hasOwn(libraryLinks, link.type) && libraryLinks[link.type]
    const allowed = info && store.canLink(info.section)
    const linkId = String(link.id ?? '').trim()
    return {
      label: info?.label || '关联',
      name: allowed ? link.name || '查看详情' : '暂无查看权限',
      to: allowed && linkId ? { name: info.route, params: { id: linkId } } : null
    }
  })
)
function webAddress(value) {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}
const entries = computed(() => {
  const fields = item.value?.fields || {}
  const defs = new Map((library.value?.fields || []).map(field => [field.key, field]))
  const rows = []
  for (const key of new Set([...defs.keys(), ...Object.keys(fields)])) {
    if (!Object.hasOwn(fields, key) || fields[key] == null) continue
    const value =
      typeof fields[key] === 'object' ? JSON.stringify(fields[key]) : String(fields[key])
    if (!value.trim()) continue
    const def = defs.get(key)
    const url = def?.kind === 'url' || (!def && key === 'url') ? webAddress(value) : ''
    const label = def?.label || (Object.hasOwn(historicalLabels, key) ? historicalLabels[key] : key)
    rows.push({ key, label, value, url })
  }
  if (item.value?.description)
    rows.push({ key: '_notes', label: '备注', value: item.value.description })
  return rows
})
function formatTime(text) {
  const date = new Date(text)
  return text && Number.isFinite(date.getTime())
    ? date.toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
    : '—'
}
async function load() {
  loading.value = true
  failure.value = ''
  try {
    if (!(await store.loadItems())) failure.value = store.error || '读取资料失败'
  } catch (error) {
    failure.value = error.message || '读取资料失败'
  } finally {
    loading.value = false
  }
  const receipt = window.history.state?.libraryArchive
  if (
    item.value &&
    receipt?.id === id &&
    receipt.session === getAuthSession() &&
    receipt.updatedAt === item.value.updatedAt &&
    allowed.value
  ) {
    archive.value = receipt.result
    window.history.replaceState({ ...window.history.state, libraryArchive: null }, '')
  }
}
async function makeCopy() {
  if (!item.value || !allowed.value || archiving.value || removing.value) return
  archiving.value = true
  try {
    archive.value = await archiveCopy(item.value)
  } finally {
    archiving.value = false
  }
}
async function remove() {
  if (removing.value || archiving.value || !item.value || !store.canDelete) return
  const destination = back.value
  const path = route.fullPath
  removing.value = true
  try {
    const approved = await confirm({
      title: '删除资料',
      message: '删除「' + item.value.title + '」后无法撤销，关联的业务对象会保留。',
      confirmText: '确认删除',
      type: 'danger'
    })
    if (!approved || route.fullPath !== path || !store.canDelete) return
    await store.deleteItem(id)
    toast.success('资料已删除')
    if (route.fullPath === path) await router.replace(destination)
  } catch (error) {
    toast.error(error.message || '删除失败，请重试')
  } finally {
    removing.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.record {
  overflow-wrap: anywhere;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(270px, 30%);
  align-items: start;
  gap: var(--desk-gap);
}
dl,
dd,
ul {
  margin: 0;
  padding: 0;
}
dt,
li > span:first-child,
.muted {
  font-size: 13px;
  color: var(--text-secondary);
}
.fields > div {
  padding-block: 14px;
  border-top: 1px solid var(--border);
}
.fields dd {
  white-space: pre-wrap;
  line-height: 1.75;
  margin-top: 6px;
}
.meta,
ul {
  display: grid;
  gap: 12px;
}
.meta > div,
li {
  display: grid;
  gap: 10px;
  grid-template-columns: 5.5em minmax(0, 1fr);
  align-items: baseline;
}
a:not(.btn-secondary, .btn-primary) {
  color: var(--accent);
  text-underline-offset: 3px;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 16px;
}
.tags span {
  padding: 4px 9px;
  background: var(--accent-light);
  color: var(--accent);
  border-radius: var(--radius-sm);
}
@media (max-width: 760px) {
  .layout {
    display: block;
  }
}
</style>
