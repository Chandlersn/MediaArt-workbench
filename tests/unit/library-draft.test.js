import assert from 'node:assert/strict'
import { effectScope, nextTick, ref } from 'vue'
import { useLibraryDraft } from '../../src/composables/useLibraryDraft.js'
import {
  clearAuthData,
  COST_DRAFT_PREFIX,
  LIBRARY_DRAFT_PREFIX,
  saveAuthData,
  STORAGE_KEYS
} from '../../src/utils/auth-constants.js'

function memory() {
  const data = new Map()
  return {
    get length() {
      return data.size
    },
    key: i => [...data.keys()][i] ?? null,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key)
  }
}
const user = { id: 'author', username: 'editor', role: 'editor' }
const original = () => ({
  libraryId: 'notes',
  form: { title: '项目复盘', description: '', links: [{ type: 'project', id: 'P' }] },
  drafts: [['notes', { result: '' }]]
})

describe('业务资料草稿', () => {
  const globals = ['window', 'sessionStorage', 'localStorage']
  const scopes = []
  let previous
  beforeEach(() => {
    previous = Object.getOwnPropertyDescriptors(globalThis)
    for (const key of globals)
      Object.defineProperty(globalThis, key, {
        value: key === 'window' ? new EventTarget() : memory(),
        configurable: true
      })
    saveAuthData('token', 'refresh', 600, user)
  })
  afterEach(() => {
    for (const scope of scopes.splice(0)) scope.stop()
    for (const key of globals) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key])
      else delete globalThis[key]
    }
  })

  function open({ context = ['', 'notes', 'project', 'P'], signature = '', apply } = {}) {
    const state = ref(original())
    const scope = effectScope()
    scopes.push(scope)
    const draft = scope.run(() =>
      useLibraryDraft({
        capture: () => state.value,
        apply:
          apply ||
          (data => {
            state.value = data
            return true
          }),
        context
      })
    )
    draft.startDraft(signature)
    return { ...draft, scope, state }
  }
  const stored = () => sessionStorage.getItem(sessionStorage.key(0))

  it('debounces typing, flushes the latest edit on pagehide and removes a reverted draft', async () => {
    const page = open()
    assert.equal(page.flushDraft(), true)
    assert.equal(sessionStorage.length, 0)
    page.state.value.drafts[0][1].result = '第一段'
    await nextTick()
    page.state.value.drafts[0][1].result += '，下一段'
    await nextTick()
    assert.equal(sessionStorage.length, 0)
    await new Promise(resolve => setTimeout(resolve, 410))
    assert.ok(page.savedAt.value > 0)
    assert.equal(JSON.parse(stored()).data.drafts[0][1].result, '第一段，下一段')
    page.state.value.form.description = '最后的修改'
    window.dispatchEvent(new Event('pagehide'))
    assert.equal(JSON.parse(stored()).data.form.description, '最后的修改')
    page.state.value = original()
    assert.equal(page.flushDraft(), true)
    assert.equal(page.savedAt.value, 0)
    assert.equal(sessionStorage.length, 0)
  })
  it('recovers all libraries only by explicit request and will not rewrite a pending draft', () => {
    const page = open()
    page.state.value.drafts.push(['venue', { capacity: '100' }])
    page.state.value.libraryId = 'venue'
    page.state.value.form.description = '资料'.repeat(25000)
    page.scope.stop()
    const prior = stored()
    const other = open({ context: ['', 'notes', 'project', 'Q'] })
    assert.equal(other.pendingDraft.value, null)
    other.scope.stop()
    const next = open()
    assert.deepEqual(next.state.value, original())
    assert.equal(next.pendingDraft.value.changed, false)
    assert.equal(next.flushDraft(), true)
    next.state.value.form.description = '未决定是否覆盖'
    assert.equal(next.flushDraft(), false)
    assert.match(next.warning.value, /恢复或丢弃/)
    assert.equal(stored(), prior)
    assert.equal(next.restoreDraft(), true)
    assert.deepEqual(next.state.value, page.state.value)
    assert.equal(next.pendingDraft.value, null)
    assert.equal(next.savedAt.value, JSON.parse(prior).time)
    next.finishDraft()
    next.scope.stop()
    assert.equal(sessionStorage.length, 0)
  })
  it('protects the old copy on changed records and rejected field validation', () => {
    const page = open({ signature: 'rev1' })
    page.state.value.form.title = '待恢复'
    page.scope.stop()
    const prior = stored()
    const changed = open({ signature: 'rev2' })
    assert.equal(changed.pendingDraft.value.changed, true)
    assert.equal(changed.restoreDraft(), false)
    assert.deepEqual(changed.state.value, original())
    changed.scope.stop()
    const incompatible = open({
      signature: 'rev1',
      apply(data) {
        data.form.title = '应用失败'
        return false
      }
    })
    assert.equal(incompatible.restoreDraft(), false)
    assert.equal(incompatible.pendingDraft.value.data.form.title, '待恢复')
    assert.equal(stored(), prior)
    incompatible.state.value.form.title = '新草稿'
    assert.equal(incompatible.discardDraft(), true)
    assert.equal(incompatible.pendingDraft.value, null)
    assert.equal(JSON.parse(stored()).data.form.title, '新草稿')
  })
  it('keeps the prior successful write on quota errors and retries when storage is available', () => {
    const page = open()
    page.state.value.form.title = '旧版'
    assert.equal(page.flushDraft(), true)
    const prior = stored()
    const set = sessionStorage.setItem
    sessionStorage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    page.state.value.form.title = '新版'
    assert.equal(page.flushDraft(), false)
    assert.match(page.warning.value, /空间不足/)
    assert.equal(stored(), prior)
    sessionStorage.setItem = set
    assert.equal(page.flushDraft(), true)
    assert.equal(page.warning.value, '')
    assert.equal(JSON.parse(stored()).data.form.title, '新版')
  })
  it('discards an unedited pending draft without recreating it on exit', () => {
    const first = open()
    first.state.value.form.title = '旧内容'
    first.scope.stop()
    const next = open()
    assert.equal(next.discardDraft(), true)
    assert.equal(next.pendingDraft.value, null)
    assert.equal(next.flushDraft(), true)
    next.scope.stop()
    assert.equal(sessionStorage.length, 0)
  })
  it('does not overwrite a corrupted or unreadable slot', () => {
    const first = open()
    first.state.value.form.title = '测试'
    first.scope.stop()
    sessionStorage.setItem(sessionStorage.key(0), '{')
    const get = sessionStorage.getItem
    sessionStorage.getItem = () => {
      throw new Error('denied')
    }
    const page = open()
    assert.match(page.warning.value, /无法/)
    assert.equal(page.flushDraft(), true)
    page.state.value.form.title = '手动保留'
    assert.equal(page.flushDraft(), false)
    sessionStorage.getItem = get
    assert.equal(page.flushDraft(), false)
    assert.equal(stored(), '{')
  })
  it('retains drafts across refresh but clears them on logout or a new login, never on a late flush', () => {
    const page = open()
    page.state.value.form.title = '甲'
    page.flushDraft()
    assert.ok(sessionStorage.key(0).startsWith(LIBRARY_DRAFT_PREFIX))
    sessionStorage.setItem(COST_DRAFT_PREFIX + 'estimate', 'keep on refresh')
    sessionStorage.setItem('unrelated', 'keep')
    saveAuthData('rotated', 'renewed', 600, user, true)
    assert.equal(sessionStorage.length, 3)
    saveAuthData('other', 'new', 600, user)
    assert.equal(sessionStorage.length, 1)
    assert.equal(page.flushDraft(), false)
    const replacement = open()
    assert.equal(replacement.pendingDraft.value, null)
    replacement.state.value.form.title = '乙'
    assert.equal(replacement.flushDraft(), true)
    clearAuthData()
    replacement.scope.stop()
    assert.equal(sessionStorage.length, 1)
    assert.equal(sessionStorage.getItem('unrelated'), 'keep')
  })
  it('clears this tab on another tab’s session change and ignores routine token rotation', async () => {
    await import('../../src/utils/auth-constants.js?test-library-storage')
    const page = open()
    page.state.value.form.title = '其他页面'
    page.flushDraft()
    const notify = key => window.dispatchEvent(Object.assign(new Event('storage'), { key }))
    notify(STORAGE_KEYS.USER_INFO)
    assert.equal(sessionStorage.length, 1)
    localStorage.setItem(STORAGE_KEYS.SESSION, 'next')
    notify(STORAGE_KEYS.SESSION)
    page.scope.stop()
    assert.equal(sessionStorage.length, 0)
  })
})
