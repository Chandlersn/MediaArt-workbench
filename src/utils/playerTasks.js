import { duplicatePlayerTarget, returnToDuplicates } from './duplicateReview.js'
import { taskContext } from './taskNavigation.js'

export function playerTaskReturn(query) {
  if (query.task === 'duplicates') return returnToDuplicates(query)
  const ctx = taskContext({ path: '/players', query })
  if (!ctx || (query.missingOrg !== undefined && query.missingStage !== undefined)) return null
  if (query.missingOrg === '1' && !ctx.desk) return null
  const filter = query.missingOrg === '1' ? 'missingOrg' : 'missingStage'
  const params = { project: ctx.project, [filter]: '1', origin: query.origin }
  if (ctx.category) params.category = ctx.category
  return { path: '/players', query: params }
}

export function playerTarget(id, query, edit = false) {
  const back = playerTaskReturn(query)
  if (edit && back?.path === '/') {
    return duplicatePlayerTarget(id, back.query.project, back.query.duplicatePage, true)
  }
  return {
    name: edit ? 'PlayerEdit' : 'PlayerDetail', params: { id },
    query: back?.path === '/players' ? back.query : {}
  }
}
