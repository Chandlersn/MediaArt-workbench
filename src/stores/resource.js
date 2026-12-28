import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as dataService from '../services/dataService.js'

// 资源中心默认分类（与旧版扩展名分类对齐，仅通用素材分类）。
// 注意：项目资料 / 选手资料 / 机构资料 不在此处 —— 它们由归档管理集中维护
// （MediaArt_Archives/01_项目资料、02_选手档案、03_合作机构），不应出现在资源中心。
const DEFAULT_CATEGORIES = [
  { id: 'image', name: '图片素材', folder: 'images', icon: '🖼' },
  { id: 'video', name: '视频素材', folder: 'videos', icon: '🎬' },
  { id: 'document', name: '文档资料', folder: 'documents', icon: '📄' },
  { id: 'audio', name: '音频素材', folder: 'audios', icon: '🎵' }
]

// 归档管理专属分类（资源中心不展示，避免与归档重复、且对应文件夹恒为空）
const ARCHIVE_RESERVED_CATEGORY_IDS = ['project', 'player', 'organization']

export const useResourceStore = defineStore('resource', () => {
  const categories = ref([])
  const loading = ref(false)
  let configRevision = null
  let loadedConfig = {}

  const load = async () => {
    loading.value = true
    try {
      await dataService.load(['config'])
      const config = dataService.getData('config') || {}
      loadedConfig = JSON.parse(JSON.stringify(config))
      configRevision = dataService.getRevision('config')
      let cats = config.resourceCategories
      if (!Array.isArray(cats) || !cats.length) {
        cats = DEFAULT_CATEGORIES.map(c => ({ ...c }))
      }
      // 1) 过滤归档管理专属分类（项目/选手/机构），它们不应出现在资源中心
      // 2) 修正历史遗留：音频分类 folder 曾写成单数 audio，磁盘目录为 audios
      const cleaned = cats
        .filter(c => !ARCHIVE_RESERVED_CATEGORY_IDS.includes(c.id))
        .map(c => {
          if (c.id === 'audio' && c.folder === 'audio') {
            return { ...c, folder: 'audios' }
          }
          return c
        })
      categories.value = cleaned
    } catch (e) {
      configRevision = null
      console.error('加载资源分类失败:', e)
      categories.value = DEFAULT_CATEGORIES.map(c => ({ ...c }))
    } finally {
      loading.value = false
    }
  }

  const persist = async (cats) => {
    if (!configRevision) throw new Error('资源分类尚未加载，请刷新后重试')
    const reserved = (Array.isArray(loadedConfig.resourceCategories) ? loadedConfig.resourceCategories : [])
      .filter(c => ARCHIVE_RESERVED_CATEGORY_IDS.includes(c.id))
    const config = { ...loadedConfig, resourceCategories: [...reserved, ...cats] }
    dataService.setData('config', config, configRevision)
    const result = await dataService.save()
    configRevision = result._revisions.config
    loadedConfig = config
    categories.value = cats
  }

  function validated(cat, currentId) {
    const folder = (cat.folder || '').trim().replaceAll('\\', '/')
    const name = (cat.name || '').trim()
    const id = currentId || folder.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '_')
    if (!name || !folder || id === 'all' || ARCHIVE_RESERVED_CATEGORY_IDS.includes(id)) return
    if (folder.split('/').some(p => !p || p !== p.trim() || p.endsWith('.') || /[<>:"|?*]/.test(p))) return
    if (categories.value.some(c => c.id !== currentId &&
      (c.id === id || c.folder?.toLowerCase() === folder.toLowerCase()))) return
    return { ...cat, id, name, folder, icon: cat.icon || '📁' }
  }

  const addCategory = async (cat) => {
    const next = validated(cat)
    if (!next) return false
    await persist([...categories.value, next])
    return true
  }

  const updateCategory = async (id, patch) => {
    const current = categories.value.find(c => c.id === id)
    const updated = current && validated({ ...current, ...patch }, id)
    if (!updated) return false
    await persist(categories.value.map(c => c.id === id ? updated : c))
    return true
  }

  const deleteCategory = async (id) => {
    // 仅移除分类定义，不删除文件夹中已有文件
    const next = categories.value.filter(c => c.id !== id)
    await persist(next)
  }

  return { categories, loading, load, addCategory, updateCategory, deleteCategory }
})
