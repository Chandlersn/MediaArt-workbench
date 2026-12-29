<template>
  <div class="desk-page library-form" :aria-busy="loading || saving">
    <PageHeader :title="id ? '编辑资料' : '新增资料'" description="业务资料库">
      <template #actions>
        <RouterLink class="btn-secondary" :to="back">
          <WorkspaceIcon name="back" :size="16" />{{ id ? '返回详情' : '返回资料库' }}
        </RouterLink>
        <button
          v-if="ready && !pendingDraft"
          type="button"
          class="btn-secondary"
          :disabled="saving || linking || !draftReady"
          @click="pause"
        >
          暂存返回
        </button>
        <label v-if="ready && canArchive(store)" class="archive-choice">
          <input type="checkbox" v-model="includeArchive" :disabled="blocked" />
          保存时生成归档副本
        </label>
        <button
          v-if="ready && !id"
          type="button"
          class="btn-secondary"
          :disabled="blocked"
          title="保存后录入同类资料，只沿用关联项目"
          @click="save(true)"
        >
          保存并继续
        </button>
        <button
          v-if="ready"
          class="btn-primary"
          type="submit"
          form="library-entry"
          :disabled="blocked"
        >
          <WorkspaceIcon name="done" :size="16" />{{
            archiving ? '归档中…' : saving ? '保存中…' : '保存资料'
          }}
        </button>
      </template>
    </PageHeader>
    <div v-if="loading" class="empty-state" role="status">正在读取资料库…</div>
    <div v-else-if="failure" class="empty-state" role="alert">
      <p>{{ failure }}</p>
      <button class="btn-secondary" @click="initialize">重新加载</button>
    </div>
    <p v-else-if="!store.libraries.length" class="empty-state">请先到业务资料库创建一个资料库。</p>
    <form v-else-if="ready" id="library-entry" novalidate @submit.prevent="save()">
      <LibraryArchiveNotice
        v-if="previousArchive && canArchive(store)"
        :result="previousArchive"
        previous
      />
      <div class="rescue" v-if="pendingDraft" role="status">
        <div>
          <strong>{{
            pendingDraft.changed ? '原资料已变更，请先核对旧草稿' : '发现未完成的草稿'
          }}</strong>
          <p>
            {{ pendingDraft.data.form.title || '未命名资料' }} ·
            {{ new Date(pendingDraft.time).toLocaleString() }}
          </p>
        </div>
        <button type="button" class="btn-secondary" @click="dropDraft">丢弃草稿</button>
        <button
          v-if="!pendingDraft.changed"
          type="button"
          class="btn-primary"
          @click="restoreDraft"
        >
          恢复草稿
        </button>
        <details>
          <summary>查看或复制草稿文字</summary>
          <textarea class="form-input" rows="7" readonly aria-label="草稿文字" :value="draftText" />
        </details>
      </div>
      <p v-if="warning" class="error" role="alert">{{ warning }}</p>
      <fieldset :disabled="saving || !!pendingDraft">
        <div class="form-page-content">
          <div class="head-row">
            <label
              >所属资料库
              <select
                aria-label="所属资料库"
                class="form-input"
                required
                :disabled="!!id"
                :value="libraryId"
                @change="selectLibrary($event.target.value)"
              >
                <option disabled value="">请选择资料库</option>
                <option v-for="lib in store.libraries" :key="lib.id" :value="lib.id">
                  {{ [lib.group, lib.name].filter(Boolean).join(' / ') }}
                </option>
              </select>
            </label>
            <label
              >资料标题
              <input
                ref="titleInput"
                v-model="form.title"
                class="form-input title"
                aria-label="资料标题"
                placeholder="标题（必填）"
                required
              />
            </label>
          </div>
          <p v-if="!library" role="status">原资料库已不可用，请选择其他资料库。</p>
          <p v-else-if="library.desc && !sourceFields.length">{{ library.desc }}</p>
          <LibraryReview
            ref="review"
            v-if="sourceFields.length && draftReady && !pendingDraft"
            :key="libraryId"
            :library="library"
            :links="form.links"
            :values="fields"
            :can-link="store.canLink('projects')"
            :auto="!id && !continuation && !restored && !assisted[libraryId]"
            :count="assistedCount"
            @select="chooseProject"
            @fill="applyFacts"
            @inspect="inspectFacts"
            @undo="removeFacts(libraryId)"
          />
          <details
            v-if="sourceFields.length"
            class="fact-fields"
            ref="sourcePanel"
            :key="'facts-' + libraryId"
            :open="!!id || !hasProject || !store.canLink('projects')"
          >
            <summary>项目记录 · {{ sourceFields.map(f => f.label).join('、') }}</summary>
            <LibraryWriter
              v-for="field in sourceFields"
              :key="field.key"
              :field="field"
              :library-id="libraryId"
              v-model="fields[field.key]"
              :disabled="saving"
            />
          </details>
          <p v-if="pending.length" role="status">
            另有 {{ pending.length }} 个库的内容尚未保存，切回后可继续填写。
          </p>
          <div v-if="manualFields.length" :key="libraryId" class="fields">
            <template v-for="field in manualFields" :key="field.key">
              <LibraryWriter
                v-if="field.kind === 'textarea'"
                :field="field"
                :library-id="libraryId"
                v-model="fields[field.key]"
                :disabled="saving"
              />
              <label v-else>
                <span>{{ field.label }} <small v-if="field.required">必填</small></span>
                <select
                  v-if="field.kind === 'select'"
                  v-model="fields[field.key]"
                  class="form-input"
                  :aria-label="field.label"
                  :required="field.required"
                >
                  <option value="">请选择</option>
                  <option
                    v-if="fields[field.key] && !field.options.includes(fields[field.key])"
                    :value="fields[field.key]"
                  >
                    {{ fields[field.key] }}（历史选项）
                  </option>
                  <option v-for="option in field.options" :key="option" :value="option">
                    {{ option }}
                  </option>
                </select>
                <input
                  v-else
                  class="form-input"
                  :aria-label="field.label"
                  :required="field.required"
                  :type="inputType(field)"
                  :step="field.kind === 'number' ? 'any' : undefined"
                  :placeholder="field.kind === 'url' ? 'https://' : undefined"
                  :value="fields[field.key]"
                  @input="fields[field.key] = $event.target.value"
                />
              </label>
            </template>
          </div>
          <details class="notes" :open="!!original?.description || !library?.fields.length">
            <summary>补充备注{{ form.description ? ' · 已填写' : '（选填）' }}</summary>
            <LibraryWriter
              :field="{ label: '备注', key: 'note' }"
              :library-id="libraryId"
              v-model="form.description"
              :disabled="saving"
            />
          </details>
        </div>
        <aside class="form-page-content">
          <div class="draft-state" v-if="!pendingDraft">
            <strong>{{
              warning
                ? '本次修改未暂存'
                : savedAt
                  ? '草稿已暂存 · ' +
                    new Date(savedAt).toLocaleTimeString('zh-CN', { hour12: false })
                  : '自动暂存草稿'
            }}</strong>
            <p>同一标签页可刷新续写，退出登录后清除。保存资料后才会收录。</p>
          </div>
          <h3>收录信息</h3>
          <label>记录人<input v-model="form.author" class="form-input" /></label>
          <label
            >标签<input v-model="form.tags" class="form-input" placeholder="多个标签用逗号分隔"
          /></label>
          <h3>关联业务</h3>
          <div class="link-chip" v-for="(link, i) in form.links" :key="i">
            <span>{{ linkText(link) }}</span>
            <button type="button" :aria-label="'移除关联 ' + linkText(link)" @click="removeLink(i)">
              移除
            </button>
          </div>
          <p v-if="linking" role="status">正在读取关联对象…</p>
          <p v-if="linkProblem" role="status">{{ linkProblem }}</p>
          <details v-if="linkTypes.length" class="link-block" @toggle="openLinks">
            <summary>添加业务关联</summary>
            <select
              class="form-input"
              aria-label="关联类型"
              v-model="linkType"
              :disabled="linking"
              @change="loadLinks"
            >
              <option v-for="type in linkTypes" :key="type" :value="type">
                {{ libraryLinks[type].label }}
              </option>
            </select>
            <input
              type="search"
              class="form-input"
              v-model.trim="search"
              aria-label="查找关联对象"
              placeholder="按名称或编号查找"
              @keydown.enter.prevent
            />
            <select
              class="form-input"
              aria-label="关联对象"
              :disabled="linking"
              :value="''"
              @change="chooseLink"
            >
              <option value="" disabled>
                {{ candidates.length ? '选择后自动关联' : '暂无可选对象' }}
              </option>
              <option v-for="option in candidates" :key="option.id" :value="option.id">
                {{ option.name }} · {{ option.id }}
              </option>
            </select>
            <p v-if="candidates.length === 100">仅展示前 100 项，可输入关键词缩小范围。</p>
            <button
              v-if="linkProblem && !linking"
              class="btn-secondary"
              type="button"
              @click="loadLinks"
            >
              重新读取
            </button>
          </details>
          <p v-else>暂无可关联的业务，可直接保存资料。</p>
          <p v-if="problem" ref="alert" class="error" role="alert" tabindex="-1">{{ problem }}</p>
        </aside>
      </fieldset>
    </form>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { useLibraryStore } from '../stores'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'
