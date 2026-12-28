import { ref, shallowRef } from 'vue'

const reserved = new Set(['project', 'player', 'organization'])

// Each editor owns its loaded revision. A later load in another page must never
// become the revision used to persist this editor's older configuration.
export function useResourceCategories(dataService, error) {
  const resourceCategories = shallowRef([])
  const showCategoryModal = ref(false)
  const newCategory = ref({})
  const editingCategory = shallowRef(null)
  const saving = ref(false)
  let revision = null
  let config = {}
  let archiveOnly = []
  let queue = Promise.resolve()

  function serialize(operation) {
    const result = queue.then(operation)
    queue = result.catch(() => {})
    return result
  }

  function loadResourceCategories() {
    return serialize(async () => {
      try {
        await dataService.load(['config'])
        config = dataService.getData('config') || {}
        revision = dataService.getRevision('config')
        if (!revision) throw new Error('没有读取资源分类的权限')
        const all = Array.isArray(config.resourceCategories) ? config.resourceCategories : []
        archiveOnly = all.filter(c => reserved.has(c.id))
        resourceCategories.value = all.filter(c => !reserved.has(c.id))
      } catch (e) {
        revision = null
        error('加载资源分类失败：' + e.message)
      }
    })
  }

  function editCategory(category = null) {
    editingCategory.value = category
    newCategory.value = category ? { ...category } : { name: '', folder: '' }
    showCategoryModal.value = true
  }

  function updateCategories(change) {
    return serialize(async () => {
      saving.value = true
      try {
        if (!revision) throw new Error('资源分类尚未成功加载，请刷新后重试')
        const next = change(resourceCategories.value)
        const settings = { ...config, resourceCategories: [...archiveOnly, ...next] }
        dataService.setData('config', settings, revision)
        const result = await dataService.save()
        revision = result._revisions.config
        config = settings
        resourceCategories.value = next
        return true
      } catch (e) {
        error('保存资源分类失败：' + e.message)
        return false
      } finally {
        saving.value = false
      }
    })
  }

  async function saveCategory() {
    const target = editingCategory.value
    const folder = newCategory.value.folder?.trim()
    const name = newCategory.value.name?.trim()
    if (!name || !folder) return error('请填写分类名称和文件夹')
    const id = newCategory.value.id || folder.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '_')
    const category = { ...newCategory.value, id, name, folder }
    const saved = await updateCategories(list => {
      if (target && !list.includes(target)) throw new Error('该分类已变化，请重新选择')
      if (reserved.has(id) || list.some(c => c !== target && (c.id === id || c.folder?.toLowerCase() === folder.toLowerCase()))) {
        throw new Error('分类编号或文件夹重复，请更换文件夹')
      }
      return target ? list.map(c => c === target ? category : c) : [...list, category]
    })
    if (saved) showCategoryModal.value = false
  }

  function removeCategory(target) {
    return updateCategories(list => {
      if (!list.includes(target)) throw new Error('该分类已变化，请重新选择')
      return list.filter(c => c !== target)
    })
  }

  return {
    resourceCategories, showCategoryModal, newCategory, editingCategory, saving,
    loadResourceCategories, editCategory, saveCategory, removeCategory
  }
}
