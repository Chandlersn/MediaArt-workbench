import { ref } from 'vue'
import { printReferenceKey } from '../utils/printReferences.js'

const fields = new Set(['workName', 'instructor'])
const reference = record => ({ certNumber: record.certNumber, sessionId: record.sessionId || '' })
const matches = (row, item) => !!row && (row.sessionId || '') === item.sessionId &&
  String(row.certNumber) === String(item.certNumber)

// Filters preserve ledger order. Walk the two lists once to locate the rows that
// remain in the queue. A save replaces the row and array but normally not its position.
function queueFrom(rows, visible, start) {
  const queue = []
  let position = 0
  for (let i = start; i < visible.length; i++) {
    const item = reference(visible[i])
    while (position < rows.length && !matches(rows[position], item)) position++
    queue.push({ ...item, position: position++ })
  }
  return queue
}

// Verify identity before using a position. Rebuild hints only for an unexpected
// reorder or removal, so advancing past many removed rows cannot turn quadratic.
function locate(rows, queue, cursor, advance) {
  let indexed = false
  for (let i = cursor; i < queue.length; i++) {
    const item = queue[i]
    if (!indexed && !matches(rows[item.position], item)) {
      const positions = new Map()
      for (const [index, row] of rows.entries()) {
        const key = printReferenceKey(reference(row))
        if (!positions.has(key)) positions.set(key, index)
      }
      for (let j = i; j < queue.length; j++) queue[j].position = positions.get(printReferenceKey(queue[j]))
      indexed = true
    }
    if (matches(rows[item.position], item)) return i
    if (!advance) return -1
  }
  return -1
}

/** Freeze the visible order so saving a missing value cannot skip the next row. */
export function useCertificateQuickEdit({ canEdit, records, update }) {
  const draft = ref(null)
  const busy = ref(false)
  const error = ref('')
  let queue = []
  let cursor = 0
  let visibleIndex = 0

  const open = (record, column) => {
    draft.value = { ...reference(record), column, value: String(record[column] ?? ''), original: String(record[column] ?? '') }
    error.value = ''
  }
  const begin = (record, column, visibleRows) => {
    if (!canEdit() || busy.value || draft.value || !fields.has(column)) return false
    const selected = reference(record)
    visibleIndex = visibleRows.findIndex(row => matches(row, selected))
    if (visibleIndex < 0) return false
    queue = queueFrom(records(), visibleRows, visibleIndex)
    cursor = 0
    open(record, column)
    return true
  }
  const indexIn = visibleRows => {
    if (!draft.value) return -1
    const item = queue[cursor]
    // A corrected row either stays visible or drops out of a missing-value filter.
    if (matches(visibleRows[visibleIndex], item)) return visibleIndex
    if (matches(visibleRows[visibleIndex + 1], item)) return ++visibleIndex
    visibleIndex = visibleRows.findIndex(row => matches(row, item))
    return visibleIndex
  }
  const cancel = () => {
    if (busy.value) return
    draft.value = null
    error.value = ''
    queue = []
  }
  const save = async (advance = false) => {
    if (!draft.value || busy.value || !canEdit()) return false
    const current = { ...draft.value }
    busy.value = true
    error.value = ''
    try {
      if (locate(records(), queue, cursor, false) < 0) throw new Error('证书已不存在，请取消后刷新')
      if (current.value !== current.original) {
        const patch = { [current.column]: current.value }
        if (current.column === 'workName') patch.missingWorkName = current.value.trim() ? 0 : 1
        const saved = await update(current.certNumber, patch, current.sessionId, queue[cursor].position)
        if (saved === null) throw new Error('证书已不存在，未保存修改')
      }
      const rows = records()
      const next = advance ? locate(rows, queue, cursor + 1, true) : -1
      if (next < 0) {
        draft.value = null
        queue = []
      } else {
        cursor = next
        open(rows[queue[cursor].position], current.column)
      }
      return true
    } catch (err) {
      error.value = err.message || '保存失败，请重试'
      return false
    } finally {
      busy.value = false
    }
  }
  return { draft, busy, error, begin, cancel, save, indexIn }
}