import * as dataService from '../services/dataService.js'
import { validateRecord } from '../utils/businessLibraries.js'
import { libraryLinks } from '../utils/dataHelpers.js'
import LibraryWriter from '../components/LibraryWriter.vue'
import LibraryReview from '../components/LibraryReview.vue'
import { reviewSource } from '../utils/libraryWriting.js'
import { useLibraryDraft } from '../composables/useLibraryDraft.js'
import { getUserInfo, getAuthSession } from '../utils/auth-constants.js'
import { canArchive } from '../services/libraryArchive.js'
import LibraryArchiveNotice, { archiveCopy } from '../components/LibraryArchiveNotice.vue'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id || '')
const query = route.query
const prior = window.history.state?.libraryContinuation
const continuation =
  !id && prior?.session === getAuthSession() && prior.libraryId === query.library ? prior : null
const previousArchive = continuation?.result
const titleInput = ref(null)
const includeArchive = ref(false)
const archiving = ref(false)
const store = useLibraryStore()
const toast = useToast()
const { confirm } = useConfirmDialog()
const loading = ref(true)
const failure = ref('')
const saving = ref(false)
const problem = ref('')
const alert = ref(null)
const ready = computed(
  () => !loading.value && !failure.value && store.libraries.length && store.canEdit
)
const form = ref({ title: '', author: '', description: '', tags: '', links: [] })
const original = shallowRef(null)
const libraryId = ref('')
const library = computed(() => store.libraries.find(lib => lib.id === libraryId.value))
const back = computed(() =>
  id
    ? { name: 'LibraryRecord', params: { id } }
    : library.value
      ? { name: 'Library', params: { libraryId: libraryId.value } }
      : '/libraries'
)

