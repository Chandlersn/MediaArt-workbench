import { computed, ref, shallowRef } from 'vue'
import { defineStore } from 'pinia'
import * as dataService from '../services/dataService.js'
import { get } from '../services/http.js'
import * as libraryUtils from '../utils/businessLibraries.js'
import { useAuditLogStore } from './auditLog'

const copy = value => JSON.parse(JSON.stringify(value))
const nameKey = text => text.normalize('NFKC').trim().toLowerCase()

// The server snapshot and permission module retain the existing "knowledge" key.
export const useLibraryStore = defineStore('library', () => {
  const snapshot = shallowRef({ libraries: [] })
  const libraries = computed(() => snapshot.value.libraries)
  const loaded = ref(false)
  const loading = ref(false)
  const error = ref(null)
  const permissions = shallowRef({})
  const allowed = (module, action) => {
    const actions = permissions.value[module]
    return Array.isArray(actions) && actions.includes(action)
  }
  const revision = ref(null)
  const canEdit = computed(() => !!revision.value && allowed('knowledge', 'edit'))
  const canDelete = computed(() => canEdit.value && allowed('knowledge', 'delete'))
  const canViewCosts = computed(() => allowed('finances', 'view'))
  const canLink = module => allowed(module, 'view')
  const canWriteArchive = computed(() => canEdit.value && allowed('knowledge', 'view') && allowed('resources', 'edit'))
  const itemsByCategory = id =>
    Array.isArray(snapshot.value[id]) && id !== 'libraries' ? snapshot.value[id] : []
  const flat = computed(() => libraries.value.flatMap(lib => itemsByCategory(lib.id)))
  const byId = computed(() => new Map(flat.value.map(item => [String(item.id), item])))
  const getAllFlat = () => flat.value
  const getItemById = id => (id == null ? null : byId.value.get(String(id)) || null)

  let queue = Promise.resolve()
  function enqueue(task) {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  async function read() {
    loaded.value = false
    loading.value = true
    permissions.value = {}
    error.value = null
    revision.value = null
    try {
      const [rights, data] = await Promise.allSettled([
        get('/api/permissions/me'),
        dataService.load(['knowledge'])
      ])
      if (rights.value?.success === true) permissions.value = rights.value.permissions || {}
      if (data.status === 'rejected') throw data.reason
      const raw = dataService.getData('knowledge')
      const version = dataService.getRevision('knowledge')
      // Omitted sections are returned as [] by dataService. A finance-only
      // account should still reach its directory without seeing sample libraries.
      if (Array.isArray(raw) && version) throw new Error('资料库数据格式异常，请刷新后重试')
      snapshot.value = libraryUtils.normalizeLibraries(raw)
      revision.value = version
      loaded.value = true
      return true
    } catch (e) {
      snapshot.value = { libraries: [] }
      error.value = e.message
      return false
    } finally {
      loading.value = false
    }
  }
  const loadItems = () => enqueue(read)

  // Build a new snapshot without changing the current one. Publish it only
  // after a successful versioned write. Later queued edits see that revision.
  function write(action, target, build) {
    return enqueue(async () => {
      if (!loaded.value && !(await read())) throw new Error(error.value || '资料库未加载')
      loading.value = true
      error.value = null
      let submitting = false
      try {
        if (!canEdit.value || (action === 'delete' && !canDelete.value))
          throw new Error('没有相应的资料库操作权限')
        const next = { ...snapshot.value, libraries: [...libraries.value] }
        const result = build(next)
        if (!result) return
        submitting = true
        dataService.setData('knowledge', next, revision.value)
        const saved = await dataService.save()
        revision.value = saved._revisions?.knowledge
        snapshot.value = next
        loaded.value = !!revision.value
        try {
          const verb = { create: '创建', update: '更新', delete: '删除' }[action]
          await useAuditLogStore().addLog({
            action: `${action}_${target}`,
            actionType: action,
            target: '业务资料库',
            description: `${verb}${target === 'library' ? '资料库' : '资料'}「${result.name || result.title}」`
          })
        } catch (e) {
          console.warn('未能记录资料库操作', e)
        }
        return copy(result)
      } catch (e) {
        if (submitting) loaded.value = false
        error.value = e.message
        throw e
      } finally {
        loading.value = false
      }
    })
  }

  function saveItem(payload) {
    const input = copy(payload)
    const updating = input.id != null && input.id !== ''
    return write(updating ? 'update' : 'create', 'library_record', next => {
      const old = getItemById(input.id)
      if (updating && !old) throw new Error('资料不存在，请刷新后重试')
      if (input.fields != null && (typeof input.fields !== 'object' || Array.isArray(input.fields)))
        throw new Error('资料字段格式无效')
      const type = input.type ?? old?.type
      const lib = next.libraries.find(item => item.id === type)
      const now = new Date().toISOString()
      const row = {
        ...old,
        type,
        id: old?.id ?? libraryUtils.makeRecordId(),
        title: (input.title ?? old?.title ?? '').trim(),
        author: input.author ?? old?.author ?? '',
        description: input.description ?? old?.description ?? '',
        links: input.links ?? old?.links ?? [],
        tags: input.tags ?? old?.tags ?? [],
        fields: { ...old?.fields, ...input.fields },
        createdAt: old?.createdAt || now,
        updatedAt: now
      }
      if (!Array.isArray(row.tags) || !Array.isArray(row.links))
        throw new Error('标签或关联格式无效')
      const issue = libraryUtils.validateRecord(row, lib, old)
      if (issue) throw new Error(issue)
      if (old && old.type === type) {
        next[type] = next[type].map(item => (item.id === old.id ? row : item))
      } else {
        if (old) next[old.type] = next[old.type].filter(item => item.id !== old.id)
        next[type] = [...next[type], row]
      }
      return row
    })
  }
  const deleteItem = id =>
    write('delete', 'library_record', next => {
      const row = getItemById(id)
      if (!row) throw new Error('资料不存在，请刷新后重试')
      next[row.type] = next[row.type].filter(item => item.id !== row.id)
      return row
    })

  function saveLibrary(payload) {
    const input = copy(payload)
    return write(input.id ? 'update' : 'create', 'library', next => {
      const index = next.libraries.findIndex(lib => lib.id === input.id)
      const old = next.libraries[index]
      if (input.id && !old) throw new Error('资料库不存在，请刷新后重试')
      const lib = {
        ...old,
        ...input,
        id: old?.id || libraryUtils.makeLibraryId(),
        position: old?.position ?? (next.libraries.at(-1)?.position ?? -1) + 1
      }
      const issue = libraryUtils.validateLibrary(lib, next.libraries)
      if (issue) throw new Error(issue)
      lib.name = lib.name.trim()
      lib.group = lib.group.trim()
      if (old) next.libraries[index] = lib
      else {
        next.libraries.push(lib)
        next[lib.id] = []
      }
      return lib
    })
  }
  const deleteLibrary = id =>
    write('delete', 'library', next => {
      const lib = next.libraries.find(item => item.id === id)
      if (!lib) throw new Error('资料库不存在，请刷新后重试')
      if (next[id].length) throw new Error('请先移出或删除库内资料')
      next.libraries = next.libraries.filter(item => item.id !== id)
      delete next[id]
      return lib
    })
  const moveLibrary = (id, direction) =>
    write('update', 'library', next => {
      const list = next.libraries
      const from = list.findIndex(item => item.id === id)
      if (from < 0) throw new Error('资料库不存在，请刷新后重试')
      if (![1, -1].includes(direction)) throw new Error('请选择移动方向')
      const group = nameKey(list[from].group)
      let to = from + direction
      while (list[to] && nameKey(list[to].group) !== group) to += direction
      if (!list[to]) return
      const moved = list[from]
      list[from] = list[to]
      list[to] = moved
      next.libraries = list.map((item, position) => ({ ...item, position }))
      return next.libraries[to]
    })

  return {
    libraries,
    loaded,
    loading,
    error,
    canEdit,
    canDelete,
    canViewCosts,
    canLink,
    canWriteArchive,
    loadItems,
    itemsByCategory,
    getAllFlat,
    getItemById,
    saveItem,
    deleteItem,
    saveLibrary,
    deleteLibrary,
    moveLibrary
  }
})
