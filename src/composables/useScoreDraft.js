import { computed, onScopeDispose, shallowReactive, ref, shallowRef, watch } from 'vue'
import { getAuthSession, isLoggedIn, SCORE_DRAFT_PREFIX } from '../utils/auth-constants.js'
import { parseScore, scoreText } from '../utils/eventDay.js'

function readRows(raw) {
  if (raw == null) return null
  const entries = JSON.parse(raw)
  if (!Array.isArray(entries) || !entries.length || entries.some(item => !item ||
    !['id', 'number', 'playerId', 'version', 'text'].every(k => typeof item[k] === 'string') ||
    !item.id || !item.version || !item.playerId || !/^\d+$/.test(item.number) ||
    !(item.score === null || (Number.isInteger(item.score) && item.score >= 0 && item.score <= 10000))) ||
    new Set(entries.map(item => item.id)).size !== entries.length) throw new Error('无效草稿')
  return entries
}

// A draft keeps the original version, even when a conflict survives multiple refreshes.
// Never put the pasted spreadsheet, participant names or roster into sessionStorage.
export function useScoreDraft(props) {
  const session = getAuthSession()
  const key = SCORE_DRAFT_PREFIX + session + ':' + JSON.stringify([props.run.projectId, props.run.stage, props.run.id])
  const drafts = shallowReactive(new Map())
  const pending = shallowRef(null)
  const warning = ref('')
  const unavailable = '本次修改无法暂存到当前标签页，请在离开前保存成绩。'
  const active = () => isLoggedIn() && getAuthSession() === session
  if (props.editable) {
    try {
      if (active()) pending.value = readRows(sessionStorage.getItem(key))
    } catch {
      warning.value = '无法读取本场暂存的成绩，请核对已保存记录。'
    }
  }
  const byId = computed(() => new Map(props.rows.map(r => [r.id, r])))
  const canScore = r => !!r && props.editable && r.attendance === 'present' && !r.changed && !r.advancedTo
  const version = r => props.versions?.[r.id] ?? props.run.revision
  const conflicts = computed(() => {
    const found = new Map()
    for (const draft of drafts.values()) {
      const row = byId.value.get(draft.id)
      const same = row && row.playerId === draft.playerId && row.number === draft.number
      const usable = same && canScore(row)
      if (!usable || draft.version !== version(row) || row.score !== draft.score) {
        const reason = !row ? '出场记录已移除' : !same ? '报名已重新关联' : row.changed ? '报名待核对'
          : row.advancedTo ? '已晋级' : row.attendance !== 'present' ? '未签到' : '现场记录已更新'
        found.set(draft.id, { draft, row, usable, reason })
      }
    }
    return found
  })
  const invalid = computed(() => [...drafts.values()].filter(d => parseScore(d.text) === undefined))
  const retained = computed(() => !!drafts.size && !warning.value)
  function persist() {
    if (pending.value || !props.editable) return
    try {
      if (!active()) return
      if (drafts.size) sessionStorage.setItem(key, JSON.stringify([...drafts.values()]))
      else sessionStorage.removeItem(key)
      warning.value = ''
    } catch {
      warning.value = drafts.size ? unavailable : '暂存的成绩未能清除，下次恢复前请先核对。'
    }
  }
  // Coalesce insertion of an entire pasted block into one storage write.
  watch(() => [...drafts.values()], persist)
  function restore() {
    if (!active() || !pending.value) return
    for (const draft of pending.value) drafts.set(draft.id, draft)
    pending.value = null
  }
  function discard() {
    pending.value = null
    drafts.clear()
    persist()
  }
  function setScore(row, text) {
    if (!canScore(row) || pending.value) return
    if (text === scoreText(row.score)) drafts.delete(row.id)
    else drafts.set(row.id, {
      id: row.id, playerId: row.playerId, number: row.number, score: row.score, version: version(row), text
    })
  }
  function onHide() {
    if (drafts.size) persist()
  }
  window.addEventListener('pagehide', onHide)
  onScopeDispose(() => {
    window.removeEventListener('pagehide', onHide)
    onHide()
  })
  return { drafts, pending, conflicts, invalid, retained, warning, canScore, setScore, restore, discard, byId }
}