// Each library owns its own draft. Keys such as "status" may mean different things across libraries.
const drafts = ref(new Map())
const fields = computed(() => drafts.value.get(libraryId.value))
// Selecting an empty library is harmless. Preserve edits in every visited library.
const snapshot = () =>
  JSON.stringify([
    form.value,
    [...drafts.value].filter(([, values]) =>
      Object.values(values).some(value => String(value ?? '').trim())
    )
  ])
let initial
let committed = false
let paused = false
async function leave() {
  if (committed || paused) return true
  if (saving.value) return false
  if (initial === undefined || initial === snapshot()) return true
  const drop = await confirm({
    title: '放弃未保存的资料？',
    message: '放弃编辑将删除本次草稿。要稍后续写，请继续填写并点「暂存返回」。',
    confirmText: '放弃编辑',
    cancelText: '继续填写'
  })
  if (drop) finishDraft()
  return drop
}
onBeforeRouteLeave(leave)
onBeforeRouteUpdate(leave)
const pending = computed(() =>
  store.libraries.filter(
    lib =>
      lib.id !== libraryId.value &&
      Object.values(drafts.value.get(lib.id) || {}).some(v => String(v).trim())
  )
)
function selectLibrary(target) {
  const next = store.libraries.find(lib => lib.id === target)
  if (!next || (id && target !== original.value?.type)) return
  if (!drafts.value.has(target)) {
    const values = Object.assign(Object.create(null), original.value?.fields)
    for (const def of next.fields) values[def.key] = String(values[def.key] ?? '')
    drafts.value.set(target, values)
  }
  libraryId.value = target
  problem.value = ''
}
const sourcePanel = ref(null)
const review = ref(null)
const blocked = computed(
  () =>
    saving.value ||
    linking.value ||
    !!pendingDraft.value ||
    review.value?.busy ||
    !draftReady.value ||
    committed
)
const sourceFields = computed(() =>
  (library.value?.fields || []).filter(f => reviewSource(libraryId.value, f) !== 'manual')
)
const manualFields = computed(() =>
  (library.value?.fields || []).filter(f => reviewSource(libraryId.value, f) === 'manual')
)
const assisted = ref({})
const hasProject = computed(() => form.value.links.some(l => l?.type === 'project'))
const assistedCount = computed(
  () =>
    Object.entries(assisted.value[libraryId.value]?.changes || {}).filter(
      ([key, value]) => fields.value[key] === value
    ).length
)
function chooseProject(p) {
  if (saving.value || hasProject.value) return
  form.value.links.push({ type: 'project', id: p.id, name: p.name })
  if (!form.value.title.trim()) form.value.title = p.name + ' - ' + library.value.name
}
function applyFacts({ id: projectId, changes }) {
  if (saving.value || !form.value.links.some(l => l?.type === 'project' && l.id === projectId))
    return
  const old = assisted.value[libraryId.value]?.changes || {}
  Object.assign(fields.value, changes)
  assisted.value[libraryId.value] = { id: projectId, changes: { ...old, ...changes } }
}
function removeFacts(libId) {
  const values = drafts.value.get(libId)
  const added = assisted.value[libId]
  if (!values || !added) return
  for (const [key, text] of Object.entries(added.changes)) {
    if (values[key] === text) values[key] = ''
  }
  // Remember an explicit undo even when changing libraries or resuming the draft.
  added.changes = {}
}
function removeLink(index) {
  const [link] = form.value.links.splice(index, 1)
  if (link?.type !== 'project') return
  for (const [libId, source] of Object.entries(assisted.value)) {
    if (source.id !== link.id) continue
    removeFacts(libId)
    delete assisted.value[libId]
  }
  if (!id && store.libraries.some(lib => form.value.title === link.name + ' - ' + lib.name))
    form.value.title = ''
}
async function inspectFacts() {
  if (!sourcePanel.value) return
  sourcePanel.value.open = true
  await nextTick()
  sourcePanel.value.scrollIntoView({ block: 'nearest' })
}

