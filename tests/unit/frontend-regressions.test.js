import * as scenes from '../../src/utils/projectScenes.js'
import * as numbers from '../../src/utils/certificateNumbers.js'
import * as certificateSync from '../../src/utils/certificateSync.js'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { ref, shallowRef, computed, watch, reactive } from 'vue'
import { blankField, fieldError, fieldScopes } from '../../src/utils/extraFields.js'
import { stageError, stagesFor, withHistory } from '../../src/utils/stages.js'
import { playerTaskReturn } from '../../src/utils/playerTasks.js'
import { today, categories } from '../../src/utils/costs.js'
import * as libraryUtils from '../../src/utils/businessLibraries.js'
import { artCategories, resolveCategory } from '../../src/utils/artCategories.js'
import { createPinia, defineStore, setActivePinia } from 'pinia'

// Execute the production script bodies with real Vue/Pinia and isolated I/O.
const read = path => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const stripImports = source => source.replace(/^import .*$/mg, '').replace(/^export /mg, '')
const clone = value => JSON.parse(JSON.stringify(value))
const quietConsole = { error() {}, warn() {}, log() {} }

function fixture(initial = {}) {
  const state = {
    projects: [{ id: 'p1', name: 'Original project', type: 'exhibition' }],
    organizations: [{ id: 'o1', name: 'Original organization' }],
    players: [{ id: 'pl1', name: 'Original player', category: 'music' }],
    finances: [{ id: 'f1', type: 'income', amount: 100 }],
    knowledge: { guide: [{ id: 'k1', title: 'Original knowledge', type: 'guide' }] },
    certificates: [{ certNumber: 'C1', sessionId: 's1' }],
    certSettings: {},
    projectFieldDefaults: { fields: [] },
    organizationFieldDefaults: { fields: [] },
    playerFieldDefaults: { fields: [] },
    ...initial
  }
  const revisions = Object.fromEntries(Object.keys(state).map(key => [key, 1]))
  const pending = new Map()
  const service = {
    permissions: { knowledge: ['view', 'edit', 'delete'] },
    failLoad: false, failSave: false, loads: 0, saves: 0, writes: [], revisions,
    async load() {
      service.loads++
      if (service.failLoad) throw new Error('load unavailable')
    },
    getData: key => clone(state[key] ?? []),
    getRevision: key => revisions[key],
    supportsPlayerEdit: () => false,
    loadPlayerView: async () => null,
    setData(key, value, revision) {
      service.writes.push({ key, value: clone(value), revision })
      pending.set(key, { value: clone(value), revision })
    },
    async save() {
      if (service.failSave) throw new Error('save unavailable')
      for (const [key, item] of pending) {
        if (item.revision !== revisions[key]) throw new Error('revision conflict')
      }
      service.saves++
      for (const [key, item] of pending) {
        state[key] = item.value
        revisions[key]++
      }
      pending.clear()
      return { success: true, _revisions: { ...revisions } }
    }
  }
  return { service, state }
}

function loadStore(file, name, service) {
  const factory = new Function('defineStore', 'ref', 'shallowRef', 'computed', 'dataService', 'useAuditLogStore', 'get', 'console', 'libraryUtils', 'numbers', 'certificateSync',
    `${stripImports(read(`src/stores/${file}.js`))}\nreturn ${name};`)
  const get = async path => {
    if (path !== '/api/permissions/me') return {}
    if (service.failPermissions) throw new Error('permissions unavailable')
    return { success: true, permissions: service.permissions }
  }
  return factory(defineStore, ref, shallowRef, computed, service, () => ({ addLog: async () => {} }), get, quietConsole, libraryUtils, numbers, certificateSync)()
}

const storeCases = [
  ['organization', 'useOrganizationStore', 'organizations', 'loadOrganizations', 'addOrganization', { name: 'New organization' }],
  ['finance', 'useFinanceStore', 'finances', 'loadRecords', 'saveRecord', { amount: 5 }],
  ['project', 'useProjectStore', 'projects', 'loadProjects', 'saveProject', { name: 'New project' }],
  ['player', 'usePlayerStore', 'players', 'loadPlayers', 'savePlayer', { name: 'New player' }],
  ['knowledge', 'useLibraryStore', 'knowledge', 'loadItems', 'saveItem', { title: 'New record', type: 'lib_history' }],
  ['certificate', 'useCertificateStore', 'certificates', 'loadCertificates', 'saveCert', { certNumber: 'C2', sessionId: 's1' }]
]

