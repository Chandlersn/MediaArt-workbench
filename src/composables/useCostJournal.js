import { ref, watch, onBeforeUnmount } from 'vue'
import { COST_DRAFT_PREFIX, getAuthSession } from '../utils/auth-constants.js'

// Only new entries are recoverable. Keep payment details, source allocations and
// clipboard text out of the tab backup. Reopening never submits a record.
function readDraft(raw) {
  if (!raw) return null
  const draft = JSON.parse(raw)
  const safe =
    draft &&
    typeof draft.stage === 'string' &&
    typeof draft.date === 'string' &&
    draft.shared &&
    typeof draft.shared === 'object' &&
    Array.isArray(draft.lines) &&
    draft.lines.length &&
    draft.lines.every(
      line =>
        line &&
        !line.planId &&
        !line.status &&
        !line.id &&
        !line.part &&
        ['person', 'title', 'category'].every(k => typeof line[k] === 'string')
    )
  return safe ? draft : null
}

export function useCostJournal({
  kind,
  project,
  lines,
  stage,
  date,
  shared,
  keyed,
  confirm,
  enabled,
  persist,
  reset
}) {
  const canUndo = ref(false),
    canRedo = ref(false)
  const recoverable = ref(0),
    draftWarning = ref('')
  const back = [],
    forward = []
  const session = getAuthSession()
  const snapshot = () =>
    JSON.stringify({
      lines: lines.value,
      shared: shared.value,
      date: date.value,
      stage: stage.value
    })
  const initial = snapshot()
  let current = initial,
    pending,
    key,
    timer,
    finished = false,
    typing,
    lastInput,
    lastTime
  function storage(action) {
    if (!key || session !== getAuthSession()) return
    try {
      action()
      draftWarning.value = ''
    } catch {
      draftWarning.value = '草稿暂时无法自动备份，请在离开前保存'
    }
  }
  function selectProject(id) {
    key = persist && id ? COST_DRAFT_PREFIX + JSON.stringify([session, id, kind]) : ''
    pending = null
    storage(() => {
      pending = readDraft(sessionStorage.getItem(key))
    })
    recoverable.value = pending?.lines.length || 0
  }
  function flush() {
    clearTimeout(timer)
    if (finished || pending) return
    storage(() => {
      if (current === initial) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, current)
    })
  }
  function finishDraft() {
    finished = true
    clearTimeout(timer)
    if (!pending) storage(() => sessionStorage.removeItem(key))
  }
  function forgetDraft() {
    pending = null
    recoverable.value = 0
    flush()
  }
  function apply(state, fresh = false) {
    lines.value = fresh ? state.lines.map(keyed) : state.lines
    stage.value = state.stage
    date.value = state.date
    shared.value = state.shared
    reset()
  }
  async function restoreDraft() {
    const backup = pending
    if (!backup) return
    if (
      current !== initial &&
      !(await confirm({
        title: '用上次的草稿替换当前明细？',
        message: '替换后可以撤销。尚未加入的粘贴内容不变。',
        confirmText: '恢复草稿'
      }))
    )
      return
    if (backup !== pending) return
    pending = null
    recoverable.value = 0
    apply(backup, true)
  }
  function updateButtons() {
    canUndo.value = !!back.length
    canRedo.value = !!forward.length
  }
  function replay(history, other) {
    if (!history.length) return
    other.push(current)
    current = history.pop()
    lastInput = null
    apply(JSON.parse(current))
    updateButtons()
    flush()
  }
  const undo = () => replay(back, forward)
  const redo = () => replay(forward, back)
  function historyKey(event) {
    if (
      !enabled ||
      event.isComposing ||
      event.defaultPrevented ||
      !(event.ctrlKey || event.metaKey) ||
      event.target.closest('.entry-tools, .batch-edit')
    )
      return
    const k = event.key.toLowerCase()
    if (k !== 'z' && k !== 'y') return
    event.preventDefault()
    if (k === 'y' || event.shiftKey) redo()
    else undo()
  }
  // Group consecutive keystrokes in the same cell. A drag, paste, choice or
  // batch operation is one independent change even if focus stays put.
  function historyInput(e) {
    if (e.inputType && !e.target.closest('.entry-tools, .batch-edit')) {
      typing = e.target
      queueMicrotask(() => {
        typing = null
      })
    }
  }
  if (enabled) {
    selectProject(project.value)
    watch(
      [project, snapshot],
      ([id, next], [prior]) => {
        if (finished) return
        if (id !== prior) {
          // Project selection moves the open draft. Do not leave a second copy behind.
          if (!pending) storage(() => sessionStorage.removeItem(key))
          selectProject(id)
          back.length = 0
          lastInput = null
        } else {
          if (next === current) return
          const now = Date.now()
          if (!typing || lastInput !== typing || now - lastTime > 800) {
            back.push(current)
            if (back.length > 25) back.shift()
          }
          lastTime = now
          lastInput = typing
        }
        forward.length = 0
        current = next
        updateButtons()
        clearTimeout(timer)
        timer = setTimeout(flush, 250)
      },
      { flush: 'post' }
    )
    window.addEventListener('pagehide', flush)
    onBeforeUnmount(() => {
      window.removeEventListener('pagehide', flush)
      flush()
    })
  }
  return {
    canUndo,
    canRedo,
    undo,
    redo,
    historyKey,
    historyInput,
    recoverable,
    draftWarning,
    restoreDraft,
    forgetDraft,
    finishDraft
  }
}
