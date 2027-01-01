export function duplicatePage(query, project) {
  if (typeof project !== 'string' || !project.trim() || query.project !== project) return 0
  const page = query.duplicatePage
  return typeof page === 'string' && /^[1-9][0-9]{0,6}$/.test(page) ? Number(page) : 0
}

export function duplicatePlayerTarget(id, project, page, edit = false) {
  return {
    name: edit ? 'PlayerEdit' : 'PlayerDetail',
    params: { id },
    query: { project, task: 'duplicates', duplicatePage: String(page) }
  }
}

export function returnToDuplicates(query) {
  if (query.task !== 'duplicates' || !duplicatePage(query, query.project)) return null
  return { path: '/', query: { project: query.project, duplicatePage: query.duplicatePage } }
}
