import { inspectBatch, preparePlayers } from '../../src/utils/importTemplates.js'
import { getAuthSession } from '../../src/utils/auth-constants.js'
import { submitBatch } from '../../src/services/importTemplates.js'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { ref, computed, reactive, watch, shallowRef, toRaw } from 'vue'
import { defineStore, createPinia, setActivePinia } from 'pinia'
import { stageError, stagesFor, withHistory, nextStage } from '../../src/utils/stages.js'
import { artCategories, categoryKey, cleanCategory } from '../../src/utils/artCategories.js'

const read = path => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const strip = text => text.replace(/^import .*$/mg, '').replace(/^export /mg, '')
const clone = value => JSON.parse(JSON.stringify(value))
const quietConsole = { error() {}, warn() {} }

function materialsWorkflow(playerOverrides = {}) {
  setActivePinia(createPinia())
  const player = { id: 'p1', name: 'Player', stage: 'Final', orgId: 'org1', ...playerOverrides }
  const state = {
    players: [player], config: { stageMaterials: { Final: ['ID'] } },
    materialTypes: [{ name: 'ID' }],
    _revisions: { players: 'p1', config: 'c1', materialTypes: 'm1' }
  }
  const io = { materials: [], scanFails: false, scanCalls: 0, batches: [], loads: 0,
    loadGate: null, requests: [], loadStarted: null }
  const get = async url => {
    if (url.split('?')[0] === '/api/data/load') {
      if (url.includes('&view=')) return io.roster ?? { data: clone(state) }
      io.loads++
      io.loadStarted?.()
      if (io.loadGate) await io.loadGate
      return { success: true, data: clone(state) }
    }
    if (url.startsWith('/api/scan-player-files?')) {
      io.scanCalls++
      if (io.scanFails) throw new Error('scan unavailable')
      return { success: true, materials: clone(io.materials) }
    }
    throw new Error(`unexpected GET ${url}`)
  }
  const post = async (url, { names }) => {
    if (url !== '/api/scan-player-files') throw new Error(`unexpected POST ${url}`)
    io.batches.push(names)
    if (io.scanFails) throw new Error('scan unavailable')
    if (io.batchScan) return io.batchScan(names)
    return { success: true, results: names.map(() => ({ success: true, materials: clone(io.materials) })) }
  }
  const dataService = new Function('get', 'post', `${strip(read('src/services/dataService.js'))}
    return {load,loadPlayerView,getData,getRevision,setData,save,isLoaded,supportsPlayerEdit,savePlayerEdit};`)(get, async () => { throw new Error('unexpected data write') })
  const module = new Function('defineStore', 'ref', 'dataService', 'useAuditLogStore', 'get', 'post', 'console',
    `${strip(read('src/stores/player.js'))}\nreturn {usePlayerStore,resolvePlayerMaterialStatus};`)(
    defineStore, ref, dataService, () => ({ addLog: async () => {} }), get, post, quietConsole)
  const store = module.usePlayerStore()
  return { state, io, dataService, store, resolve: module.resolvePlayerMaterialStatus }
}

function listView({ store, dataService }) {
  let mount
  let unmount
  const env = {
    ref, computed, watch, shallowRef, toRaw, dataService, useRoute: () => ({ query: {} }),
    artCategories, categoryKey, cleanCategory,
    usePlayerStore: () => store, useToast: () => ({ error: assert.fail }), useConfirmDialog: () => ({}),
    onMounted: fn => { mount = fn }, onBeforeUnmount: fn => { unmount = fn }
  }
  const script = read('src/views/PlayersView.vue').match(/<script setup>([\s\S]*?)<\/script>/)[1]
  const view = new Function(...Object.keys(env), `${strip(script)}
    return {allPlayers,filteredPlayers,searchKeyword,filterCategory,missingMaterialsTotal,getOrgName,getProjectName};`)(...Object.values(env))
  return { ...view, mount, unmount }
}

