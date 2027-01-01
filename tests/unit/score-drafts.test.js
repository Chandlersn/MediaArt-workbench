import assert from 'node:assert/strict'
import { effectScope, nextTick, reactive } from 'vue'
import { clearAuthData, saveAuthData, STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { useScoreDraft } from '../../src/composables/useScoreDraft.js'

function storage() {
  const items = new Map()
  return {
    get length() { return items.size },
    getItem: key => items.get(key) ?? null,
    key: i => Array.from(items.keys())[i] ?? null,
    removeItem: key => items.delete(key),
    setItem: (key, text) => items.set(key, text)
  }
}

describe('现场记分草稿', () => {
  const globals = ['localStorage', 'sessionStorage', 'window']
  let previous, scopes
  beforeEach(() => {
    previous = Object.getOwnPropertyDescriptors(globalThis)
    scopes = []
    for (const key of globals) Object.defineProperty(globalThis, key,
      { value: key === 'window' ? new EventTarget() : storage(), configurable: true })
    saveAuthData('token', 'refresh', 3600, { id: 'judge', username: 'judge', role: 'editor' })
  })
  afterEach(() => {
    for (const scope of scopes) scope.stop()
    for (const key of globals) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key])
      else delete globalThis[key]
    }
  })
  function open(run = {}, version = 'v1') {
    const scope = effectScope()
    scopes.push(scope)
    const props = reactive({
      editable: true, versions: { a: version, b: 'v2' },
      run: { id: 'run', projectId: 'project', stage: '初赛', ...run },
      rows: [{ id: 'a', number: '001', playerId: 's1', name: '示例姓名', attendance: 'present', score: 9300 },
        { id: 'b', number: '002', playerId: 's2', attendance: 'present', score: null }]
    })
    return { scope, props, ...scope.run(() => useScoreDraft(props)) }
  }

  it('区分清空和 0 分，按账号、项目与场次隔离，草稿不含姓名', async () => {
    const panel = open()
    panel.setScore(panel.props.rows[0], '')
    panel.setScore(panel.props.rows[1], '0')
    await nextTick()
    panel.scope.stop()
    assert.equal(sessionStorage.length, 1)
    assert.doesNotMatch(sessionStorage.getItem(sessionStorage.key(0)), /示例姓名/)
    for (const run of [{ id: 'different' }, { stage: '决赛' }, { projectId: 'different' }]) {
      assert.equal(open(run).pending.value, null)
    }
    const same = open()
    assert.equal(same.pending.value.length, 2)
    assert.equal(same.drafts.size, 0)
    same.restore()
    assert.equal(same.drafts.get('a').text, '')
    assert.equal(same.drafts.get('b').text, '0')
    assert.equal(same.conflicts.value.size, 0)
    localStorage.setItem(STORAGE_KEYS.SESSION, 'other-session')
    assert.equal(open().pending.value, null)
    clearAuthData()
    same.scope.stop()
    assert.equal(sessionStorage.length, 0)
  })

  it('刷新后仅冲突行需确认，报名换人或已晋级后禁用原分数', async () => {
    const panel = open()
    panel.setScore(panel.props.rows[0], '85')
    panel.setScore(panel.props.rows[1], 'invalid')
    assert.equal(panel.invalid.value[0].number, '002')
    panel.scope.stop()
    const updated = open({}, 'changed')
    updated.restore()
    const conflict = updated.conflicts.value.get('a')
    assert.equal(updated.conflicts.value.size, 1)
    assert.equal(conflict.usable, true)
    assert.equal(conflict.draft.score, 9300)
    conflict.row.advancedTo = '决赛'
    assert.equal(updated.conflicts.value.get('a').usable, false)
    conflict.row.advancedTo = ''
    conflict.row.playerId = 's3'
    assert.equal(updated.conflicts.value.get('a').usable, false)
    conflict.row.playerId = 's1'
    updated.setScore(conflict.row, conflict.draft.text)
    assert.equal(updated.conflicts.value.size, 0)
    updated.discard()
    await nextTick()
    assert.equal(sessionStorage.length, 0)
  })

  it('标签页空间不足时保留内存中的草稿并提示保存', async () => {
    sessionStorage.setItem = () => { throw new Error('quota') }
    const panel = open()
    panel.setScore(panel.props.rows[0], '92.5')
    await nextTick()
    assert.equal(panel.retained.value, false)
    assert.match(panel.warning.value, /无法暂存/)
    assert.equal(panel.drafts.get('a').text, '92.5')
  })
})
