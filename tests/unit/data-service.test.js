import fs from 'node:fs'
import nodeAssert from 'node:assert/strict'

function createService(get, post) {
  const source = fs.readFileSync(new URL('../../src/services/dataService.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/export /g, '')
  return new Function('get', 'post', `${source}; return {load, getData, getRevision, setData, save, isLoaded, clearData, supportsPlayerEdit, savePlayerEdit, loadPlayerView, deleteRosterPlayers}`)(get, post)
}

const snapshot = () => ({ projects: [{ id: 'p1', name: 'Original' }],
  organizations: [{ id: 'o1', name: 'Original org' }], users: [{ id: 'u1' }],
  _revisions: { projects: 'p-v1', organizations: 'o-v1', users: 'u-v1' } })

describe('数据保存与冲突保护', () => {
  it('选手编辑只请求对应行，原始快照独立且缺失行或权限不足时拒绝降级新增', async () => {
    const id = 'A+B&手工编号'
    const player = { id, name: '同名', category: '国画' }
    const data = { projects: [], organizations: [], artCategories: ['国画'], player }
    const response = { success: true, view: 'playerChoices', playerEdit: true, playerCreate: true, data }
    let reply = response
    const service = createService(async url => {
      nodeAssert.equal(url, '/api/data/load?sections=organizations,projects&view=playerChoices&playerId=' + encodeURIComponent(id))
      return reply
    })
    const editor = await service.loadPlayerView(true, id)
    nodeAssert.deepEqual(editor.player, player)
    nodeAssert.deepEqual(editor.artCategories, ['国画'])
    nodeAssert.deepEqual(service.getData('players'), [])
    nodeAssert.equal(service.getRevision('players'), undefined)
    reply = { ...response, playerEdit: false }
    await nodeAssert.rejects(service.loadPlayerView(true, id), /权限/)
    for (const value of [null, undefined, { ...player, id: 'B' }]) {
      reply = { ...response, data: { ...data, player: value } }
      await nodeAssert.rejects(service.loadPlayerView(true, id), /选手不存在/)
    }
    await nodeAssert.rejects(service.loadPlayerView(true, ' '), /编号/)
    reply = { success: true, view: 'playerChoices', playerCreate: true, data: { projects: [], organizations: [] } }
    nodeAssert.equal(await service.loadPlayerView(true, id), null)
  })

  it('只读视图与可写快照隔离，旧版回退，删除回执不完整时拒绝确认', async () => {
    const view = { success: true, view: 'roster', playerDelete: true,
      data: { players: [{ id: 'p', rowVersion: 'r' }], projects: [], organizations: [], materialTypes: [], stageMaterials: {} } }
    let response = { data: snapshot() }
    const service = createService(async () => response, async (_, payload) => {
      nodeAssert.deepEqual(payload, { _playerDelete: [{ id: 'p', rowVersion: 'r' }] })
      return { success: true, deleted: ['wrong-id'] }
    })
    await service.load()
    nodeAssert.equal(await service.loadPlayerView(), null)
    response = view
    const roster = await service.loadPlayerView()
    nodeAssert.equal(roster.canDelete, true)
    nodeAssert.deepEqual(service.getData(), snapshot())
    await nodeAssert.rejects(service.deleteRosterPlayers(roster.players), /无法确认/)
    response = { success: true, view: 'playerChoices', data: {} }
    await nodeAssert.rejects(service.loadPlayerView(true), /加载失败/)
  })

  it('账号改变后拒收在途的名单和表单选项', async () => {
    for (const choices of [true, false]) {
      let done
      const service = createService(() => new Promise(resolve => { done = resolve }))
      const pending = service.loadPlayerView(choices)
      await Promise.resolve()
      service.clearData()
      done({ data: snapshot() })
      await nodeAssert.rejects(pending, /登录状态已改变/)
      nodeAssert.equal(service.isLoaded(), false)
    }
  })

  it('尚未加载不能通过 setData 伪造已加载状态', async () => {
    let calls = 0
    const service = createService(async () => { throw new Error('offline') }, async () => { calls++ })
    nodeAssert.throws(() => service.setData('projects', []))
    await nodeAssert.rejects(service.load())
    await nodeAssert.rejects(service.save())
    nodeAssert.equal(service.isLoaded(), false)
    nodeAssert.equal(calls, 0)
  })

  it('只提交修改段，保留加载版本，不携带用户和其他旧数据', async () => {
    let body
    const service = createService(async () => ({ success: true, data: snapshot() }), async (_, payload) => {
      body = payload
      return { success: true, _revisions: { projects: 'p-v2' } }
    })
    await service.load()
    service.setData('projects', [{ id: 'p1', name: 'Edited' }], service.getRevision('projects'))
    await service.save()
    nodeAssert.deepEqual(Object.keys(body).sort(), ['_revisions', '_snapshot', 'projects'])
    nodeAssert.equal(body._revisions.projects, 'p-v1')
    nodeAssert.equal(service.getRevision('projects'), 'p-v2')
    nodeAssert.equal(service.getRevision('organizations'), 'o-v1')
    nodeAssert.equal(service.getData('projects')[0].name, 'Edited')
  })

  it('自动测算仅提交财务，排队期间保留取数版本和其他页面的待保存项', async () => {
    const data = snapshot()
    data.finances = []
    data._revisions.finances = 'f1'
    const sent = []
    const service = createService(async () => ({ data }), async (_, payload) => {
      sent.push(payload)
      return { success: true }
    })
    await service.load()
    service.setData('projects', [{ id: 'p1', name: '调整名称' }])
    const guard = { projectId: 'p1', sourceVersion: 'original' }
    await nodeAssert.rejects(service.save(undefined, guard))
    service.setData('finances', [{ id: 'meal' }])
    const pending = service.save(undefined, guard)
    guard.sourceVersion = 'changed'
    await pending
    await service.save()
    nodeAssert.deepEqual(sent[0], {
      _snapshot: true, _revisions: { finances: 'f1' }, finances: [{ id: 'meal' }],
      _costEstimate: { projectId: 'p1', sourceVersion: 'original' }
    })
    nodeAssert.deepEqual(sent[1], {
      _snapshot: true, _revisions: { projects: 'p-v1' }, projects: [{ id: 'p1', name: '调整名称' }]
    })
  })

  it('其他页面刷新快照后仍提交调用方原先保存的版本', async () => {
    let server = snapshot()
    let sent
    const service = createService(async () => ({ data: structuredClone(server) }), async (_, body) => {
      sent = body
      throw new Error('409 conflict')
    })
    await service.load()
    const loadedRevision = service.getRevision('projects')
    server._revisions.projects = 'other-window-version'
    await service.load()
    service.setData('projects', [{ id: 'p1', name: 'Stale edit' }], loadedRevision)
    await nodeAssert.rejects(service.save(), /conflict/)
    nodeAssert.equal(sent._revisions.projects, 'p-v1')
  })

  it('排队保存冻结载荷，不被后续对象修改污染', async () => {
    const bodies = []
    const service = createService(async () => ({ data: snapshot() }), async (_, body) => {
      bodies.push(structuredClone(body))
      return { success: true, _revisions: { projects: 'p-v2', organizations: 'o-v2' } }
    })
    await service.load()
    const projects = [{ id: 'p1', name: 'First edit' }]
    service.setData('projects', projects)
    const first = service.save()
    projects[0].name = 'Unsaved edit'
    service.setData('organizations', [{ id: 'o1', name: 'Org edit' }])
    await Promise.all([first, service.save()])
    nodeAssert.equal(bodies[0].projects[0].name, 'First edit')
    nodeAssert.equal(bodies[1].projects, undefined)
  })

  it('失败的修改不会夹带到下一次无关保存中', async () => {
    const bodies = []
    const service = createService(async () => ({ data: snapshot() }), async (_, body) => {
      bodies.push(body)
      if (body.projects) throw new Error('conflict')
      return { success: true, _revisions: { organizations: 'o-v2' } }
    })
    await service.load()
    service.setData('projects', [])
    await nodeAssert.rejects(service.save())
    service.setData('organizations', [])
    await service.save()
    nodeAssert.equal(bodies[1].projects, undefined)
    nodeAssert.equal(service.getData('projects')[0].name, 'Original')
    nodeAssert.equal(service.getRevision('projects'), 'p-v1')
  })

  it('读取的副本与待提交修改都不会污染已保存缓存', async () => {
    const service = createService(async () => ({ data: snapshot() }), async () => {
      throw new Error('offline')
    })
    const loaded = await service.load()
    loaded.projects[0].name = 'Mutated load result'
    const edited = service.getData('projects')
    edited[0].name = 'Unsaved'
    service.setData('projects', edited)
    nodeAssert.equal(service.getData('projects')[0].name, 'Original')
    await nodeAssert.rejects(service.save(), /offline/)
    nodeAssert.equal(service.getData('projects')[0].name, 'Original')
  })

  it('加载在途时排队保存，成功后的缓存值与版本一致', async () => {
    let finishLoad
    let holdLoad = false
    const service = createService(async () => {
      if (holdLoad) await new Promise(resolve => { finishLoad = resolve })
      return { data: snapshot() }
    }, async () => ({ success: true, _revisions: { projects: 'p-v2' } }))
    await service.load()
    holdLoad = true
    const loading = service.load()
    await Promise.resolve()
    service.setData('projects', [{ id: 'p1', name: 'Edited during load' }], 'p-v1')
    const saving = service.save()
    finishLoad()
    await Promise.all([loading, saving])
    nodeAssert.equal(service.getData('projects')[0].name, 'Edited during load')
    nodeAssert.equal(service.getRevision('projects'), 'p-v2')
  })
})

describe('按需读取与会话隔离', () => {
  it('同一轮合并数据段，保留未刷新的已加载段，权限收回时清空被省略的段和版本', async () => {
    const paths = []
    let data = snapshot()
    const service = createService(async url => {
      paths.push(url)
      return { data: structuredClone(data) }
    })
    await Promise.all([service.load(['projects']), service.load(['organizations', 'projects'])])
    nodeAssert.deepEqual(paths, ['/api/data/load?sections=organizations,projects'])
    nodeAssert.equal(service.isLoaded('users'), false)
    nodeAssert.equal(service.getRevision('projects'), 'p-v1')
    data = { _revisions: {} }
    await service.load(['projects'])
    nodeAssert.equal(service.getRevision('projects'), undefined)
    nodeAssert.equal(service.isLoaded('projects'), false)
    nodeAssert.equal(service.getRevision('organizations'), 'o-v1')
    nodeAssert.throws(() => service.setData('projects', [], 'p-v1'))
  })

  it('在途请求不能冒充尚未请求的数据段，整份读取可覆盖并发部分读取', async () => {
    const paths = []
    const service = createService(async url => {
      paths.push(url)
      return { data: snapshot() }
    })
    const first = service.load(['projects'])
    await Promise.resolve()
    await Promise.all([first, service.load(['organizations']), service.load()])
    nodeAssert.deepEqual(paths, ['/api/data/load?sections=projects', '/api/data/load'])
    nodeAssert.equal(service.isLoaded('users'), true)
  })

  it('账号切换后新请求不等待旧请求，迟到的响应不写入当前缓存', async () => {
    let release
    const service = createService(url => url.endsWith('projects')
      ? new Promise(resolve => { release = resolve })
      : Promise.resolve({ data: snapshot() }))
    const old = service.load(['projects'])
    await Promise.resolve()
    service.clearData()
    await service.load(['organizations'])
    release({ data: snapshot() })
    await nodeAssert.rejects(old, /登录状态/)
    nodeAssert.equal(service.isLoaded('projects'), false)
    nodeAssert.equal(service.getRevision('organizations'), 'o-v1')
  })
})

describe('单行选手修改', () => {
  it('提交一条原始记录，用返回行更新并作废旧整段版本', async () => {
    const row = { id: 'p1', name: '甲' }
    const data = { players: [row], _revisions: { players: 'v1' } }
    const service = createService(async () => ({ data, playerEdit: true }), async (url, payload) => {
      assert.equal(url, '/api/data/save')
      assert.deepEqual(payload, { _playerEdit: { before: row, changes: { note: '新备注' } } })
      return { success: true, player: { ...row, note: '新备注' } }
    })
    await service.load(['players'])
    assert.equal(service.supportsPlayerEdit(), true)
    const changes = { note: '新备注' }
    const result = service.savePlayerEdit(row, changes)
    changes.note = '在途变更'
    assert.equal((await result).note, '新备注')
    assert.equal(service.isLoaded('players'), false)
    assert.throws(() => service.setData('players', [row], 'v1'))
    service.clearData()
    assert.equal(service.supportsPlayerEdit(), false)
  })
})