function detailView(workflow) {
  const { store, dataService, io } = workflow
  let mount
  const messages = { success: [], error: [] }
  const env = {
    ref, computed, reactive, watch, stageError, stagesFor, withHistory, nextStage,
    onMounted: fn => { mount = fn }, onActivated() {},
    useRoute: () => ({ params: { id: 'p1' } }), useRouter: () => ({ push() {} }),
    usePlayerStore: () => store,
    useUserStore: () => ({ loadPermissions: async () => {}, can: () => false }),
    useProjectStore: () => ({ loadProjects: async () => {}, getProjectById: () => null }),
    useOrganizationStore: () => ({ loadOrganizations: async () => {}, getOrgById: () => null }),
    useToast: () => ({ success: text => messages.success.push(text), error: text => messages.error.push(text), warning() {} }),
    useConfirmDialog: () => ({ confirm: async () => true }), dataService,
    FormData: class {
      constructor() { this.values = new Map() }
      append(key, value) { this.values.set(key, value) }
      get(key) { return this.values.get(key) }
    },
    fetchWithAuth: async (url, options) => {
      if (url === '/api/upload') {
        io.requests.push({ url, type: options.body.get('materialType'), playerName: options.body.get('playerName') })
        io.materials = [{ type: options.body.get('materialType'), file_name: 'id.pdf', name: 'id.pdf', upload_date: '2026-10-05', stage: options.body.get('stage') || '' }]
      } else if (url === '/api/delete-player-material') {
        io.requests.push({ url, ...JSON.parse(options.body) })
        io.materials = []
      } else throw new Error(`unexpected request ${url}`)
      return { json: async () => ({ success: true }) }
    },
    getBlob: async () => {}, console: quietConsole
  }
  const script = read('src/views/PlayerDetailView.vue').match(/<script setup>([\s\S]*?)<\/script>/)[1]
  const view = new Function(...Object.keys(env), `${strip(script)}
    return {player,missingMaterials,materialType,selectedFile,uploadMaterial,deleteMaterial,detailLoading,loadPlayerMaterials};`)(...Object.values(env))
  return { ...view, mount: () => mount(), messages }
}

