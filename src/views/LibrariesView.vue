<template>
  <div class="desk-page libraries-page">
    <PageHeader title="业务资料库" description="按业务分组收纳资料，点击卡片进入对应资料库。">
      <template #actions>
        <button v-if="store.canEdit" class="btn-primary" @click="create('')">
          <WorkspaceIcon name="plus" :size="16" />新建资料库
        </button>
        <AgentEntryButton v-if="store.canEdit && !sorting" />
        <button class="btn-secondary" :disabled="store.loading" @click="reload">
          <WorkspaceIcon name="refresh" :size="16" />刷新
        </button>
      </template>
    </PageHeader>
    <div v-if="!ready" role="status" class="empty-state">
      {{
        store.loading || !failed ? '正在加载业务资料…' : store.error || '资料加载失败，请刷新重试'
      }}
    </div>
    <template v-else>
      <div class="library-toolbar">
        <label class="search-box">
          <WorkspaceIcon name="search" :size="17" />
          <input
            type="search"
            v-model="query"
            aria-label="搜索资料库和资料"
            placeholder="搜索资料库、字段或资料内容"
            @keydown.esc="query = ''"
          />
        </label>
        <span class="summary"
          >{{ store.libraries.length }} 个资料库<span>·</span
          >{{ store.getAllFlat().length }} 条资料</span
        >
        <button
          v-if="store.canEdit && store.libraries.length > 1"
          class="btn-secondary btn-sm"
          :disabled="!!term"
          :aria-pressed="sorting"
          @click="sorting = !sorting"
        >
          <WorkspaceIcon :name="sorting ? 'done' : 'sliders'" :size="15" />{{
            sorting ? '完成排序' : '调整顺序'
          }}
        </button>
      </div>
      <p v-if="sorting" class="note">
        用左右箭头调整组内顺序。要移动到其他分组，请点卡片右上角的设置。
      </p>
      <section v-if="hits.length" class="library-section">
        <div class="group-title">
          <h3>匹配资料</h3>
          <span>{{ hits.length }}</span>
        </div>
        <div class="hits">
          <router-link
            v-for="{ row, lib } in hits.slice(0, limit)"
            :key="row.id"
            :to="recordLink(row)"
          >
            <WorkspaceIcon :name="lib.icon" :style="{ color: lib.color }" :size="17" />
            <strong>{{ row.title }}</strong
            ><span>{{ lib.name }}</span>
            <WorkspaceIcon name="next" :size="15" />
          </router-link>
          <button v-if="hits.length > limit" class="btn-secondary btn-sm" @click="limit += 20">
            查看更多结果
          </button>
        </div>
      </section>
      <section v-for="group in groups" :key="group.name" class="library-section">
        <div class="group-title">
          <h3>{{ group.name || '未分组' }}</h3>
          <span>{{ group.cards.length }}</span>
          <button
            v-if="store.canEdit && !sorting"
            class="plain"
            :aria-label="'在' + (group.name || '未分组') + '新建资料库'"
            @click="create(group.name)"
          >
            <WorkspaceIcon name="plus" :size="15" />新建
          </button>
        </div>
        <div class="library-grid">
          <article
            class="library-card"
            v-for="({ lib, count, recent }, i) in group.cards"
            :key="lib.id"
            :style="{ '--tone': lib.color }"
          >
            <router-link
              class="card-link"
              :to="'/libraries/' + lib.id"
              :aria-label="'打开' + lib.name"
            >
              <span class="card-head">
                <span class="glyph"><WorkspaceIcon :name="lib.icon" :size="22" /></span>
                <strong>{{ lib.name }}</strong>
              </span>
              <span class="description">{{
                lib.desc ||
                lib.fields
                  .map(f => f.label)
                  .slice(0, 4)
                  .join(' · ') ||
                '记录标题、标签、说明和业务关联'
              }}</span>
              <span class="foot">
                <span>{{ count }} 条资料</span>
                <span>{{ recent ? '更新于 ' + recent : lib.fields.length + ' 个自定义字段' }}</span>
                <WorkspaceIcon name="arrow" :size="17" />
              </span>
            </router-link>
            <router-link
              v-if="store.canEdit && !sorting"
              class="quick-entry"
              :to="{ name: 'LibraryNew', query: { library: lib.id } }"
              :aria-label="'新增' + lib.name + '资料'"
            >
              <WorkspaceIcon name="plus" :size="14" />新增
            </router-link>
            <button
              v-if="store.canEdit"
              class="settings plain"
              title="资料库设置"
              :aria-label="'设置' + lib.name"
              @click="edit(lib)"
            >
              <WorkspaceIcon name="settings" :size="17" />
            </button>
            <div class="sort" v-if="sorting">
              <button
                class="plain"
                :aria-label="'前移' + lib.name"
                :disabled="i === 0 || store.loading"
                @click="move(lib, -1)"
              >
                <WorkspaceIcon name="prev" :size="16" />前移
              </button>
              <button
                class="plain"
                :aria-label="'后移' + lib.name"
                :disabled="i === group.cards.length - 1 || store.loading"
                @click="move(lib, 1)"
              >
                后移<WorkspaceIcon name="next" :size="16" />
              </button>
            </div>
          </article>
        </div>
      </section>
      <div
        class="empty-state"
        v-if="!groups.length && !hits.length && (!term || !costCards.length)"
      >
        <p>
          {{
            term
              ? '没有匹配的资料库或资料'
              : store.canEdit
                ? '在这里创建第一个业务资料库。'
                : '暂无可查看的业务资料。'
          }}
        </p>
        <button class="btn-secondary" v-if="term" @click="query = ''">清空搜索</button>
        <button class="btn-primary" v-else-if="store.canEdit" @click="create('')">
          新建资料库
        </button>
      </div>
      <section v-if="costCards.length" class="library-section">
        <div class="group-title">
          <h3>财务资料</h3>
          <span class="linked">与成本核算共用</span>
        </div>
        <div class="library-grid">
          <button
            type="button"
            v-for="lib in costCards"
            :key="lib.kind"
            class="library-card card-link finance-card"
            :style="{ '--tone': lib.color }"
            :disabled="fetchingCosts"
            @click="openCosts(lib.kind)"
          >
            <span class="card-head">
              <span class="glyph"><WorkspaceIcon :name="lib.icon" :size="20" /></span>
              <strong>{{ lib.name }}</strong
              ><WorkspaceIcon name="arrow" :size="16" />
            </span>
            <span class="description">{{ lib.desc }}</span>
          </button>
        </div>
      </section>
    </template>
    <LibrarySettings
      v-if="settings"
      :library="settings.lib"
      :group="settings.group"
      @saved="saved"
      @deleted="deleted"
      @close="settings = null"
    />
    <CostDirectory
      v-if="costKind && store.canViewCosts"
      :kind="costKind"
      :items="costItems"
      :can-edit="user.can('finances', 'edit')"
      @close="costKind = ''"
    />
  </div>
