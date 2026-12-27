import { ref, shallowRef, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { get } from '../services/http.js'
import { useConfirmDialog } from './useConfirmDialog'
import { useToast } from './useToast'

// 列表额外的选手统计不属于项目记录。仅为已选记录保存勾选时的内容。
const selectedVersion = row => JSON.stringify(row, (key, value) => key === 'playerCount' ? undefined : value)

export function useEntityList({ endpoint, label, filterKey, remove, initialFilter = 'all' }) {
  const searchKeyword = ref('')
  const filter = ref(initialFilter)
  const currentPage = ref(1)
  const pageSize = ref(10)
  const totalCount = ref(0)
  const rows = shallowRef([])
  const selectedIds = ref(new Map())
  const failed = ref(false)
  const loading = ref(false)
  const deleting = ref(false)
  const { confirm } = useConfirmDialog()
  const { error } = useToast()
  let sequence = 0
  let timer

  const reload = async () => {
    clearTimeout(timer)
    const id = ++sequence
    loading.value = true
    failed.value = false
    rows.value = []
    try {
      const params = new URLSearchParams({
        page: currentPage.value,
        pageSize: pageSize.value,
        search: searchKeyword.value,
        [filterKey]: filter.value
      })
      const result = await get(endpoint + '?' + params)
      if (id !== sequence) return
      if (!result.success) throw new Error(result.message || '查询失败')
      if (currentPage.value > result.totalPages) {
        currentPage.value = result.totalPages
        return reload()
      }
      rows.value = result.data
      totalCount.value = result.total
    } catch (e) {
      if (id !== sequence) return
      failed.value = true
      totalCount.value = 0
      clearSelection()
      error('加载' + label + '失败，' + e.message)
    } finally {
      if (id === sequence) loading.value = false
    }
  }

  onMounted(reload)
  onBeforeUnmount(() => { clearTimeout(timer); sequence++ })
  watch([searchKeyword, filter], ([keyword], [previous]) => {
    currentPage.value = 1
    clearSelection()
    rows.value = []
    loading.value = true
    failed.value = false
    sequence++
    clearTimeout(timer)
    if (keyword === previous) reload()
    else timer = setTimeout(reload, 180)
  })

  const handlePageChange = page => {
    currentPage.value = page
    reload()
  }
  const handlePageSizeChange = size => {
    pageSize.value = size
    handlePageChange(1)
  }

  const isAllSelected = computed(() =>
    rows.value.length > 0 && rows.value.every(row => selectedIds.value.has(row.id)))
  const toggleSelect = row => {
    if (loading.value || failed.value || deleting.value) return
    if (!selectedIds.value.delete(row.id)) selectedIds.value.set(row.id, selectedVersion(row))
  }
  const toggleSelectAll = () => {
    if (loading.value || failed.value || deleting.value) return
    const deselect = isAllSelected.value
    for (const row of rows.value) {
      if (deselect) selectedIds.value.delete(row.id)
      else selectedIds.value.set(row.id, selectedVersion(row))
    }
  }
  const clearSelection = () => selectedIds.value.clear()
  const batchDelete = async () => {
    if (deleting.value || loading.value || failed.value || !selectedIds.value.size) return
    const request = sequence
    const selection = new Map(selectedIds.value)
    const ids = [...selection.keys()]
    const ok = await confirm({
      title: '删除确认', type: 'danger',
      message: '确定要删除选中的 ' + ids.length + ' 个' + label + '吗？此操作不可撤销。'
    })
    if (!ok || request !== sequence || deleting.value) return
    deleting.value = true
    try {
      await remove(ids, records => {
        if (request !== sequence || records.length !== ids.length ||
            records.some(row => selectedVersion(row) !== selection.get(row.id))) {
          clearSelection()
          throw new Error('所选记录已变化，请核对后重新选择')
        }
      })
      for (const id of ids) selectedIds.value.delete(id)
      await reload()
    } catch (e) {
      if (!selectedIds.value.size && request === sequence) await reload()
      error('删除' + label + '失败，' + e.message)
    } finally {
      deleting.value = false
    }
  }

  return {
    searchKeyword, filter, rows, loading, failed, reload, currentPage, pageSize, totalCount,
    handlePageChange, handlePageSizeChange, selectedIds, isAllSelected, toggleSelect,
    toggleSelectAll, clearSelection, deleting, batchDelete
  }
}
