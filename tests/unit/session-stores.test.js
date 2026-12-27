import assert from 'node:assert/strict'
import { createApp, ref } from 'vue'
import { createPinia, defineStore, disposePinia, setActivePinia } from 'pinia'
import { clearSessionStores, trackSessionStore } from '../../src/stores/session.js'

// A setup store keeps its revision outside the serializable Pinia state.
const useLedger = defineStore('ledger', () => {
  const rows = ref([])
  const loaded = ref(false)
  let revision = null
  function receive(records, version) {
    rows.value = records
    loaded.value = true
    revision = version
  }
  return { rows, loaded, receive, version: () => revision }
})

const useAccount = defineStore('account', {
  state: () => ({ role: '', permissions: [] })
})

describe('Pinia account changes', () => {
  let pinia
  beforeEach(() => {
    pinia = createPinia()
    pinia.use(trackSessionStore)
    createApp({}).use(pinia)
  })

  afterEach(() => {
    clearSessionStores(pinia)
    disposePinia(pinia)
    setActivePinia(undefined)
  })

  it('recreates stores without the previous records, revision or permissions', () => {
    const ledger = useLedger(pinia)
    const account = useAccount(pinia)
    ledger.receive([{ id: 'private' }], 'v1')
    account.role = 'admin'
    account.permissions.push('edit')
    assert.equal(useLedger(pinia), ledger)
    assert.equal(ledger.version(), 'v1')

    clearSessionStores(pinia)
    assert.deepEqual(Object.keys(pinia.state.value), [])
    const nextLedger = useLedger(pinia)
    const nextAccount = useAccount(pinia)
    assert.notEqual(nextLedger, ledger)
    assert.notEqual(nextAccount, account)
    assert.deepEqual(nextLedger.rows, [])
    assert.equal(nextLedger.loaded, false)
    assert.equal(nextLedger.version(), null)
    assert.equal(nextAccount.role, '')
    assert.deepEqual(nextAccount.permissions, [])
  })

  it('isolates late results and tracks replacement stores across repeated sign-outs', async () => {
    const previous = useLedger(pinia)
    const lateResult = Promise.resolve().then(() => previous.receive([{ id: 'old' }], 'old'))
    clearSessionStores(pinia)
    clearSessionStores(pinia)
    const current = useLedger(pinia)
    current.receive([{ id: 'new' }], 'new')
    await lateResult
    assert.deepEqual(pinia.state.value.ledger.rows, [{ id: 'new' }])
    assert.equal(current.version(), 'new')

    clearSessionStores(pinia)
    assert.notEqual(useLedger(pinia), current)
    assert.equal(useLedger(pinia).loaded, false)
  })
})