const draftReady = ref(false)
const restored = ref(false)
const capture = () => ({
  form: form.value,
  libraryId: libraryId.value,
  drafts: [...drafts.value],
  assisted: assisted.value,
  definitions: [...drafts.value.keys()].map(key => [
    key,
    store.libraries.find(l => l.id === key)?.fields.map(f => [f.key, f.kind])
  ])
})
function resume(data) {
  if (id && data.libraryId !== original.value.type) return false
  if (
    !data.definitions.every(([key, defs]) => {
      const lib = store.libraries.find(l => l.id === key)
      return lib && defs.every(([k, kind]) => lib.fields.some(f => f.key === k && f.kind === kind))
    })
  )
    return false
  if (
    data.form.links.some(
      l => l?.type && libraryLinks[l.type] && !store.canLink(libraryLinks[l.type].section)
    )
  )
    return false
  const recovered = new Map(data.drafts)
  if (!recovered.has(data.libraryId)) return false
  for (const [key, values] of recovered) {
    const lib = store.libraries.find(l => l.id === key)
    if (!lib || !values || typeof values !== 'object') return false
    for (const def of lib.fields) if (!Object.hasOwn(values, def.key)) values[def.key] = ''
  }
  restored.value = true
  form.value = data.form
  drafts.value = recovered
  assisted.value = data.assisted || {}
  selectLibrary(data.libraryId)
  return true
}
const {
  savedAt,
  warning,
  pendingDraft,
  restoreDraft,
  discardDraft,
  finishDraft,
  flushDraft,
  startDraft
} = useLibraryDraft({
  capture,
  apply: resume,
  context: [id, query.library || '', query.linkType || '', query.linkId || '']
})
const draftText = computed(() => {
  const data = pendingDraft.value?.data
  if (!data) return ''
  return [
    data.form.title,
    ...data.drafts.flatMap(([key, values]) => {
      const lib = store.libraries.find(l => l.id === key)
      return Object.entries(values)
        .filter(([, v]) => v)
        .map(([k, v]) => (lib?.fields.find(f => f.key === k)?.label || k) + '\n' + v)
    }),
    data.form.description,
    data.form.author,
    data.form.tags
  ]
    .filter(Boolean)
    .join('\n\n')
})
async function dropDraft() {
  if (
    await confirm({
      title: '删除这份暂存草稿？',
      message: '已收录的资料不会改变，未保存的文字将被清除。',
      confirmText: '确认丢弃'
    })
  )
    discardDraft()
}
async function pause() {
  if (saving.value || !flushDraft()) return
  paused = true
  try {
    toast.success(savedAt.value ? '草稿已暂存，从同一入口可继续填写' : '没有待暂存的修改')
    await router.push(
      !id && query.linkType === 'project'
        ? { path: '/reports', query: { project: query.linkId } }
        : back.value
    )
  } finally {
    paused = false
  }
}

