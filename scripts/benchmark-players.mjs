// node scripts/benchmark-players.mjs [选手数] [轮数] [批删人数，默认跳过]
// 只执行选手列表的生产脚本，模拟本机 API 返回，计时不含磁盘、网络与 DOM。
import fs from 'node:fs'
import assert from 'node:assert/strict'
import * as vue from 'vue'
import { createPinia, defineStore, setActivePinia } from 'pinia'

const size = Number(process.argv[2] || 5000)
const rounds = Number(process.argv[3] || 5)
const removeCount = Number(process.argv[4] || 0)
assert.ok(Number.isSafeInteger(size) && size > 0 && Number.isSafeInteger(rounds) && rounds > 0)
assert.ok(Number.isSafeInteger(removeCount) && removeCount >= 0 && removeCount <= size)
const materialTypes = Array.from({ length: 100 }, (_, i) => ({ name: `资料${i}` }))
const stageMaterials = Object.fromEntries(Array.from({ length: 5 }, (_, i) =>
  [`赛段${i}`, materialTypes.slice(i * 20, i * 20 + 8).map(item => item.name)]))
const entities = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, name: `名称${i}` }))
const players = Array.from({ length: size }, (_, i) => ({
  id: i + 1, name: `选手${i}`, stage: `赛段${i % 5}`, category: i % 2 ? '音乐' : '戏剧',
  orgId: String(i % entities.length + 1), projectId: i % entities.length + 1
}))
const snapshot = { players, projects: entities, organizations: entities, config: { stageMaterials },
  materialTypes, _revisions: { players: 'p1' } }
const scans = new Map(players.map((p, i) => [p.name, { success: true,
  materials: i % 3 ? [] : stageMaterials[p.stage].map(type => ({ type })) }]))

// 与 tests/unit 中的脚本装载方式相同，使用真实 Vue 响应式、Pinia 和数据服务。
function compile(path, result) {
  let body = fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  if (path.endsWith('.vue')) body = body.match(/<script setup>([\s\S]*?)<\/script>/)[1]
  body = body.replace(/^import .*$/mg, '').replace(/^export /mg, '')
  return env => new Function(...Object.keys(env), `${body}\nreturn ${result}`)(...Object.values(env))
}
const dataFactory = compile('src/services/dataService.js', '{ load, getData, getRevision, isLoaded, setData, save, supportsPlayerEdit, savePlayerEdit }')
const storeFactory = compile('src/stores/player.js', 'usePlayerStore()')
const viewFactory = compile('src/views/PlayersView.vue',
  '{ searchKeyword, filteredPlayers, missingMaterialsTotal, totalCount, getProjectName, getOrgName }')

async function measure() {
  setActivePinia(createPinia())
  let reads = 0
  let requests = 0
  let mount
  const get = async url => {
    if (url.startsWith('/api/scan-player-files?')) {
      requests++
      return scans.get(new URL(url, 'http://localhost').searchParams.get('name'))
    }
    assert.ok(['/api/data/load', '/api/players/list'].includes(url.split('?')[0]))
    reads++
    return { success: true, data: JSON.parse(JSON.stringify(url.split('?')[0] === '/api/data/load' ? snapshot : players)) }
  }
  const post = async (url, { names }) => {
    assert.equal(url, '/api/scan-player-files')
    requests++
    return { success: true, results: names.map(name => scans.get(name)) }
  }
  const dataService = dataFactory({ get, post })
  const { ref, computed, shallowRef, toRaw, watch } = vue
  const env = { ref, computed, shallowRef, toRaw, watch, dataService, defineStore, get, post }
  const store = storeFactory(env)
  const records = vue.reactive(entities)
  const lookup = id => records.find(item => String(item.id) === String(id))
  const view = viewFactory({
    ...env, usePlayerStore: () => store, useConfirmDialog: () => ({}), useToast: () => ({ error: assert.fail }),
    useProjectStore: () => ({ loadProjects: dataService.load, getProjectById: lookup }),
    useOrganizationStore: () => ({ loadOrganizations: dataService.load, getOrgById: lookup }),
    onMounted: cb => { mount = cb }, onActivated() {}, onUnmounted() {}, onBeforeUnmount() {}
  })
  const start = performance.now()
  await mount()
  assert.equal(view.missingMaterialsTotal.value, size - Math.ceil(size / 3))
  assert.equal(view.totalCount.value, size)
  assert.equal(view.filteredPlayers.value[0].id, size > 1 ? 2 : 1)
  const loaded = performance.now()
  let hits = 0
  for (const term of ['选', '选手', '选手1', '选手12', '选手1', '选手', '选', '', '2', '20', '2', '']) {
    view.searchKeyword.value = term
    hits += view.totalCount.value
    for (const row of view.filteredPlayers.value) {
      assert.equal(view.getProjectName(row), entities[row.projectId - 1].name)
      assert.equal(view.getOrgName(row), entities[row.orgId - 1].name)
    }
  }
  const filtered = performance.now()
  return { reads, requests, hits, loadMs: loaded - start, filterMs: filtered - loaded }
}

// 在两个全新 Store 中对比逐个删除与批量删除。保留真实的序列化、版本校验及逐人审计调用。
async function remove(batch) {
  setActivePinia(createPinia())
  let saves = 0
  const logs = []
  const dataService = dataFactory({
    get: async () => ({ success: true, data: structuredClone(snapshot) }),
    post: async (url, payload) => {
      assert.equal(url, '/api/data/save')
      assert.equal(payload._revisions.players, `p${saves + 1}`)
      JSON.stringify(payload)
      saves++
      return { success: true, _revisions: { players: `p${saves + 1}` } }
    }
  })
  const store = storeFactory({
    ref: vue.ref, defineStore, dataService,
    useAuditLogStore: () => ({ addLog: async log => logs.push(log.description) })
  })
  await store.loadPlayers()
  const ids = players.slice(0, removeCount).map(p => p.id)
  const start = performance.now()
  if (batch) await store.deletePlayers(ids)
  else for (const id of ids) await store.deletePlayer(id)
  const elapsed = performance.now() - start
  assert.equal(saves, batch ? 1 : removeCount)
  assert.deepEqual(logs, players.slice(0, removeCount).map(p => `删除选手"${p.name}"`))
  assert.deepEqual(dataService.getData('players'), players.slice(removeCount))
  return elapsed
}

async function run() {
  const result = await measure()
  if (removeCount) {
    result.singleMs = await remove(false)
    result.batchMs = await remove(true)
  }
  return result
}

await run()
const results = []
for (let i = 0; i < rounds; i++) results.push(await run())
const median = key => results.map(row => row[key]).sort((a, b) => a - b)[Math.floor(rounds / 2)]
console.log(`选手 ${size} 人，预热 1 次，${rounds} 轮中位数，模拟 API，排除网络、磁盘和 DOM`)
console.log(`数据请求 ${median('reads')} 次，扫描请求 ${median('requests')} 次`)
console.log(`列表加载与缺件检查 ${median('loadMs').toFixed(2)} ms`)
console.log(`12 次搜索与当前页关联名称查询 ${median('filterMs').toFixed(2)} ms，累计命中 ${median('hits')} 条`)
if (removeCount) {
  console.log(`删除 ${removeCount} 人，逐个保存 ${median('singleMs').toFixed(2)} ms，批量保存 ${median('batchMs').toFixed(2)} ms`)
  console.log(`选手快照保存 ${removeCount} → 1 次，两组均生成 ${removeCount} 条审计记录并校验剩余数据一致`)
}
