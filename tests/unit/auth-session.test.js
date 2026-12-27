import assert from 'node:assert/strict'
import { login, logout, refreshToken } from '../../src/services/auth.js'
import { getAccessToken, getAuthSession, saveAuthData } from '../../src/utils/auth-constants.js'
import { useConfirmDialog, cancelSessionDialogs } from '../../src/composables/useConfirmDialog.js'

describe('Session changes while work is pending', () => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const originalFetch = globalThis.fetch
  let finish
  function signIn(id) {
    saveAuthData(id, id + '-refresh', 600, { id, username: id })
  }

  beforeEach(() => {
    const values = new Map()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        setItem: (key, value) => values.set(key, value),
        getItem: key => values.get(key) ?? null,
        removeItem: key => values.delete(key)
      }
    })
    globalThis.fetch = () => new Promise(resolve => {
      finish = result => resolve({ json: async () => result })
    })
    signIn('A')
  })
  afterEach(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage)
    else delete globalThis.localStorage
    globalThis.fetch = originalFetch
  })

  for (const success of [true, false]) {
    it('ignores a late refresh response after switching accounts, success=' + success, async () => {
      const pending = refreshToken()
      signIn('B')
      finish({ success, access_token: 'old', refresh_token: 'invalid' })
      await assert.rejects(pending, /登录状态已改变/)
      assert.equal(getAccessToken(), 'B')
    })
  }

  it('preserves the session on refresh and replaces it on login', async () => {
    const first = getAuthSession()
    const pending = refreshToken()
    finish({ success: true, access_token: 'updated', refresh_token: 'new' })
    await pending
    assert.equal(getAuthSession(), first)
    const next = login('A', 'test')
    finish({ success: true, user: { id: 'A', username: 'A' }, access_token: 'new', refresh_token: 'r' })
    await next
    assert.notEqual(getAuthSession(), first)
  })

  it('does not clear the replacement account when a logout completes', async () => {
    const pending = logout()
    assert.equal(getAccessToken(), null)
    signIn('B')
    finish({})
    await pending
    assert.equal(getAccessToken(), 'B')
  })

  it('cancels every pending confirmation and prompt on session reset', async () => {
    const { dialogs, confirm, prompt, alert } = useConfirmDialog()
    const pending = [confirm({}), prompt({}), alert({})]
    cancelSessionDialogs()
    assert.deepEqual(await Promise.all(pending), [false, null, false])
    assert.equal(dialogs.value.length, 0)
  })
})