function inputType(field) {
  // Browsers silently hide an invalid date or number after a field type changes.
  const old = original.value?.fields?.[field.key]
  if (
    old != null &&
    validateRecord(
      { title: '历史值', fields: { [field.key]: String(old) } },
      { fields: [{ ...field, required: false }] }
    )
  )
    return 'text'
  return field.kind
}

const linkTypes = computed(() =>
  Object.keys(libraryLinks).filter(t => store.canLink(libraryLinks[t].section))
)
const linkType = ref('')
const linking = ref(false)
const linkProblem = ref('')
const search = ref('')
const options = shallowRef([])
const candidates = computed(() => {
  const term = search.value.toLowerCase()
  const linked = new Set(
    form.value.links.filter(l => l?.type === linkType.value).map(l => String(l.id))
  )
  const list = []
  for (const option of options.value) {
    if (linked.has(option.id) || !option.keyword.includes(term)) continue
    list.push(option)
    if (list.length === 100) break
  }
  return list
})
function linkText(link) {
  if (!linkTypes.value.includes(link?.type)) return '已关联业务（暂无查看权限）'
  return libraryLinks[link.type].label + ' · ' + (link.name || link.id)
}
function addLink(option) {
  if (!option || !linkTypes.value.includes(linkType.value)) return
  if (form.value.links.some(l => l?.type === linkType.value && String(l.id) === option.id)) return
  form.value.links.push({ type: linkType.value, id: option.id, name: option.name })
  search.value = ''
}
function chooseLink(event) {
  addLink(candidates.value.find(o => o.id === event.target.value))
  event.target.value = ''
}
function openLinks(event) {
  if (event.target.open && !options.value.length) loadLinks()
}
async function loadLinks() {
  if (linking.value || !linkTypes.value.includes(linkType.value)) return
  linking.value = true
  linkProblem.value = search.value = ''
  options.value = []
  const section = libraryLinks[linkType.value].section
  try {
    await dataService.load([section])
    if (!store.canLink(section)) throw new Error()
    options.value = dataService.getData(section).map(row => ({
      id: String(row.id),
      name: row.name,
      keyword: (row.name + ' ' + row.id).toLowerCase()
    }))
  } catch {
    linkProblem.value = '关联对象读取失败，可稍后补充关联。'
  } finally {
    linking.value = false
  }
}
async function load() {
  loading.value = true
  failure.value = ''
  try {
    if (!(await store.loadItems())) throw new Error(store.error || '资料库读取失败')
    if (!store.canEdit) throw new Error('当前账号没有业务资料库编辑权限。')
    const item = id ? store.getItemById(id) : null
    if (id && !item) throw new Error('未找到这条资料，可能已被删除。')
    original.value = item
    const user = getUserInfo()
    form.value = {
      title: item ? item.title : typeof query.title === 'string' ? query.title : '',
      author: item ? item.author || '' : user?.realName || user?.real_name || user?.username || '',
      description: item?.description || '',
      tags: Array.isArray(item?.tags) ? item.tags.join('，') : String(item?.tags || ''),
      links: Array.isArray(item?.links) ? [...item.links] : []
    }
    selectLibrary(item?.type || query.library || store.libraries[0]?.id)
    if (id && !library.value) throw new Error('所属资料库不可用，请返回列表。')
    linkType.value = linkTypes.value[0] || ''
    initial = snapshot()
  } catch (error) {
    failure.value = error.message || '读取资料失败'
    return
  } finally {
    loading.value = false
  }
  // A failed optional lookup must never block a draft or overwrite an edited record.
  if (continuation) {
    // Recheck project visibility. Never retain a previous record's names, fields or notes.
    if (!continuation.projectIds.length || !linkTypes.value.includes('project')) return
    linkType.value = 'project'
    await loadLinks()
    const ids = new Set(continuation.projectIds)
    const unchanged = initial === snapshot()
    for (const row of options.value) if (ids.has(row.id)) addLink(row)
    if (form.value.links.length < ids.size)
      linkProblem.value ||= '有项目无法继续关联，请核对后保存。'
    if (unchanged) initial = snapshot()
    return
  }
  if (id || typeof query.linkId !== 'string' || !query.linkId) return
  if (linkTypes.value.includes(query.linkType)) {
    linkType.value = query.linkType
    await loadLinks()
    const match = options.value.find(o => o.id === query.linkId)
    if (match) {
      const unchanged = initial === snapshot()
      if (!form.value.title && !query.title) form.value.title = match.name
      if (
        query.linkType === 'org' &&
        libraryId.value === 'lib_contacts' &&
        library.value.fields.some(f => f.key === 'organization' && f.kind === 'text') &&
        !fields.value.organization
      )
        fields.value.organization = match.name
      addLink(match)
      if (unchanged) initial = snapshot()
      return
    }
  }
  linkProblem.value ||= '原业务对象不可用，未自动关联。仍可继续填写资料。'
}
async function showProblem(message) {
  problem.value = message
  await nextTick()
  alert.value?.focus()
}
async function save(another = false) {
  if (!ready.value || blocked.value || (another && id)) return
  problem.value = ''
  if (!library.value) return showProblem('请选择所属资料库')
  const draft = form.value
  const priorTags = original.value?.tags
  const tags =
    Array.isArray(priorTags) && draft.tags === priorTags.join('，')
      ? priorTags
      : [
          ...new Set(
            draft.tags
              .split(/[,，、]/)
              .map(tag => tag.trim())
              .filter(Boolean)
          )
        ]
  const payload = {
    ...(id ? { id } : {}),
    type: libraryId.value,
    title: draft.title.trim(),
    author: draft.author.trim(),
    description: draft.description,
    links: draft.links,
    tags,
    fields: { ...fields.value }
  }
  const issue = validateRecord(payload, library.value, original.value)
  if (issue) {
    if (sourceFields.value.some(field => issue.startsWith(field.label))) await inspectFacts()
    return showProblem(issue)
  }
  saving.value = true
  const path = route.fullPath
  const session = getAuthSession()
  try {
    if (
      pending.value.length &&
      !(await confirm({
        title: '只保存当前资料库的内容？',
        message: '「' + pending.value.map(l => l.name).join('、') + '」的草稿不会保存。',
        confirmText: '只保存当前内容',
        cancelText: '返回检查'
      }))
    )
      return
    if (route.fullPath !== path || !store.canEdit || session !== getAuthSession()) return
    const saved = await store.saveItem(payload)
    finishDraft()
    if (session !== getAuthSession()) return
    let result
    if (includeArchive.value) {
      archiving.value = true
      result = canArchive(store) ? await archiveCopy(saved) : { error: '归档权限已变更' }
      archiving.value = false
    }
    committed = true
    if (route.fullPath !== path || session !== getAuthSession()) return
    if (result?.error) toast.warning('资料已保存，归档未完成。可在详情页重试归档。')
    else toast.success('资料已保存')
    if (another && !result?.error) {
      // LibraryNew is keyed by fullPath. Remount to start an independent, empty draft.
      const projectIds = saved.links.filter(l => l?.type === 'project').map(l => String(l.id))
      await router.replace({
        name: 'LibraryNew',
        query: { library: saved.type, next: query.next === '1' ? '2' : '1' },
        state: { libraryContinuation: { session, libraryId: saved.type, projectIds, result } }
      })
    } else {
      await router.replace({
        name: 'LibraryRecord',
        params: { id: saved.id },
        state: {
          libraryArchive: result
            ? { session, id: String(saved.id), updatedAt: saved.updatedAt, result }
            : null
        }
      })
    }
  } catch (error) {
    await showProblem(
      committed
        ? '资料已保存，未能打开新页面。请返回资料库查看。'
        : error.message || '保存失败，请重试'
    )
  } finally {
    saving.value = false
  }
}
async function initialize() {
  await load()
  if (ready.value) {
    startDraft(original.value ? JSON.stringify(original.value) : '')
    draftReady.value = true
    if (continuation && !pendingDraft.value) titleInput.value?.focus()
  }
}
onMounted(initialize)
</script>

