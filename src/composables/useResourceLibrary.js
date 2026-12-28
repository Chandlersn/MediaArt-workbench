import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { get } from '../services/http.js'

export function useResourceLibrary(store) {
  const currentType = ref('all')
  const currentSort = ref('date-desc')
  const searchKeyword = ref('')
  const pageSize = ref(20)
  const page = ref(1)
  const loading = ref(true)
  const issue = ref('')
  const result = shallowRef({ files: [], total: 0, fileCount: 0, totalBytes: 0, counts: {} })
  const typeTabs = computed(() => [
    { id: 'all', label: '全部', count: result.value.fileCount },
    ...store.categories.map(c => ({ id: c.id, label: c.name, count: result.value.counts[c.id] || 0 }))
  ])
  let active, timer, disposed = false

  function cancel() {
    clearTimeout(timer)
    active?.abort()
  }
  async function loadFiles(number = page.value, refresh = false) {
    if (disposed) return
    cancel()
    active = new AbortController()
    const { signal } = active
    loading.value = true
    issue.value = ''
    const params = new URLSearchParams({
      page: number, pageSize: pageSize.value, category: currentType.value,
      sort: currentSort.value, q: searchKeyword.value.trim()
    })
    if (refresh) params.set('refresh', '1')
    try {
      const data = await get('/api/list-files?' + params, { signal })
      if (signal.aborted) return
      if (!data.success || !data.counts) throw new Error(data.message || '请更新本机服务后重试')
      result.value = data
      page.value = data.page
    } catch (e) {
      if (!signal.aborted) issue.value = e.message || '读取素材库失败'
    } finally {
      if (!signal.aborted) loading.value = false
    }
  }
  async function reload() {
    await store.load()
    if (disposed) return
    if (currentType.value !== 'all' && !store.categories.some(c => c.id === currentType.value)) {
      currentType.value = 'all'
    }
    await loadFiles(page.value, true)
  }
  function selectCategory(id) {
    currentType.value = id
    return loadFiles(1)
  }
  function resize(size) {
    pageSize.value = size
    return loadFiles(1)
  }
  watch(searchKeyword, () => {
    cancel()
    loading.value = true
    timer = setTimeout(() => loadFiles(1), 200)
  })
  watch(currentSort, () => loadFiles(1))
  onMounted(() => Promise.all([store.load(), loadFiles()]))
  onBeforeUnmount(() => { disposed = true; cancel() })

  return { currentType, currentSort, searchKeyword, result, typeTabs, page, pageSize, loading,
    issue, loadFiles, reload, selectCategory, resize }
}