describe('Player material workflow', () => {
  it('exact upload classification satisfies a required form without treating its archive category as equivalent', () => {
    const { resolve } = materialsWorkflow()
    const player = { stage: '初赛' }
    const config = { 初赛: ['报名表'] }
    const coarse = resolve(player, config, [], { success: true, materials: [
      { type: '个人信息', file_name: '选手_初赛__扫描件.pdf', stage: '初赛' }
    ] })
    assert.deepEqual(coarse.missingTypes, ['报名表'])
    const exact = resolve(player, config, [], { success: true, materials: [
      { type: '报名表', file_name: '选手_初赛__扫描件.pdf', stage: '初赛' }
    ] })
    assert.deepEqual(exact.missingTypes, [])
  })

  it('filters archived copies by owner while retaining legacy documents', () => {
    const { resolve } = materialsWorkflow()
    const s = resolve({ id: 'a', stage: '初赛' }, { 初赛: ['照片', '报名表', '伴奏'] }, [],
      { success: true, materials: [{ type: '照片', playerId: 'b' }, { type: '报名表', playerId: 'a' }, { type: '伴奏' }] })
    assert.deepEqual(s.missingTypes, ['照片'])
  })

  it('scan materials use only the current stage or common files and respect organization-specific requirements', () => {
    const { resolve } = materialsWorkflow()
    const result = resolve({ stage: 'Final', orgId: 'org1' }, { Final: ['ID', 'Video', 'Common', 'OtherOrg'] },
      [{ name: 'OtherOrg', orgId: 'org2' }], { success: true, materials: [
        { type: 'ID', stage: 'Initial' }, { type: 'Video', stage: 'Final' }, { type: 'Common' }
      ] })
    assert.deepEqual(result.missingTypes, ['ID'])
    assert.deepEqual(result.requiredTypes, ['ID', 'Video', 'Common'])
  })

  it('a successful empty scan is authoritative even when history claims a document exists', () => {
    const { resolve } = materialsWorkflow()
    const result = resolve({ stage: 'Final', history: [{ stage: 'Final', materials: [{ type: 'ID' }] }] },
      { Final: ['ID'] }, [], { success: true, materials: [], message: 'directory does not exist' })
    assert.equal(result.scanned, true)
    assert.deepEqual(result.materials, [])
    assert.deepEqual(result.missingTypes, ['ID'])
  })

  it('failed scans fall back to history while excluding explicitly different stages', () => {
    const { resolve } = materialsWorkflow()
    const result = resolve({ stage: 'Final', history: [{ stage: 'Final', materials: [{ type: 'ID' }, { type: 'Video', stage: 'Initial' }] }] },
      { Final: ['ID', 'Video'] }, [], { success: false })
    assert.equal(result.scanned, false)
    assert.deepEqual(result.missingTypes, ['Video'])
    assert.equal(result.materials[0].stage, 'Final')
  })

  it('store reminders consume materials arrays and a reload invalidates the five-second cache', async () => {
    const { store, io } = materialsWorkflow()
    io.materials = [{ type: 'ID', file_name: 'id.pdf', stage: 'Final' }]
    assert.equal(await store.getMissingMaterialsCount(), 0)
    io.materials = []
    await store.loadPlayers()
    assert.equal(await store.getMissingMaterialsCount(), 1)
    assert.equal(io.scanCalls, 2)
  })

  it('scan transport failure uses historical materials without claiming an authoritative empty result', async () => {
    const { store, io } = materialsWorkflow({ history: [{ stage: 'Final', materials: [{ type: 'ID', name: 'historical.pdf' }] }] })
    io.scanFails = true
    assert.equal(await store.getMissingMaterialsCount(), 0)
    assert.equal(store.players[0].materials[0].name, 'historical.pdf')
  })

  it('the list and reminder paths share scan results rather than separate historical algorithms', async () => {
    const workflow = materialsWorkflow({ history: [{ stage: 'Final', materials: [{ type: 'ID' }] }] })
    const view = listView(workflow)
    await view.mount()
    const list = view.allPlayers.value
    assert.equal(view.missingMaterialsTotal.value, 1)
    assert.equal(list[0].missingCount, 1)
    assert.deepEqual(list[0].materials, [])
    assert.equal(await workflow.store.getMissingMaterialsCount(), 1)
  })

  it('loads one snapshot, scans only distinct required names and keeps stable order during search', async () => {
    const workflow = materialsWorkflow()
    const { io, state, store } = workflow
    state.config.stageMaterials.Initial = ['Video']
    state.materialTypes = [{ name: 'ID', orgId: 'o1' }, { name: 'ID', orgId: 'o2' }]
    state.organizations = [{ id: 'o1', name: '机构' }]
    state.projects = [{ id: 1, name: '项目' }]
    const common = { category: '音乐', stage: 'Final', orgId: 'o1', projectId: '1' }
    state.players = [
      { ...common, id: 'a', name: 'Alex' },
      { ...common, id: 'b', name: 'Bo' },
      { ...common, id: 'c', name: 'Alex', stage: 'Initial' },
      { ...common, id: 'd', name: 'Other', orgId: 'o2', category: '舞蹈', missingCount: 7 },
      { ...common, id: 'e', name: 'NoStage', stage: 'undefined' }
    ]
    io.batchScan = () => ({ success: true, results: [
      { success: true, materials: [{ type: 'ID' }] }, { success: false }
    ] })
    const view = listView(workflow)
    await view.mount()
    assert.equal(io.loads, 1)
    assert.equal(io.scanCalls, 0)
    assert.deepEqual(io.batches, [['Alex', 'Bo']])
    assert.equal(view.missingMaterialsTotal.value, 2)
    const ids = () => view.filteredPlayers.value.map(p => p.id)
    assert.deepEqual(ids(), ['b', 'c', 'a', 'd', 'e'])
    assert.equal(view.allPlayers.value[3].missingCount, 0)
    assert.equal(view.getOrgName(view.allPlayers.value[0]), '机构')
    assert.equal(view.getProjectName(view.allPlayers.value[0]), '项目')
    view.searchKeyword.value = 'AL'
    assert.deepEqual(ids(), ['c', 'a'])
    view.filterCategory.value = '舞蹈'
    assert.deepEqual(ids(), [])
    view.searchKeyword.value = ''
    assert.deepEqual(ids(), ['d'])
    assert.deepEqual(clone(store.players), state.players)
  })

  it('scans the compact roster without loading a writable snapshot or copying fields into it', async () => {
    const workflow = materialsWorkflow()
    const { io, dataService } = workflow
    io.roster = { success: true, view: 'roster', playerDelete: true, data: {
      projects: [], organizations: [], stageMaterials: { Final: ['ID'] }, materialTypes: [],
      players: [{ id: 'a', name: 'Alex', stage: 'Final', rowVersion: 'v1' }]
    } }
    const view = listView(workflow)
    await view.mount()
    assert.equal(io.loads, 0)
    assert.equal(io.scanCalls, 1)
    assert.equal(view.missingMaterialsTotal.value, 1)
    assert.equal(dataService.isLoaded('players'), false)
    assert.equal(dataService.getRevision('players'), undefined)
  })

  it('limits request size, reads rules once per pass and stops scanning after navigation', async () => {
    const workflow = materialsWorkflow()
    const { state, io, dataService } = workflow
    state.players = Array.from({ length: 1002 }, (_, id) => ({ id, name: `选手${id}`, stage: 'Final' }))
    const reads = []
    const getData = dataService.getData
    dataService.getData = key => { reads.push(key); return getData(key) }
    const view = listView(workflow)
    await view.mount()
    assert.deepEqual(io.batches.map(names => names.length), [500, 500, 2])
    assert.equal(io.scanCalls, 0)
    assert.equal(view.missingMaterialsTotal.value, 1002)
    assert.equal(reads.filter(key => key === 'config').length, 1)
    assert.equal(reads.filter(key => key === 'materialTypes').length, 1)
    io.batches = []
    const nextView = listView(workflow)
    io.batchScan = () => { nextView.unmount(); return { success: false } }
    await nextView.mount()
    assert.equal(io.batches.length, 1)
  })

  it('maps template columns, rejects ambiguous references and accepts legacy keys without a second lookup', async () => {
    const workflow = materialsWorkflow()
    const { state, io } = workflow
    state.organizations = [{ id: 'org', name: '机构' }]
    state.projects = [{ id: 'p', name: '项目' }, { id: 'p2', name: '同名' }, { id: 'p3', name: '同名' }]
    const send = async (url, options) => {
      const { players } = JSON.parse(options.body)
      io.requests.push({ url, players })
      return { json: async () => ({ success: true, imported: players.length, failed: 0 }) }
    }
    const oldStorage = globalThis.localStorage
    globalThis.localStorage = { getItem: () => null }
    try {
      const submit = rows => {
        const records = rows.map(row => inspectBatch('players', {headers:Object.keys(row), rows:[row]}, []).records[0])
        return submitBatch({ ...preparePlayers(records, state), scope: 'players', issues: [], session: getAuthSession() }, send)
      }
      const result = await submit([
        { 姓名: 'A', 所属项目: '项目', 所属机构: '机构', 艺术类别: '美术', 专业等级: '三级', 联系电话: '13800000001', 当前阶段: '决赛' },
        { 姓名: 'B', 所属项目: '同名' },
        { 姓名: 'C', 所属机构: '未知机构' },
        { 姓名: 'D', project_id: 'p3', org_id: 'org', 类别: '音乐', 级别: '五级', 电话: '13800000002', 阶段: '初赛' }
      ])
      assert.equal(io.requests.length, 1)
      const [a, d] = io.requests[0].players
      assert.deepEqual([a.category, a.level, a.phone, a.stage, a.project_id, a.org_id], ['美术', '三级', '13800000001', '决赛', 'p', 'org'])
      assert.deepEqual([d.category, d.level, d.phone, d.stage, d.project_id, d.org_id], ['音乐', '五级', '13800000002', '初赛', 'p3', 'org'])
      assert.equal(result.imported, 2)
      assert.equal(result.failed, 2)
      assert.match(result.errors[0], /第 3 行.*同名/)
      assert.match(result.errors[1], /第 4 行.*未知机构/)
      assert.equal((await submit([{ 姓名: 'B', 所属项目: '同名' }])).failed, 1)
      assert.equal(io.requests.length, 1)
    } finally {
      if (oldStorage === undefined) delete globalThis.localStorage
      else globalThis.localStorage = oldStorage
    }
  })

  it('isolates per-player errors and never misassigns incomplete or failed batches', async () => {
    const workflow = materialsWorkflow()
    const { state, io, store } = workflow
    const player = { stage: 'Final', history: [{ stage: 'Final', materials: [{ type: 'ID' }] }] }
    state.players = [{ ...player, id: 1, name: 'A' }, { ...player, id: 2, name: 'B' }]
    io.batchScan = () => ({ success: true, results: [
      { success: false }, { success: true, materials: [] }
    ] })
    assert.deepEqual((await store.getMissingMaterialsPlayers()).map(p => p.id), [2])
    io.batchScan = () => ({ success: true, results: [{ success: true, materials: [] }] })
    await store.loadPlayers()
    assert.equal(await store.getMissingMaterialsCount(), 0)
    io.scanFails = true
    await store.loadPlayers()
    assert.equal(await store.getMissingMaterialsCount(), 0)
    assert.equal(io.batches.length, 3)
  })

  it('cold detail waits for the player before requesting its materials', async () => {
    const workflow = materialsWorkflow()
    let release
    let started
    workflow.io.loadGate = new Promise(resolve => { release = resolve })
    const whenStarted = new Promise(resolve => { started = resolve })
    workflow.io.loadStarted = started
    workflow.io.materials = [{ type: 'ID', file_name: 'id.pdf', upload_date: '2026-10-05', stage: 'Final' }]
    const view = detailView(workflow)
    const loading = view.mount()
    await whenStarted
    assert.equal(workflow.io.scanCalls, 0)
    assert.equal(view.player.value, undefined)
    release()
    await loading
    assert.equal(workflow.io.scanCalls, 1)
    assert.equal(view.player.value.materials[0].name, 'id.pdf')
    assert.equal(view.player.value.materials[0].uploadDate, '2026-10-05')
    assert.deepEqual(view.missingMaterials.value, [])
    assert.equal(view.detailLoading.value, false)
    assert.deepEqual(view.messages.error, [])
  })

  it('detail upload and object-based deletion immediately recompute missing materials', async () => {
    const workflow = materialsWorkflow({ history: [{ stage: 'Final', materials: [{ type: 'ID' }] }] })
    const view = detailView(workflow)
    await view.mount()
    assert.deepEqual(view.missingMaterials.value, ['ID'])
    view.materialType.value = 'ID'
    view.selectedFile.value = { name: 'id.pdf' }
    await view.uploadMaterial()
    assert.deepEqual(view.missingMaterials.value, [])
    assert.equal(view.player.value.materials.length, 1)
    assert.equal(await workflow.store.getMissingMaterialsCount(), 0)
    await view.deleteMaterial(view.player.value.materials[0])
    assert.equal(workflow.io.requests[1].fileName, 'id.pdf')
    assert.deepEqual(view.player.value.materials, [])
    assert.deepEqual(view.missingMaterials.value, ['ID'])
    assert.equal(await workflow.store.getMissingMaterialsCount(), 1)
    assert.deepEqual(view.messages.error, [])
    assert.equal(view.messages.success.length, 2)
  })
})