<style scoped>
.rescue,
.draft-state {
  padding: 14px;
  border-radius: 12px;
  background: var(--accent-light);
  font-size: 13px;
}
.draft-state strong {
  color: var(--accent);
}
.draft-state p {
  margin-top: 6px;
}
.rescue {
  margin: 0 0 16px;
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  align-items: center;
}
.rescue div {
  margin-right: auto;
}
.rescue details {
  flex-basis: 100%;
}
.fact-fields,
.notes {
  font-size: 13px;
  min-width: 0;
  border-top: 1px solid var(--border);
  padding-top: 14px;
}
.fact-fields[open] :deep(.writer),
.notes[open] :deep(.writer) {
  margin-top: 12px;
}
.library-form {
  overflow-wrap: anywhere;
}
.archive-choice {
  display: flex;
  align-items: center;
  cursor: pointer;
  color: var(--text-primary);
}
.archive-choice input {
  accent-color: var(--accent);
  width: 16px;
  height: 16px;
}
fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
  display: grid;
  gap: var(--desk-gap);
  align-items: start;
  grid-template-columns: minmax(0, 1fr) minmax(270px, 29%);
}
.form-page-content,
.fields,
.head-row {
  display: grid;
  gap: var(--desk-gap);
  min-width: 0;
}
.fields,
.head-row {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
}
.head-row {
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
}
.wide {
  grid-column: 1 / -1;
}
label {
  display: grid;
  min-width: 0;
  gap: 7px;
  font-size: 13px;
  color: var(--text-secondary);
}
.form-input {
  min-width: 0;
  max-width: 100%;
}
.title {
  font-weight: 600;
}
h3,
p {
  margin: 0;
}
h3 {
  font-size: 16px;
}
h3 + label ~ h3 {
  border-top: 1px solid var(--border);
  padding-top: 16px;
}
p {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.65;
}
.error,
small {
  color: var(--danger);
}
.link-chip {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: var(--accent-light);
  border-radius: var(--radius-md);
}
.link-chip button {
  color: var(--accent);
  cursor: pointer;
  border: 0;
  background: none;
  flex-shrink: 0;
}
summary {
  color: var(--accent);
  cursor: pointer;
}
.link-block > :not(summary) {
  margin-top: 10px;
}
@media (max-width: 840px) {
  fieldset {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 580px) {
  .fields,
  .head-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
