import { get } from './http.js'
import { getAccessToken } from './auth.js'

let pending = null

// 首次引导和概览可以共享同一登录会话的在途请求，每次重新打开概览仍会刷新。
export function loadDashboard() {
  const token = getAccessToken()
  if (pending && pending.token === token) return pending.promise
  const promise = get('/api/data/dashboard').then(result => {
    if (!result.success || !result.data) throw new Error(result.message || '概览加载失败')
    return result.data
  }).finally(() => {
    if (pending?.promise === promise) pending = null
  })
  pending = { token, promise }
  return promise
}
