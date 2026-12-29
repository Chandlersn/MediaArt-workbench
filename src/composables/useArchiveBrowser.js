import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { get } from '../services/http.js'
import { parentPath, sortedEntries } from '../utils/archives.js'

export function useArchiveBrowser() {
  const route = useRoute()
  const router = useRouter()
  const folder = computed(() => (typeof route.query.folder === 'string' ? route.query.folder : ''))
  const entries = shallowRef([])
  const summary = shallowRef(null)
  const loading = ref(true)
  const listError = ref('')
  const summaryError = ref('')
  const children = computed(() => new Map(summary.value?.children.map(item => [item.path, item])))
  const categories = computed(() =>
    folder.value ? [] : entries.value.filter(item => item.type === 'folder')
  )
  const query = ref('')
  const term = computed(() => query.value.trim())
  const matches = shallowRef([])
  const searching = ref(false)
  const searchError = ref('')
  const truncated = ref(false)
  const sort = ref('name')
  const page = ref(1)
  const pageSize = 20
  const highlight = ref('')
  let pendingPath = ''
  let listing
  let search
  let timer

  const rows = computed(() => {
    const source = term.value
      ? matches.value
      : folder.value
        ? entries.value
        : entries.value.filter(item => item.type === 'file')
    return sortedEntries(source, sort.value, sort.value === 'size' ? children.value : null)
  })
  const pages = computed(() => Math.max(1, Math.ceil(rows.value.length / pageSize)))
  const visible = computed(() =>
    rows.value.slice((page.value - 1) * pageSize, page.value * pageSize)
  )
  watch(pages, n => {
    page.value = Math.min(page.value, n)
  })
  watch(sort, () => {
    page.value = 1
  })

  function find() {
    clearTimeout(timer)
    search?.abort()
    searching.value = !!term.value
    truncated.value = false
    matches.value = []
    searchError.value = ''
    highlight.value = ''
    page.value = 1
    if (!term.value) return
    search = new AbortController()
    const { signal } = search
    const params = new URLSearchParams({ folder: folder.value, q: term.value })
    timer = setTimeout(async () => {
      try {
        const result = await get('/api/search-archives?' + params, { signal })
        if (signal.aborted) return
        matches.value = result.results
        truncated.value = result.truncated
      } catch (e) {
        if (!signal.aborted) searchError.value = e.message
      } finally {
        if (!signal.aborted) searching.value = false
      }
    }, 250)
  }
  watch(term, find, { flush: 'sync' })

  async function reveal(path) {
    const index = rows.value.findIndex(item => item.path === path)
    if (index < 0 && !categories.value.some(item => item.path === path)) return
    if (index >= 0) page.value = Math.floor(index / pageSize) + 1
    highlight.value = path
    await nextTick()
    const target = document.querySelector('.archive-page [data-current-entry]')
    target?.scrollIntoView({ block: 'nearest' })
    target?.focus({ preventScroll: true })
  }

  async function scan(url, signal) {
    try {
      const data = await get(url, { signal })
      if (!signal.aborted) summary.value = data
    } catch (e) {
      if (!signal.aborted) summaryError.value = e.message
    }
  }

  async function reload() {
    listing?.abort()
    listing = new AbortController()
    const { signal } = listing
    loading.value = true
    listError.value = summaryError.value = ''
    summary.value = null
    const param = '?folder=' + encodeURIComponent(folder.value)
    const request = get('/api/list-archives' + param, { signal })
    scan('/api/archive-summary' + param, signal)
    if (term.value) find()
    try {
      const data = await request
      if (signal.aborted) return
      entries.value = data
      loading.value = false
      if (pendingPath) await reveal(pendingPath)
    } catch (e) {
      if (signal.aborted) return
      listError.value = e.message
      entries.value = []
    } finally {
      if (!signal.aborted) {
        pendingPath = ''
        loading.value = false
      }
    }
  }

  function browse(path, target = '') {
    query.value = ''
    if (path === folder.value) {
      if (target) reveal(target)
      return
    }
    pendingPath = target
    router.push({ path: '/archive', query: path ? { folder: path } : {} })
  }
  function locate(item) {
    browse(parentPath(item.path), item.path)
  }
  watch(
    folder,
    () => {
      query.value = ''
      highlight.value = ''
      page.value = 1
      entries.value = []
      reload()
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    clearTimeout(timer)
    listing?.abort()
    search?.abort()
  })
  return {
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
  }
}
