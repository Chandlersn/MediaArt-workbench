// src/utils/auth-constants.js
/**
 * 认证系统统一常量
 * 所有模块必须使用这些常量，禁止硬编码 localStorage key
 */

// Token 存储 key
export const STORAGE_KEYS = {
  ACCESS_TOKEN: 'workbench_access_token',
  REFRESH_TOKEN: 'workbench_refresh_token',
  SESSION: 'workbench_login_session',
  USER_INFO: 'workbench_user',
  TOKEN_EXPIRES: 'workbench_token_expires',
  THEME: 'theme'
}

// 认证相关常量
export const AUTH_CONSTANTS = {
  // Token 刷新阈值（毫秒）
  REFRESH_THRESHOLD: 30 * 60 * 1000,  // 30 分钟

  // Token 默认有效期（秒）
  DEFAULT_EXPIRES_IN: 24 * 60 * 60,  // 24 小时

  // 角色等级
  ROLE_HIERARCHY: {
    admin: 100,
    editor: 50,
    viewer: 10
  }
}

// 获取 Token
export function getAccessToken() {
  return localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)
}

// 获取刷新 Token
export function getRefreshToken() {
  return localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)
}

// 获取用户信息
export function getUserInfo() {
  const userStr = localStorage.getItem(STORAGE_KEYS.USER_INFO)
  if (!userStr) return null
  try {
    return JSON.parse(userStr)
  } catch {
    return null
  }
}

// 登录建立新会话，刷新只轮换令牌。兼容升级前已登录且没有会话标识的标签页。
export function getAuthSession() {
  const user = getUserInfo()
  return JSON.stringify([localStorage.getItem(STORAGE_KEYS.SESSION), user?.id, user?.username, user?.role])
}

export const COST_DRAFT_PREFIX = 'workbench_cost_draft_v1:'
export const LIBRARY_DRAFT_PREFIX = 'workbench_library_draft_v1:'
export const SCORE_DRAFT_PREFIX = 'workbench_score_draft_v1:'
function clearTabDrafts(keepCurrent = false) {
  try {
    const keep = keepCurrent && getAuthSession() + ':'
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i)
      for (const prefix of [LIBRARY_DRAFT_PREFIX, SCORE_DRAFT_PREFIX]) {
        if (key?.startsWith(prefix) && (!keep || !key.startsWith(prefix + keep))) sessionStorage.removeItem(key)
      }
      if (!keepCurrent && key?.startsWith(COST_DRAFT_PREFIX)) sessionStorage.removeItem(key)
    }
  } catch {
    // Authentication must still work with per-tab storage disabled.
  }
}

// A login in another tab changes localStorage, but cannot clear this tab's sessionStorage.
if (typeof window !== 'undefined') {
  window.addEventListener?.('storage', event => {
    if ([STORAGE_KEYS.SESSION, STORAGE_KEYS.USER_INFO, null].includes(event.key)) clearTabDrafts(true)
  })
}

export function saveAuthData(accessToken, refreshToken, expiresIn, user, renewing = false) {
  if (!renewing) {
    clearTabDrafts()
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16))).join('-')
    localStorage.setItem(STORAGE_KEYS.SESSION, id)
  }
  localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, accessToken)
  localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, refreshToken)

  // 后端未返回有效 expires_in 时兜底为 0（视为"未知/已过期"），
  // 避免 NaN 落盘后 parseInt 得到 NaN、判定逻辑失灵
  const expiresAt = Date.now() + (Number(expiresIn) || 0) * 1000
  localStorage.setItem(STORAGE_KEYS.TOKEN_EXPIRES, expiresAt.toString())

  if (user) {
    localStorage.setItem(STORAGE_KEYS.USER_INFO, JSON.stringify(user))
  }
}

// 清除认证数据
export function clearAuthData() {
  clearTabDrafts()
  localStorage.removeItem(STORAGE_KEYS.SESSION)
  localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN)
  localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN)
  localStorage.removeItem(STORAGE_KEYS.USER_INFO)
  localStorage.removeItem(STORAGE_KEYS.TOKEN_EXPIRES)
}

// 检查是否已登录
export function isLoggedIn() {
  return !!getAccessToken() && !!getUserInfo()
}

// 检查 Token 是否即将过期
export function isTokenExpiringSoon() {
  const expiresAt = parseInt(localStorage.getItem(STORAGE_KEYS.TOKEN_EXPIRES) || '0')
  if (!expiresAt) return true
  return expiresAt - Date.now() < AUTH_CONSTANTS.REFRESH_THRESHOLD
}

export function isAccessTokenExpired() {
  const expiresAt = parseInt(localStorage.getItem(STORAGE_KEYS.TOKEN_EXPIRES) || '0')
  if (!expiresAt) return true
  return Date.now() >= expiresAt - 60 * 1000
}