</template>
<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch, defineAsyncComponent } from 'vue'
import { useRouter } from 'vue-router'
import { useLibraryStore, useUserStore, useFinanceStore } from '../stores'
import { useToast } from '../composables/useToast'
import { mergeCatalog } from '../utils/costCatalog.js'
import {
  normalizeTerm,
  matchesRecord,
  matchesText,
  recordLink,
  recordDate
} from '../utils/libraryRecords.js'
import PageHeader from '../components/PageHeader.vue'
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import AgentEntryButton from '../components/AgentEntryButton.vue'
import LibrarySettings from '../components/LibrarySettings.vue'
const CostDirectory = defineAsyncComponent(() => import('../components/CostDirectory.vue'))
const store = useLibraryStore()
const router = useRouter()
const user = useUserStore()
const finance = useFinanceStore()
const toast = useToast()
const query = ref('')
const term = computed(() => normalizeTerm(query.value))
const settings = ref(null)
const sorting = ref(false)
const limit = ref(8)
const ready = ref(false)
const failed = ref(false)
async function reload() {
  ready.value = failed.value = false
  sorting.value = false
  ready.value = await store.loadItems()
  failed.value = !ready.value
}
function refreshEntries() {
  if (!settings.value && !sorting.value) reload()
}
onMounted(() => {
  reload()
  window.addEventListener('workbench:entries-saved', refreshEntries)
})
onBeforeUnmount(() => window.removeEventListener('workbench:entries-saved', refreshEntries))
watch(term, () => {
  limit.value = 8
  sorting.value = false
})
const cards = computed(() =>
  store.libraries.map(lib => {
    const rows = store.itemsByCategory(lib.id)
    let recent = ''
    for (const row of rows) {
      const date = recordDate(row)
      if (date > recent) recent = date
    }
    return { lib, count: rows.length, recent }
  })
)
const hits = computed(() => {
  if (!term.value) return []
  const result = []
  for (const lib of store.libraries) {
    for (const row of store.itemsByCategory(lib.id)) {
      if (matchesRecord(term.value, row, store.canLink)) result.push({ row, lib })
    }
  }
  return result
})
const groups = computed(() => {
  const byGroup = new Map()
  const matched = new Set(hits.value.map(hit => hit.lib.id))
  for (const card of cards.value) {
    const lib = card.lib
    if (
      !matched.has(lib.id) &&
      !matchesText(term.value, [lib.name, lib.desc, lib.group, ...lib.fields.map(f => f.label)])
    )
      continue
    const group = normalizeTerm(lib.group)
    if (!byGroup.has(group)) byGroup.set(group, { name: lib.group, cards: [] })
    byGroup.get(group).cards.push(card)
  }
  return [...byGroup.values()]
})
function create(group) {
  settings.value = { group }
}
function edit(lib) {
  settings.value = { lib }
}
function saved(lib) {
  const isNew = settings.value.lib?.id !== lib.id
  settings.value = null
  toast.success(isNew ? '资料库已创建' : '资料库设置已保存')
  if (isNew) router.push('/libraries/' + lib.id)
}
function deleted() {
  settings.value = null
  toast.success('空资料库已删除')
}
async function move(lib, direction) {
  try {
    await store.moveLibrary(lib.id, direction)
  } catch (e) {
    toast.error(e.message)
  }
}
const directories = [
  {
    kind: '人才',
    name: '人才库',
    icon: 'user',
    color: '#3868c9',
    desc: '人员、岗位、计费单位与参考报价'
  },
  {
    kind: '费用',
    name: '费用库',
    icon: 'finance',
    color: '#0d876b',
    desc: '费用分类、常用摘要与参考单价'
  },
  {
    kind: '商户',
    name: '商户库',
    icon: 'building',
    color: '#8752b5',
    desc: '供应商、商户别称与常用费用'
  }
]
const costCards = computed(() =>
  store.canViewCosts
    ? directories.filter(l => matchesText(term.value, ['财务资料', l.name, l.desc]))
    : []
)
const costKind = ref('')
const fetchingCosts = ref(false)
const costItems = computed(() =>
  mergeCatalog(
    finance.catalog.filter(i => i.kind !== '组合'),
    finance.financeRecords
  )
)
async function openCosts(kind) {
  if (fetchingCosts.value || !store.canViewCosts) return
  fetchingCosts.value = true
  try {
    await Promise.all([user.loadPermissions(), finance.loadWithCatalog()])
    if (!user.can('finances', 'view') || !finance.loaded)
      throw new Error(finance.error || '请确认财务查看权限后重试')
    costKind.value = kind
  } catch (e) {
    toast.error(e.message)
  } finally {
    fetchingCosts.value = false
  }
}
</script>
<style scoped>
.libraries-page {
  min-width: 0;
}
.library-toolbar,
.group-title,
.search-box,
.foot,
.card-head,
.plain,
.summary,
.sort,
.hits a {
  display: flex;
  align-items: center;
  gap: 10px;
}
.library-toolbar {
  flex-wrap: wrap;
  gap: 12px;
}
.search-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 11px;
  padding: 0 13px;
  flex: 1 1 300px;
  max-width: 460px;
  color: var(--text-secondary);
  min-width: 0;
}
.search-box:focus-within {
  border-color: var(--accent);
}
.search-box input {
  border: none;
  background: transparent;
  color: var(--text-primary);
  height: 39px;
  min-width: 0;
  flex: 1;
  font: inherit;
  outline: none;
}
.summary,
.note {
  color: var(--text-secondary);
  font-size: 13px;
}
.summary {
  margin-left: auto;
}
.library-section {
  margin-top: 22px;
}
.group-title {
  margin-bottom: 10px;
  min-height: 27px;
  gap: 9px;
}
.group-title h3 {
  font-size: 16px;
  line-height: 1.5;
  margin: 0;
  color: var(--text-primary);
}
.group-title span {
  font-size: 12px;
  color: var(--text-secondary);
}
.group-title span:not(.linked) {
  font-size: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  min-width: 22px;
  text-align: center;
  padding: 1px 6px;
}
.group-title .plain {
  margin-left: auto;
  color: var(--accent);
}
.library-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  gap: 14px;
}
.library-card {
  position: relative;
  display: flex;
  flex-direction: column;
  transition:
    transform 0.2s,
    border-color 0.2s,
    box-shadow 0.2s;
  min-width: 0;
}
.library-card:hover,
.library-card:focus-within {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--tone) 50%, var(--border));
  box-shadow: var(--shadow-md);
}
.card-link {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 10px;
  text-decoration: none;
  color: inherit;
  padding: 18px 20px 14px;
  overflow-wrap: anywhere;
  cursor: pointer;
  text-align: left;
}
.card-head {
  gap: 12px;
  font-size: 16px;
  padding-right: 30px;
}
.glyph {
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--tone) 12%, var(--surface));
  color: color-mix(in srgb, var(--tone) 83%, var(--text-primary));
}
.description {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.55;
  flex: 1;
}
.foot {
  border-top: 1px solid var(--border);
  padding-top: 12px;
  margin-top: 3px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--text-secondary);
  gap: 8px 16px;
}
.foot span:first-child {
  color: var(--text-primary);
  font-weight: 500;
}
.foot svg,
.finance-card .card-head > svg {
  margin-left: auto;
  color: var(--accent);
}
.plain {
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  padding: 6px;
  gap: 4px;
  color: var(--text-secondary);
  font-size: 13px;
}
.plain:hover:not(:disabled),
.library-toolbar [aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-light);
}
.plain:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.quick-entry {
  position: absolute;
  top: 21px;
  right: 51px;
  min-height: 32px;
  display: flex;
  align-items: center;
  gap: 3px;
  font-size: 13px;
  padding: 4px 8px;
  color: var(--accent);
  text-decoration: none;
  border-radius: 8px;
  background: var(--accent-light);
  font-weight: 500;
}
.quick-entry:hover {
  background: var(--accent);
  color: var(--text-inverse);
}
.library-card:has(.quick-entry) .card-head {
  padding-right: 92px;
}
.settings {
  position: absolute;
  right: 13px;
  top: 21px;
  width: 32px;
  height: 32px;
  justify-content: center;
}
.sort {
  padding: 0 14px 12px;
  justify-content: space-between;
}
.hits {
  display: grid;
  gap: 1px;
  background: var(--border);
  border: 1px solid var(--border);
  border-radius: 12px;
  overflow: hidden;
}
.hits a {
  color: var(--text-primary);
  text-decoration: none;
  padding: 12px 14px;
  background: var(--surface);
  min-width: 0;
}
.hits a:hover {
  background: var(--accent-light);
}
.hits strong {
  margin-right: auto;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hits span {
  color: var(--text-secondary);
  font-size: 12px;
  overflow-wrap: anywhere;
  max-width: 35%;
}
.hits svg {
  flex: none;
}
.finance-card {
  padding: 15px 18px;
  gap: 8px;
  color: var(--text-primary);
  align-items: stretch;
}
.finance-card .card-head {
  padding: 0;
  font-size: 15px;
}
.finance-card .glyph {
  width: 34px;
  height: 34px;
}
.empty-state {
  margin-top: 22px;
}
@media (max-width: 640px) {
  .summary {
    margin-left: 0;
    margin-right: auto;
  }
  .card-link {
    padding: 14px;
  }
  .group-title h3 {
    max-width: 65%;
  }
  .search-box {
    flex-basis: 100%;
    max-width: none;
  }
  .settings {
    top: 18px;
  }
}
</style>
