import { ref } from 'vue'
import { get } from '../services/http.js'
import * as dataService from '../services/dataService.js'

// 项目和机构的文件来自归档目录。只在详情页保存扫描结果，避免浏览时改写业务数据。
export function useEntityMaterials(kind, owner) {
  const section = kind === 'project' ? 'projects' : 'organizations'
  const materials = ref([])
  const materialOptions = ref([])
  const scanFailed = ref(false)
  let scanId = 0

  async function loadMaterialTypes() {
    try {
      await dataService.load(['archiveConfig'])
      const types = dataService.getData('archiveConfig')?.[section]?.materialTypes
      materialOptions.value = (Array.isArray(types) ? types : []).map(item => {
        const name = item.name || item
        return { value: name, label: name }
      })
    } catch (error) {
      materialOptions.value = []
      console.error('加载资料类型失败:', error)
    }
  }

  function resetMaterials() {
    scanId++
    materials.value = []
    scanFailed.value = false
  }

  async function refresh() {
    const name = owner.value?.name
    if (!name) return
    const request = ++scanId
    try {
      const result = kind === 'project'
        ? await get(`/api/scan-project-files?name=${encodeURIComponent(name)}`)
        : await get(`/api/scan-org-files?name=${encodeURIComponent(name)}`)
      if (request !== scanId || name !== owner.value?.name) return
      if (!Array.isArray(result.materials)) throw new Error('资料列表无效')
      materials.value = result.materials.map(file => ({
        type: file.type,
        name: file.file_name || file.name,
        uploadDate: file.upload_date || ''
      }))
      scanFailed.value = false
    } catch (error) {
      if (request !== scanId || name !== owner.value?.name) return
      scanFailed.value = true
      console.error('加载资料失败:', error)
    }
  }

  return { materials, materialOptions, scanFailed, loadMaterialTypes, resetMaterials, refresh }
}
