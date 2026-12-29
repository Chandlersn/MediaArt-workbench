import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import { getAuthSession, isLoggedIn, LIBRARY_DRAFT_PREFIX } from '../utils/auth-constants.js'

const unavailable = '无法在当前标签页暂存草稿，请在离开前保存资料。'
const unresolved = '请先恢复或丢弃上次草稿，当前修改尚未暂存。'

// The form validates library IDs, field definitions and business links before applying.
function readDraft(raw, signature) {
  if (raw == null) return null
  const draft = JSON.parse(raw)
  const data = draft?.data
  if (
    !Number.isSafeInteger(draft?.time) ||
    draft.time < 1 ||
    typeof draft.signature !== 'string' ||
    typeof data?.libraryId !== 'string' ||
    !data.form ||
    typeof data.form !== 'object' ||
    Array.isArray(data.form) ||
    !Array.isArray(data.drafts)
  )
    throw new Error('资料草稿格式无效')
  return { time: draft.time, changed: draft.signature !== signature, data }
}

export function useLibraryDraft({ capture, apply, context }) {
  const savedAt = ref(0)
  const warning = ref('')
  const pendingDraft = shallowRef(null)
  let session
  try {
    if (isLoggedIn()) session = getAuthSession()
  } catch {
    warning.value = unavailable
  }
  const key = LIBRARY_DRAFT_PREFIX + session + ':' + JSON.stringify(context)
  let initial, signature, saved, timer, stop
  let finished = false
  let checked = false

  function storage(action) {
    try {
      if (!session || session !== getAuthSession() || !isLoggedIn()) {
        warning.value = session ? '登录已变更，无法继续使用本次草稿。' : unavailable
        return false
      }
      return action()
    } catch (error) {
      warning.value =
        error?.name === 'QuotaExceededError'
          ? '草稿过大或标签页存储空间不足，本次修改未暂存，请及时保存资料。'
          : unavailable
      return false
    }
  }

  function checkPending() {
    if (checked) return
    pendingDraft.value = readDraft(sessionStorage.getItem(key), signature)
    checked = true
  }

  function flushDraft() {
    clearTimeout(timer)
    if (finished || initial === undefined) return true
    let data, current
    try {
      data = capture()
      current = JSON.stringify(data)
    } catch {
      warning.value = unavailable
      return false
    }
    if (current === initial && saved === undefined) {
      if ((checked && !pendingDraft.value) || warning.value === unresolved) warning.value = ''
      return true
    }
    return storage(() => {
      // A failed read must never be mistaken for an empty slot.
      checkPending()
      if (pendingDraft.value) {
        warning.value = unresolved
        return false
      }
      if (current === initial) {
        sessionStorage.removeItem(key)
        saved = undefined
        savedAt.value = 0
      } else if (current !== saved) {
        const time = Date.now()
        sessionStorage.setItem(key, JSON.stringify({ time, signature, data }))
        saved = current
        savedAt.value = time
      }
      warning.value = ''
      return true
    })
  }

  function startDraft(baseline = '') {
    if (finished || initial !== undefined) return
    signature = baseline
    initial = JSON.stringify(capture())
    storage(checkPending)
    stop = watch(
      capture,
      () => {
        clearTimeout(timer)
        timer = setTimeout(flushDraft, 350)
      },
      { deep: true }
    )
    globalThis.window?.addEventListener('pagehide', flushDraft)
  }

  function restoreDraft() {
    const draft = pendingDraft.value
    if (finished || !draft) return false
    if (draft.changed) {
      warning.value = '原资料已更改，请手动核对并复制草稿内容。'
      return false
    }
    return storage(() => {
      const snapshot = JSON.stringify(draft.data)
      if (!apply(JSON.parse(snapshot))) {
        warning.value = '当前资料库无法恢复这份草稿，请手动核对并复制需要的内容。'
        return false
      }
      pendingDraft.value = null
      saved = snapshot
      savedAt.value = draft.time
      warning.value = ''
      return true
    })
  }

  function discardDraft() {
    if (finished || !pendingDraft.value) return false
    return storage(() => {
      sessionStorage.removeItem(key)
      pendingDraft.value = null
      warning.value = ''
      return flushDraft()
    })
  }

  function close() {
    finished = true
    clearTimeout(timer)
    stop?.()
    globalThis.window?.removeEventListener('pagehide', flushDraft)
  }

  function finishDraft() {
    if (finished) return
    close()
    if (initial !== undefined)
      storage(() => {
        sessionStorage.removeItem(key)
        warning.value = ''
      })
    savedAt.value = 0
    pendingDraft.value = null
  }

  onScopeDispose(() => {
    if (finished) return
    flushDraft()
    close()
  })
  return {
    savedAt,
    warning,
    pendingDraft,
    restoreDraft,
    discardDraft,
    finishDraft,
    flushDraft,
    startDraft
  }
}
