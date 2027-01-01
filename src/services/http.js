/** HTTP 请求统一携带凭证；并发 401 共享刷新结果，每个请求最多重试一次。 */
import { getAuthSession, getAccessToken, clearAuthData } from '../utils/auth-constants.js'
import { refreshToken } from './auth.js'

const BASE_URL = ''
let pendingRefresh

function checkSession(session) {
  if (session !== getAuthSession()) throw new Error('登录状态已改变，请重新操作')
}

function requireLogin(session, message = '登录已过期，请重新登录') {
  checkSession(session)
  clearAuthData()
  window.dispatchEvent(new CustomEvent('auth:required'))
  return new Error(message)
}

function refreshAuth(session, token) {
  if (pendingRefresh?.session === session) return pendingRefresh.promise
  const promise = Promise.resolve().then(() => {
    checkSession(session)
    if (getAccessToken() === token) return refreshToken()
  }).catch(() => {
    checkSession(session)
    if (getAccessToken() === token) throw requireLogin(session)
  }).finally(() => {
    if (pendingRefresh?.promise === promise) pendingRefresh = null
  })
  pendingRefresh = { session, promise }
  return promise
}

async function parseResponse(res) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`服务器返回非 JSON 响应 (${res.status}): ${text.slice(0, 200)}`)
  }
}

export function getAuthHeaders(extra = {}) {
  const token = getAccessToken()
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra
  }
}

/** 返回原始 Response，适用于 FormData、JSON 和二进制请求。 */
export async function fetchWithAuth(url, options = {}) {
  const session = getAuthSession()
  for (let attempt = 0; attempt < 2; attempt++) {
    checkSession(session)
    const requestToken = getAccessToken()
    const res = await fetch(`${BASE_URL}${url}`, {
      ...options,
      headers: getAuthHeaders(options.headers || {})
    })
    checkSession(session)
    if (res.status !== 401) return res

    const data = await res.clone().json().catch(() => ({}))
    checkSession(session)
    if (requestToken !== getAccessToken() && attempt === 0) continue
    const errorText = `${data.error || ''} ${data.message || ''}`.toLowerCase()
    if (errorText.includes('revoked') || errorText.includes('撤销')) {
      throw requireLogin(session, 'Token 已被撤销，请重新登录')
    }
    if (attempt === 1) throw requireLogin(session)

    await refreshAuth(session, requestToken)
  }
}

async function requestJSON(path, method, body, signal) {
  const session = getAuthSession()
  const res = await fetchWithAuth(path, {
    method, signal,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  })
  const data = await parseResponse(res)
  checkSession(session)
  if (!res.ok) {
    const error = new Error(data.message || `请求失败 (${res.status})`)
    error.status = res.status
    throw error
  }
  return data
}

export const get = (path, { signal } = {}) => requestJSON(path, 'GET', undefined, signal)
export const post = (path, body) => requestJSON(path, 'POST', body)
export const put = (path, body) => requestJSON(path, 'PUT', body)
export const del = path => requestJSON(path, 'DELETE')

/** 获取带鉴权的预览内容，由调用方创建和回收 Blob URL。 */
export async function getBlob(path, { signal } = {}) {
  const session = getAuthSession()
  const res = await fetchWithAuth(path, { method: 'GET', signal })
  const data = res.ok ? await res.blob() : await parseResponse(res)
  checkSession(session)
  if (res.ok) return data
  throw new Error(data.message || `请求失败 (${res.status})`)
}