describe('Frontend data-loss regressions', () => {
  for (const [file, name, key, loader, writer, payload] of storeCases) {
    it(`${file}: cold writes load existing records and keep them`, async () => {
      setActivePinia(createPinia())
      const { service, state } = fixture()
      const store = loadStore(file, name, service)
      await store[writer](clone(payload))
      assert.equal(service.loads, 1)
      assert.equal(store.loaded, true)
      assert.equal(service.writes[0].revision, 1)
      assert.equal((key === 'knowledge' ? state[key].lib_history : state[key]).length, 2)
    })

    it(`${file}: failed loads never submit or mutate a record`, async () => {
      setActivePinia(createPinia())
      const { service } = fixture()
      service.failLoad = true
      const store = loadStore(file, name, service)
      assert.equal(await store[loader](), false)
      const input = clone(payload)
      await assert.rejects(store[writer](input), /load unavailable/)
      assert.deepEqual(input, payload)
      assert.equal(store.loaded, false)
      assert.equal(service.writes.length, 0)
      assert.equal(service.saves, 0)
    })

    it(`${file}: a newer shared snapshot cannot refresh an old store's revision`, async () => {
      setActivePinia(createPinia())
      const { service } = fixture()
      const store = loadStore(file, name, service)
      await store[loader]()
      service.revisions[key] = 2
      await assert.rejects(store[writer](clone(payload)), /revision conflict/)
      assert.equal(service.writes[0].revision, 1)
      assert.equal(service.saves, 0)
    })
  }

  it('successful writes advance the store revision for subsequent saves', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const store = loadStore('project', 'useProjectStore', service)
    await store.saveProject({ id: 'p1', name: 'First edit' })
    await store.saveProject({ id: 'p1', name: 'Second edit' })
    assert.deepEqual(service.writes.map(write => write.revision), [1, 2])
  })

  it('moving a legacy record to another library preserves its ID and updated content', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await store.saveItem({ id: 'k1', type: 'lib_reviews', title: 'Edited', fields: { result: 'Useful' } })
    assert.deepEqual(state.knowledge.lib_history, [])
    assert.equal(state.knowledge.lib_reviews.length, 1)
    assert.equal(state.knowledge.lib_reviews[0].id, 'k1')
    assert.equal(state.knowledge.lib_reviews[0].title, 'Edited')
    assert.deepEqual(state.knowledge.lib_reviews[0].fields, { result: 'Useful' })
  })

  it('updating a missing library record reports an error without writing', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await assert.rejects(store.saveItem({ id: 'missing', type: 'lib_reviews', title: 'Edited' }))
    assert.equal(service.saves, 0)
  })

  it('rejects constant certificate templates before changing settings', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const store = loadStore('certificate', 'useCertificateStore', service)
    await store.loadCertificates()
    const before = clone(store.certSettings)
    await assert.rejects(store.updateTemplateSettings({ templates: { province: 'FIXED' } }), /流水号/)
    assert.deepEqual(clone(store.certSettings), before)
    assert.equal(service.saves, 0)
  })

  it('rejects a legacy constant template before synchronizing players', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture({ certSettings: { templates: { province: 'FIXED', national: 'Q{seq}' } } })
    const store = loadStore('certificate', 'useCertificateStore', service)
    await assert.rejects(store.syncFromPlayers([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], [], { assignNumbers: true }), /流水号/)
    assert.equal(service.saves, 0)
    assert.equal(state.certificates.length, 1)
  })

  it('generates unique certificate numbers and updates both section revisions', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture({ certificates: [], certSettings: { templates: { province: 'P{seq:4}', national: 'Q{seq}' } } })
    const store = loadStore('certificate', 'useCertificateStore', service)
    await store.syncFromPlayers([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], [], { assignNumbers: true })
    assert.deepEqual(state.certificates.map(item => item.certNumber), ['P0001', 'P0002'])
    await store.updateTemplateSettings({ templates: { province: 'P{seq:5}' } })
    assert.equal(service.writes.at(-1).revision, 2)
  })

  it('failed library record creation leaves no draft or assigned ID and can be retried', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await store.loadItems()
    const input = { type: 'lib_history', title: 'New item' }
    service.failSave = true
    await assert.rejects(store.saveItem(input), /save unavailable/)
    assert.equal(store.itemsByCategory('lib_history').length, 1)
    assert.equal(input.id, undefined)
    assert.equal(store.loaded, false)
    service.failSave = false
    await store.saveItem(input)
    assert.equal(state.knowledge.lib_history.length, 2)
    assert.equal(service.loads, 2)
  })

  it('failed library migration restores both buckets', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await store.loadItems()
    service.failSave = true
    await assert.rejects(store.saveItem({ id: 'k1', type: 'lib_reviews', title: 'Moved' }), /save unavailable/)
    assert.equal(store.itemsByCategory('lib_history')[0].title, 'Original knowledge')
    assert.deepEqual(store.itemsByCategory('lib_reviews'), [])
  })

  it('concurrent library changes serialize mutations and advance revisions', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await Promise.all([
      store.saveItem({ id: 'k1', title: 'Edited title' }),
      store.saveItem({ id: 'k1', description: 'Edited description' })
    ])
    assert.equal(state.knowledge.lib_history[0].title, 'Edited title')
    assert.equal(state.knowledge.lib_history[0].description, 'Edited description')
    assert.deepEqual(service.writes.map(item => item.revision), [1, 2])
  })

  it('queues definition changes, only reorders within a group, and saves an intentionally empty library list', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture({ knowledge: {} })
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await store.loadItems()
    const input = { name: '志愿者', group: '项目执行', icon: 'team', color: '#123456', desc: '', fields: [] }
    const created = await store.saveLibrary(input)
    assert.ok(!input.id && created.id.startsWith('lib_'))
    await Promise.all([
      store.moveLibrary(created.id, -1),
      store.saveLibrary({ id: created.id, name: '志愿者名单' }),
      store.loadItems()
    ])
    assert.deepEqual(store.libraries.map(lib => lib.id),
      ['lib_reviews', created.id, 'lib_contacts', 'lib_venues', 'lib_gear'])
    assert.equal(store.libraries[1].name, '志愿者名单')
    assert.deepEqual(state.knowledge.libraries.map(lib => lib.position), [0, 1, 2, 3, 4])
    await store.moveLibrary('lib_reviews', -1)
    await assert.rejects(store.saveLibrary({ ...input, name: '志愿者名单' }), /同名/)
    assert.equal(service.saves, 3)
    for (const lib of store.libraries) await store.deleteLibrary(lib.id)
    await store.loadItems()
    assert.deepEqual(state.knowledge, { libraries: [] })
    assert.deepEqual(store.libraries, [])
  })

  it('keeps existing answers through a field rename and refuses to delete a nonempty library', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture({ knowledge: {} })
    const store = loadStore('knowledge', 'useLibraryStore', service)
    const input = { type: 'lib_gear', title: '相机', fields: { quantity: '3' } }
    const record = await store.saveItem(input)
    const gear = clone(store.libraries.find(lib => lib.id === input.type))
    gear.fields.find(f => f.key === 'quantity').label = '可用数量'
    await store.saveLibrary(gear)
    await store.saveItem({ id: record.id, fields: { location: '库房' } })
    await assert.rejects(store.deleteLibrary(input.type), /库内资料/)
    assert.deepEqual(store.getItemById(record.id).fields, { quantity: '3', location: '库房' })
    assert.equal(store.getItemById(record.id).createdAt, record.createdAt)
    service.failSave = true
    await assert.rejects(store.deleteItem(record.id), /save unavailable/)
    assert.equal(store.getItemById(record.id).title, '相机')
    service.failSave = false
    await store.deleteItem(record.id)
    await store.deleteLibrary(input.type)
    assert.equal(store.getItemById(record.id), null)
    assert.equal(state.knowledge.lib_gear, undefined)
  })

  it('closes write access when permissions are unavailable and clears stale permissions on reload', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    service.permissions = { knowledge: ['view', 'edit'], finances: ['view'], projects: ['view'] }
    await store.loadItems()
    assert.ok(store.canEdit && !store.canDelete && store.canViewCosts && store.canLink('projects'))
    await assert.rejects(store.deleteLibrary('lib_reviews'), /权限/)
    await assert.rejects(store.deleteItem('k1'), /权限/)
    service.failPermissions = true
    assert.ok(await store.loadItems())
    assert.equal(store.getAllFlat().length, 1)
    assert.ok(!store.canEdit && !store.canDelete && !store.canViewCosts && !store.canLink('projects'))
    await assert.rejects(store.saveItem({ id: 'k1', title: 'forbidden' }), /权限/)
    assert.equal(service.saves, 0)
  })

  it('keeps only the finance directory when access to the library section is withdrawn', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture()
    const store = loadStore('knowledge', 'useLibraryStore', service)
    await store.loadItems()
    assert.equal(store.getAllFlat().length, 1)
    delete state.knowledge
    delete service.revisions.knowledge
    service.permissions = { finances: ['view'] }
    assert.ok(await store.loadItems())
    assert.ok(store.canViewCosts && !store.canEdit)
    assert.deepEqual(store.libraries, [])
    assert.deepEqual(store.getAllFlat(), [])
  })

  it('failed certificate import restores certificates, settings and active session before retry', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture()
    const certificate = loadStore('certificate', 'useCertificateStore', service)
    await certificate.loadCertificates()
    const before = clone({ certificates: certificate.certificates, settings: certificate.certSettings, active: certificate.activeSessionId })
    service.failSave = true
    await assert.rejects(certificate.importCertificates([{ certNumber: 'C2' }], { fileName: 'test' }), /save unavailable/)
    assert.deepEqual(clone({ certificates: certificate.certificates, settings: certificate.certSettings, active: certificate.activeSessionId }), before)
    assert.equal(certificate.lastImport, null)
    service.failSave = false
    await certificate.importCertificates([{ certNumber: 'C2' }], { fileName: 'test' })
    assert.equal(state.certificates.length, 2)
    assert.equal(Object.keys(state.certSettings.sessionMeta).length, 1)
    assert.equal(certificate.lastImport.count, 1)
  })

  it('failed certificate synchronization restores existing identities and does not consume numbers', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture({
      certificates: [{ certNumber: 'P0001', sessionId: 's1', playerId: 'a', projectId: 'p1', playerName: 'Original', certRound: 'province' }],
      certSettings: { templates: { province: 'P{seq:4}', national: 'Q{seq}' } }
    })
    const certificate = loadStore('certificate', 'useCertificateStore', service)
    await certificate.loadCertificates()
    const players = [{ id: 'a', name: 'Edited', projectId: 'p1' }, { id: 'b', name: 'New player' }]
    service.failSave = true
    await assert.rejects(certificate.syncFromPlayers(players, [], { assignNumbers: true, certRound: 'province' }), /save unavailable/)
    assert.equal(certificate.certificates.length, 1)
    assert.equal(certificate.certificates[0].playerName, 'Original')
    assert.deepEqual(certificate.certSettings.sessionMeta, {})
    service.failSave = false
    await certificate.syncFromPlayers(players, [], { assignNumbers: true, certRound: 'province' })
    assert.deepEqual(state.certificates.map(item => item.certNumber), ['P0001', 'P0002'])
    assert.equal(state.certificates[0].playerName, 'Edited')
  })

  it('failed certificate session deletion restores both persisted sections', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const certificate = loadStore('certificate', 'useCertificateStore', service)
    await certificate.loadCertificates()
    const before = clone({ certificates: certificate.certificates, settings: certificate.certSettings })
    service.failSave = true
    await assert.rejects(certificate.deleteSession('s1'), /save unavailable/)
    assert.deepEqual(clone({ certificates: certificate.certificates, settings: certificate.certSettings }), before)
    assert.equal(certificate.activeSessionId, 's1')
  })

  it('certificate concurrent edits serialize and a queued reload sees the committed values', async () => {
    setActivePinia(createPinia())
    const { service, state } = fixture()
    const certificate = loadStore('certificate', 'useCertificateStore', service)
    await Promise.all([
      certificate.updateCert('C1', { playerName: 'Edited' }, 's1'),
      certificate.updateCert('C1', { award: 'Gold' }, 's1'),
      certificate.loadCertificates()
    ])
    assert.equal(state.certificates[0].playerName, 'Edited')
    assert.equal(state.certificates[0].award, 'Gold')
    assert.equal(certificate.certificates[0].award, 'Gold')
    assert.deepEqual(service.writes.map(item => item.revision), [1, 2])
  })
})

