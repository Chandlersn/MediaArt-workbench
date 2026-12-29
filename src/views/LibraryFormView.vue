<template>
  <div class="desk-page library-form" :aria-busy="loading || saving">
    <PageHeader :title="id ? '编辑资料' : '新增资料'" description="业务资料库">
      <template #actions>
        <RouterLink class="btn-secondary" :to="back">
          <WorkspaceIcon name="back" :size="16" />{{ id ? '返回详情' : '返回资料库' }}
        </RouterLink>
        <button
          v-if="ready"
          class="btn-primary"
          type="submit"
          form="library-entry"
          :disabled="saving || linking"
        >
          <WorkspaceIcon name="done" :size="16" />{{ saving ? '保存中…' : '保存资料' }}
        </button>
      </template>
    </PageHeader>
    <div v-if="loading" class="empty-state" role="status">正在读取资料库…</div>
    <div v-else-if="failure" class="empty-state" role="alert">
      <p>{{ failure }}</p>
      <button class="btn-secondary" @click="load">重新加载</button>
    </div>
    <p v-else-if="!store.libraries.length" class="empty-state">请先到业务资料库创建一个资料库。</p>
    <form v-else-if="ready" id="library-entry" novalidate @submit.prevent="save">
      <fieldset :disabled="saving">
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
                v-model="form.title"
                class="form-input title"
                aria-label="资料标题"
                placeholder="标题（必填）"
                required
              />
            </label>
          </div>
          <p v-if="!library" role="status">原资料库已不可用，请选择其他资料库。</p>
          <p v-else-if="library.desc">{{ library.desc }}</p>
          <p v-if="pending.length" role="status">
            另有 {{ pending.length }} 个库的内容尚未保存，切回后可继续填写。
          </p>
          <div v-if="library?.fields.length" :key="libraryId" class="fields">
            <label
              v-for="field in library.fields"
              :key="field.key"
              :class="{ wide: field.kind === 'textarea' }"
            >
              <span>{{ field.label }} <small v-if="field.required">必填</small></span>
              <textarea
                v-if="field.kind === 'textarea'"
                v-model="fields[field.key]"
                class="form-input"
                rows="3"
                :aria-label="field.label"
                :required="field.required"
              />
              <select
                v-else-if="field.kind === 'select'"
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
          </div>
          <label
            >备注<textarea
              v-model="form.description"
              aria-label="备注"
              class="form-input"
              rows="3"
              placeholder="补充说明，选填"
            />
          </label>
        </div>
        <aside class="form-page-content">
          <h3>收录信息</h3>
          <label>记录人<input v-model="form.author" class="form-input" /></label>
          <label
            >标签<input v-model="form.tags" class="form-input" placeholder="多个标签用逗号分隔"
          /></label>
          <h3>关联业务</h3>
          <div class="link-chip" v-for="(link, i) in form.links" :key="i">
            <span>{{ linkText(link) }}</span>
            <button
              type="button"
              :aria-label="'移除关联 ' + linkText(link)"
              @click="form.links.splice(i, 1)"
            >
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
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import { useLibraryStore } from '../stores'
import { useConfirmDialog } from '../composables/useConfirmDialog.js'
import { useToast } from '../composables/useToast.js'
import * as dataService from '../services/dataService.js'
import { validateRecord } from '../utils/businessLibraries.js'
import { libraryLinks } from '../utils/dataHelpers.js'
import { getUserInfo } from '../utils/auth-constants.js'

const route = useRoute()
const router = useRouter()
const id = String(route.params.id || '')
const query = route.query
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
onBeforeRouteLeave(() => {
  if (committed) return true
  if (saving.value) return false
  if (initial === undefined || initial === snapshot()) return true
  return confirm({
    title: '放弃未保存的资料？',
    message: '离开后，本次填写的内容和其他资料库中的临时草稿将丢失。',
    confirmText: '放弃编辑',
    cancelText: '继续填写'
  })
})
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
async function save() {
  if (!ready.value || saving.value || linking.value) return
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
  if (issue) return showProblem(issue)
  saving.value = true
  const path = route.fullPath
  try {
    if (
      pending.value.length &&
      !(await confirm({
        title: '只保存当前资料库的内容？',
        message:
          '保存后将离开表单。「' + pending.value.map(l => l.name).join('、') + '」的草稿不会保存。',
        confirmText: '只保存当前内容',
        cancelText: '返回检查'
      }))
    )
      return
    if (route.fullPath !== path || !store.canEdit) return
    const saved = await store.saveItem(payload)
    committed = true
    toast.success('资料已保存')
    if (route.fullPath === path)
      await router.replace({ name: 'LibraryRecord', params: { id: saved.id } })
  } catch (error) {
    await showProblem(error.message || '保存失败，请重试')
  } finally {
    saving.value = false
  }
}
onMounted(load)
</script>

<style scoped>
.library-form {
  overflow-wrap: anywhere;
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
    display: block;
  }
}
@media (max-width: 580px) {
  .fields,
  .head-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
