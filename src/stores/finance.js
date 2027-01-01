import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as dataService from '../services/dataService.js'
import { useAuditLogStore } from './auditLog'
import { captureCatalog } from '../utils/costCatalog.js'

export const useFinanceStore = defineStore('finance', () => {
  const financeRecords = ref([])
  const catalog = ref([])
  let catalogRevision = null
  const currentFinance = ref(null)
  const loading = ref(false)
  const loaded = ref(false)
  let revision = null
  const error = ref(null)
  let mutationQueue = Promise.resolve()
  const mutate = operation => {
    const result = mutationQueue.then(operation)
    mutationQueue = result.catch(() => {})
    return result
  }

  const readRecords = async (withCatalog = false) => {
    loaded.value = false
    loading.value = true
    error.value = null
    try {
      catalog.value = []
      catalogRevision = null
      await dataService.load(withCatalog ? ['finances', 'costCatalog'] : ['finances'])
      if (withCatalog) {
        const section = dataService.getData('costCatalog')
        if (Array.isArray(section?.items)) {
          catalog.value = section.items
          catalogRevision = dataService.getRevision('costCatalog')
        }
      }
      financeRecords.value = dataService.getData('finances') || []
      revision = dataService.getRevision('finances')
      loaded.value = true
      return true
    } catch (e) {
      console.error('加载财务记录失败:', e)
      error.value = e.message
      return false
    } finally {
      loading.value = false
    }
  }

  const loadRecords = () => mutate(readRecords)
  const loadWithCatalog = () => mutate(() => readRecords(true))

  const ensureLoaded = async () => {
    if (!loaded.value) await readRecords()
    if (!loaded.value) throw new Error(error.value || '数据加载失败，无法保存，请重试')
  }

  const catalogUpdate = items => ({ key:'costCatalog', value:{items}, revision:catalogRevision })
  const acceptCatalog = (items, result) => {
    catalog.value = items
    catalogRevision = result._revisions?.costCatalog ?? catalogRevision
  }
  const saveCatalogItem = item => mutate(async () => {
    if (!loaded.value || !catalogRevision) throw new Error('资料库未载入，请刷新后再试')
    const items = [...catalog.value]
    const index = items.findIndex(i => i.id === item.id)
    if (index < 0) items.push(item)
    else items[index] = item
    const result = await dataService.save(catalogUpdate(items))
    acceptCatalog(items, result)
    try {
      await useAuditLogStore().addLog({
        action:'update_finance', actionType:'update', target:'财务',
        description:'维护常用资料 · ' + item.kind
      })
    } catch (e) { console.warn('记录审计日志失败:', e) }
  })
  const persist = async (candidate, entries, estimate) => {
    const items = catalogRevision && entries?.length ? captureCatalog(catalog.value, entries) : catalog.value
    const changed = items !== catalog.value
    dataService.setData('finances', candidate, revision)
    const result = await dataService.save(changed ? catalogUpdate(items) : undefined, estimate)
    if (changed) acceptCatalog(items, result)
    revision = result._revisions?.finances ?? revision
    financeRecords.value = candidate
    if (currentFinance.value) {
      currentFinance.value = financeRecords.value.find(f => f.id === currentFinance.value.id) || null
    }
  }

  const getRecordById = (id) => {
    return financeRecords.value.find(f => f.id === id)
  }

  const setCurrentFinance = (finance) => {
    currentFinance.value = finance
  }

  const saveRecord = financeData => mutate(async () => {
    await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      const now = new Date().toISOString()
      const isNew = !financeData.id
      const record = { ...financeData, updatedAt: now }
      const candidate = [...financeRecords.value]
      if (isNew) {
        record.id = `f${Date.now()}`
        record.createdAt = now
        candidate.push(record)
      } else {
        const index = financeRecords.value.findIndex(f => f.id === financeData.id)
        if (index === -1) throw new Error('财务记录不存在，请刷新后重试')
        candidate[index] = { ...financeRecords.value[index], ...record }
      }

      await persist(candidate, record.type === '支出' ? [record] : null)

      try {
        const auditStore = useAuditLogStore()
        await auditStore.addLog({
          action: isNew ? 'create_finance' : 'update_finance',
          actionType: isNew ? 'create' : 'update',
          target: '财务',
          description: `${isNew ? '创建' : '更新'}财务记录"${financeData.title || financeData.category || '未命名'}"`
        })
      } catch (e) {
        console.warn('记录审计日志失败:', e)
      }

      return candidate.find(f => f.id === record.id)
    } catch (e) {
      console.error('保存财务记录失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })

  // One revision check and one snapshot for the whole batch.
  const saveCosts = (rows, action, estimate) => mutate(async () => {
    await ensureLoaded()
    loading.value = true
    try {
      const now = new Date().toISOString()
      const candidate = [...financeRecords.value]
      const positions = new Map(candidate.map((f, i) => [f.id, i]))
      for (const item of rows) {
        const row = { ...item, updatedAt: now }
        if (!row.id) {
          const id = 'f' + Array.from(crypto.getRandomValues(new Uint8Array(16))).join('-')
          candidate.push({ ...row, id, createdAt: now })
        } else {
          const index = positions.get(row.id)
          if (index === undefined || !candidate[index].costDetail) throw new Error('明细已变化，请刷新重试')
          candidate[index] = row
        }
      }
      await persist(candidate, estimate ? [] : rows.filter(row => !row.id), estimate)
      try {
        await useAuditLogStore().addLog({
          action: 'update_finance', actionType: 'update', target: '财务',
          description: action + ' · ' + rows.length + ' 条'
        })
      } catch (e) { console.warn('记录审计日志失败:', e) }
    } finally { loading.value = false }
  })

  const addRecord = async (financeData) => {
    return saveRecord(financeData)
  }

  const updateRecord = async (id, financeData) => {
    return saveRecord({ ...financeData, id })
  }

  const deleteRecord = id => mutate(async () => {
    await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      const record = financeRecords.value.find(f => f.id === id)
      await persist(financeRecords.value.filter(f => f.id !== id))

      try {
        const auditStore = useAuditLogStore()
        await auditStore.addLog({
          action: 'delete_finance',
          actionType: 'delete',
          target: '财务',
          description: `删除财务记录"${record?.title || record?.category || '未命名'}"`
        })
      } catch (e) {
        console.warn('记录审计日志失败:', e)
      }
    } catch (e) {
      console.error('删除财务记录失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })

  const getFinanceStats = (filterType = 'all') => {
    const filtered = filterType === 'all'
      ? financeRecords.value
      : financeRecords.value.filter(f => f.type === filterType)

    const totalIncome = filtered
      .filter(f => f.type === '收入' || f.type === 'income')
      .reduce((sum, f) => sum + (parseFloat(f.amount) || 0), 0)

    const totalExpense = filtered
      .filter(f => f.type === '支出' || f.type === 'expense')
      .reduce((sum, f) => sum + (parseFloat(f.amount) || 0), 0)

    const incomeCount = filtered.filter(f => f.type === '收入' || f.type === 'income').length
    const expenseCount = filtered.filter(f => f.type === '支出' || f.type === 'expense').length

    return {
      totalIncome,
      totalExpense,
      netBalance: totalIncome - totalExpense,
      incomeCount,
      expenseCount
    }
  }

  return {
    financeRecords,
    catalog,
    loadWithCatalog,
    saveCatalogItem,
    currentFinance,
    loading,
    loaded,
    error,
    loadRecords,
    getRecordById,
    setCurrentFinance,
    addRecord,
    saveRecord,
    saveCosts,
    updateRecord,
    deleteRecord,
    getFinanceStats
  }
})