function loadForm(file, stores, params = {}, query = {}) {
  let mounted
  const messages = []
  const toast = { success() {}, warning() {}, error: message => messages.push(message) }
  const env = {
    ...scenes, ref, computed, watch, useExtraFields: stores.useExtraFields, dataService: stores.dataService, stageError, stagesFor, withHistory,
    onMounted: fn => { mounted = fn },
    useRouter: () => ({ push: stores.push || (() => {}), options: {history: {state: {}}} }),
    useConfirmDialog: () => ({ confirm: stores.confirm || (() => assert.fail('unexpected confirmation')) }),
    today, categories, artCategories, resolveCategory, getAuthSession: () => 'test-session',
    playerTaskReturn, useRoute: () => ({ params, query }),
    useUserStore: () => ({ can: () => true, loadPermissions: async () => {} }),
    useProjectStore: () => stores.project,
    usePlayerStore: () => stores.player,
    useOrganizationStore: () => stores.organization,
    useFinanceStore: () => stores.finance,
    useToast: () => toast, useMessage: () => toast,
    required() {}, phone() {}, idCard() {}, positiveNumber() {},
    validate: () => ({ valid: true }), console: quietConsole
  }
  const source = read(`src/views/${file}FormView.vue`).match(/<script setup>([\s\S]*?)<\/script>/)[1]
  const form = new Function(...Object.keys(env), `${stripImports(source)}\nreturn {formData, formReady, handleSave};`)(...Object.values(env))
  return { ...form, mount: () => mounted(), messages }
}

