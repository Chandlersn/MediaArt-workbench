import { post } from './http.js'

export function canArchive(store) {
  return store.canWriteArchive
}

export async function archiveRecord(item) {
  const response = await post('/api/data/archive-record', {
    id: String(item.id),
    libraryId: item.type,
    updatedAt: item.updatedAt || ''
  })
  if (!response?.success || !response.relativePath) throw new Error('副本未生成，请从资料详情重试')
  return response
}