function formStores(service) {
  const stores = Object.fromEntries(storeCases.slice(0, 4).map(([file, name]) => [file, loadStore(file, name, service)]))
  const factory = new Function('reactive', 'dataService', 'blankField', 'fieldError', 'fieldScopes',
    stripImports(read('src/composables/useExtraFields.js')) + '\nreturn useExtraFields')
  stores.useExtraFields = factory(reactive, service, blankField, fieldError, fieldScopes)
  stores.dataService = service
  return stores
}

describe('Production form regressions', () => {
  it('edits the original player using compact choices without loading or comparing against another roster', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const original = { id: 'a', category: '  Hip   Hop ', name: '同名选手', note: '旧记录' }
    service.loadPlayerView = async (choices, id) => {
      assert.ok(choices)
      assert.equal(id, 'a')
      return { projects: [], organizations: [], artCategories: ['Hip Hop'], player: original }
    }
    service.supportsPlayerCreate = () => true
    const edited = []
    service.savePlayerEdit = async (before, changes) => {
      edited.push({ before, changes })
      return { ...before, ...changes }
    }
    const stores = formStores(service)
    const query = { project: 'p', missingOrg: '1', origin: 'desk', category: '报名' }
    const navigation = []
    stores.push = target => navigation.push(target)
    const form = loadForm('Player', stores, { id: 'a' }, query)
    await form.mount()
    assert.ok(form.formReady.value)
    assert.equal(stores.player.loaded, false)
    stores.player.players = [{ ...original, note: '另一页已刷新' }]
    form.formData.value.name = '修改姓名'
    await form.handleSave()
    assert.deepEqual(form.messages, [])
    assert.deepEqual(navigation, [{ path: '/players', query }])
    assert.equal(edited.length, 1)
    assert.deepEqual(edited[0].before, original)
    assert.equal(edited[0].changes.category, original.category)
    assert.equal(edited[0].changes.name, '修改姓名')
    assert.equal(service.saves, 0)
    await assert.rejects(stores.player.savePlayer({ name: '缺少编号' }, undefined, original), /编号/)
    assert.equal(edited.length, 1)
  })

  it('cancelling a scheduled player change keeps the draft and only confirmation leads to the original entry', async () => {
    setActivePinia(createPinia())
    const { service } = fixture()
    const player = { id: 'a', projectId: 'p', stage: '国赛', name: '选手', category: '美术' }
    const entry = { ...player, id: 'entry-11', position: 11, projectName: '活动' }
    service.loadPlayerView = async () => ({ projects: [], organizations: [], player, scheduledEntries: [entry] })
    service.supportsPlayerCreate = () => true
    const writes = []
    service.savePlayerEdit = async (before, changes) => {
      writes.push(changes)
      return { ...before, ...changes }
    }
    const routes = []
    const prompts = []
    const stores = formStores(service)
    stores.push = target => routes.push(target)
    stores.confirm = async options => prompts.push(options) === 2
    const form = loadForm('Player', stores, { id: 'a' })
    await form.mount()
    form.formData.value.category = '音乐'
    await form.handleSave()
    assert.equal(writes.length, 0)
    assert.equal(routes.length, 0)
    assert.match(prompts[0].message, /国赛.*011/)
    assert.equal(form.formData.value.category, '音乐')
    await form.handleSave()
    assert.equal(writes.length, 1)
    assert.equal(writes[0].category, '音乐')
    assert.deepEqual(routes, [{ path: '/events', query: { project: 'p', stage: '国赛', review: 'entry-11' } }])
  })

  it('does not convert a missing or mismatched player edit to a creation', async () => {
    for (const player of [undefined, { id: 'another', name: '同名' }]) {
      setActivePinia(createPinia())
      const { service } = fixture()
      service.loadPlayerView = async () => ({ projects: [], organizations: [], canCreate: true, player })
      const form = loadForm('Player', formStores(service), { id: 'missing' })
      await form.mount()
      assert.ok(!form.formReady.value)
      await form.handleSave()
      assert.equal(service.saves, 0)
      assert.equal(form.messages.length, 1)
    }
  })

  for (const [formName, storeName, key, id] of [['Project', 'project', 'projects', 'p1'], ['Player', 'player', 'players', 'pl1']]) {
    it(`${formName}: direct edit waits for load and updates the original ID`, async () => {
      setActivePinia(createPinia())
      const { service, state } = fixture()
      const form = loadForm(formName, formStores(service), { id })
      assert.equal(form.formReady.value, false)
      await form.mount()
      assert.equal(form.formData.value.id, id)
      assert.equal(form.formReady.value, true)
      form.formData.value.name = 'Edited'
      await form.handleSave()
      assert.equal(state[key].length, 1)
      assert.equal(state[key][0].id, id)
      assert.equal(state[key][0].name, 'Edited')
      assert.deepEqual(form.messages, [])
    })
  }

  for (const [formName, key] of [['Organization', 'organizations'], ['Finance', 'finances']]) {
    it(`${formName}: direct new form preserves existing data`, async () => {
      setActivePinia(createPinia())
      const { service, state } = fixture()
      const form = loadForm(formName, formStores(service))
      await form.mount()
      if (formName === 'Finance') {
        await form.handleSave()
        assert.equal(service.saves, 0)
        Object.assign(form.formData.value, { category: '培训收入', amount: 120 })
      } else form.formData.value.name = 'New'
      await form.handleSave()
      assert.equal(state[key].length, 2)
      if (formName === 'Finance') assert.equal(state[key][1].title, '培训收入')
      assert.deepEqual(form.messages, [])
    })

    it(`${formName}: load failure is visible and save stays disabled`, async () => {
      setActivePinia(createPinia())
      const { service } = fixture()
      service.failLoad = true
      const form = loadForm(formName, formStores(service))
      await form.mount()
      assert.equal(form.formReady.value, false)
      assert.equal(form.messages.length, 1)
      await form.handleSave()
      assert.equal(service.saves, 0)
    })
  }
})
