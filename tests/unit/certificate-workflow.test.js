import * as numbers from '../../src/utils/certificateNumbers.js'
import * as certificateSync from '../../src/utils/certificateSync.js'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import { ref, shallowRef, computed } from 'vue'
import { defineStore, createPinia, setActivePinia } from 'pinia'

const clone = value => JSON.parse(JSON.stringify(value))
const source = path => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  .replace(/^import .*$/mg, '').replace(/^export /mg, '')
const quietConsole = { error() {}, warn() {} }

function workflow(initial = {}, storageOverride, incremental = false) {
  const server = {
    certificates: [],
    certSettings: {
      activeSessionId: 's1', sessionMeta: {},
      templates: { province: 'P{seq:4}', national: 'Q{seq}' }
    },
    _revisions: { certificates: 'c1', certSettings: 's1' },
    ...clone(initial)
  }
  const calls = { writes: [], failSave: false }
  const get = async () => ({ success: true, data: clone(server), certificateEdit: incremental })
  const post = async (_, payload) => {
    calls.writes.push(clone(payload))
    if (calls.failSave) throw new Error('write denied')
    if (payload._certificateEdit) {
      const { before, changes } = payload._certificateEdit
      const row = server.certificates.find(c => c.certNumber === before.certNumber && c.sessionId === before.sessionId)
      if (JSON.stringify(row) !== JSON.stringify(before)) throw new Error('conflict')
      Object.assign(row, changes)
      server._revisions.certificates += '+'
      return { success: true, certificate: clone(row) }
    }
    for (const key of Object.keys(payload._revisions)) {
      if (server._revisions[key] !== payload._revisions[key]) throw new Error('revision conflict')
    }
    for (const key of Object.keys(payload._revisions)) {
      server[key] = clone(payload[key])
      server._revisions[key] += '+'
    }
    return { success: true, _revisions: clone(server._revisions) }
  }
  const dataService = new Function('get', 'post', `${source('src/services/dataService.js')}
    return {load,getData,getRevision,setData,save,supportsCertificateEdit,saveCertificateEdit};`)(get, post)
  const preferences = new Map()
  const storage = storageOverride || {
    getItem: key => preferences.get(key) ?? null,
    setItem: (key, value) => preferences.set(key, value),
    removeItem: key => preferences.delete(key)
  }
  const makeStore = () => {
    setActivePinia(createPinia())
    return new Function('defineStore', 'ref', 'shallowRef', 'computed', 'dataService', 'useAuditLogStore', 'sessionStorage', 'console', 'numbers', 'certificateSync',
      `${source('src/stores/certificate.js')}\nreturn useCertificateStore();`)(
      defineStore, ref, shallowRef, computed, dataService, () => ({ addLog: async () => {} }), storage, quietConsole, numbers, certificateSync)
  }
  return { store: makeStore(), makeStore, server, calls, preferences }
}

const previousCertificate = {
  certNumber: 'P0001', sessionId: 's1', playerId: 'a', playerName: 'Original',
  certRound: 'province', projectId: 'project-a', award: 'Gold', workName: 'Manual title'
}
const otherCertificate = { certNumber: 'P0002', sessionId: 's2', playerId: 'other', certRound: 'province' }
const syncOptions = { assignNumbers: true, certRound: 'province' }

describe('Certificate workflow', () => {
  it('keeps the original revision when a numbering change conflicts with another editor', async () => {
    const { store, server, calls } = workflow({ certificates: [previousCertificate] })
    await store.loadCertificates()
    const change = { numbering: { province: { start: 10, step: 5 } } }
    server.certSettings.numbering = { province: { start: 100, step: 2 } }
    server._revisions.certSettings = 's2'
    await assert.rejects(store.updateTemplateSettings(change), /revision conflict/)
    await assert.rejects(store.updateTemplateSettings(change), /revision conflict/)
    assert.deepEqual(calls.writes.map(row => row._revisions), [{ certSettings: 's1' }, { certSettings: 's1' }])
    assert.equal(server.certSettings.numbering.province.start, 100)
    await store.loadCertificates()
    await store.syncFromPlayers([{ id: 'b', name: 'B' }, { id: 'c', name: 'C' }], [], syncOptions)
    assert.deepEqual(server.certificates.map(row => row.certNumber), ['P0001', 'P0100', 'P0102'])
  })

  it('keeps a national custom format when saving only the regular rule and reloading', async () => {
    const { store, server, makeStore } = workflow({
      certSettings: {
        templates: { province: 'P{seq}', national: 'NO-{year}-{seq:3}-7' },
        defaults: { year: 2031 },
        numbering: { national: { start: 2, step: 3 } }
      },
      certificates: [{ ...previousCertificate, certNumber: 'NO-2031-012-7' }]
    })
    await store.updateTemplateSettings({
      templates: { province: '{code}-{year}-{seq:4}' },
      numbering: { province: { start: 1, step: 2, year: '2028', code: 'YS' } }
    })
    const next = makeStore()
    const people = [{ id: 'x', name: 'New player' }]
    await next.syncFromPlayers(people, [], { ...syncOptions, certRound: '国赛总决赛' })
    await next.syncFromPlayers(people, [], { ...syncOptions, certRound: '结业' })
    assert.deepEqual(server.certificates.map(row => row.certNumber), ['NO-2031-012-7', 'NO-2031-015-7', 'YS-2028-0001'])
  })

  it('first synchronization creates a visible batch and inherits each player project', async () => {
    const { store, server } = workflow()
    const result = await store.syncFromPlayers([
      { id: 'a', name: 'A', projectId: 'project-a' },
      { id: 'b', name: 'B', projectId: 'project-b' }
    ], [], syncOptions)
    assert.deepEqual(result, { created: 2, updated: 0, skipped: 0 })
    assert.equal(store.sessions.length, 1)
    assert.equal(store.visibleCertificates.length, 2)
    assert.deepEqual(server.certificates.map(item => item.projectId), ['project-a', 'project-b'])
    assert.equal(store.activeSessionId, server.certificates[0].sessionId)
  })

  it('独立同步艺术类别、专业等级、项目名称，只读取本次报名的组别', async () => {
    const projects = [{ id: 'p', name: '春季音乐会' }, { id: 'q', name: '联合展演' }]
    const scope = { projectId: 'p', stage: 'province' }
    const base = { ...scope, name: '同名', category: '钢琴', level: '八级' }
    const group = { name: '组别', value: '少年组' }
    const team = { name: '参赛组别', value: ' 双人组 ' }
    const players = [
      { projectName: '旧名称', extraFields: [group, team] },
      { projectId: 'q', extraFields: [group] },
      { extraFields: [{ name: '赛程分组', value: '钢琴 · 八级' }] },
      { extraFields: [group], customFields: { registrationScope: { ...scope, projectId: 'q' } } },
      { extraFields: [group], customFields: { registrationScope: { ...scope, stage: '决选' } } },
      { stage: '决选', customFields: { registrationScope: scope, workName: '初选作品' }, extraFields: [team] },
      { extraFields: [group], customFields: { registrationScope: scope } },
      { extraFields: [{ name: '参赛组别', value: '错误'.repeat(101) }, group] }
    ].map((extra, i) => ({ ...base, id: String(i), ...extra }))
    const { store, server } = workflow()
    await store.syncFromPlayers(players, [], { ...syncOptions, projects })
    assert.ok(server.certificates.every(c => c.category === '钢琴' && c.level === '八级'))
    assert.deepEqual(server.certificates.map(c => c.groupName), ['双人组', '少年组', '', '', '', '', '少年组', '少年组'])
    assert.equal(server.certificates[5].workName, '初选作品')
    assert.equal(server.certificates[0].projectName, '春季音乐会')
    assert.equal(server.certificates[1].projectName, '联合展演')
  })

  it('普通证书仅补齐独立字段的空值，保留编辑和批改后的项目、组别与专业信息', async () => {
    const { store, server } = workflow({ certificates: [previousCertificate] })
    const players = [{
      id: 'a', name: '新姓名', projectId: 'project-a', stage: 'province', category: '声乐', level: '十级',
      extraFields: [{ name: '组别', value: '青年组' }]
    }]
    const projects = [{ id: 'project-a', name: '项目原名' }]
    await store.syncFromPlayers(players, [], { ...syncOptions, projects })
    const detail = c => [c.projectName, c.category, c.level, c.groupName]
    assert.deepEqual(detail(server.certificates[0]), ['项目原名', '声乐', '十级', '青年组'])
    await store.updateCert('P0001', { projectName: '人工名称', groupName: '甲组' }, 's1')
    await store.patchCerts([previousCertificate], { category: '舞蹈', level: '初级' })
    await store.saveCert({ certNumber: 'P0001', sessionId: 's1', packed: '已打包' })
    await store.syncFromPlayers(players, [], { ...syncOptions, projects })
    assert.deepEqual(detail(server.certificates[0]), ['人工名称', '舞蹈', '初级', '甲组'])
    assert.equal(server.certificates[0].packed, '已打包')
    assert.equal(server.certificates[0].workName, 'Manual title')
  })

  it('现场颁发的证书按导入标记或批次类型整行保留，全为快照时不提交写入', async () => {
    const snapshot = {
      ...previousCertificate, category: '原类别', groupName: '', level: '原等级',
      orgName: '现场机构', projectName: '项目原名', updatedAt: '现场确认时间'
    }
    const certificates = [
      { ...snapshot, importId: 'event:001' },
      { ...snapshot, playerId: 'b', certNumber: 'P0002', sessionId: 's2' }
    ]
    const { store, server, calls } = workflow({
      certificates, certSettings: { sessionMeta: { s2: { kind: 'event' } } }
    })
    const players = ['a', 'b'].map(id => ({
      id, name: '新姓名', projectId: 'project-a', stage: 'province', category: '新类别', level: '新等级',
      orgName: '新机构', customFields: { instructor: '后补老师' },
      extraFields: [{ name: '组别', value: '新组别' }]
    }))
    const options = { ...syncOptions, projects: [{ id: 'project-a', name: '项目新名' }] }
    const result = await store.syncFromPlayers(players, [], options)
    assert.deepEqual(result, { updated: 0, created: 0, skipped: 2 })
    assert.deepEqual(calls.writes, [])
    await store.syncFromPlayers([...players, { ...players[0], id: 'c' }], [], options)
    assert.deepEqual(server.certificates.slice(0, 2), certificates)
    assert.equal(server.certificates.length, 3)
  })

  it('repeated synchronization updates the original batch without an empty new batch', async () => {
    const { store, server, calls } = workflow({ certificates: [previousCertificate] })
    const result = await store.syncFromPlayers([{ id: 'a', name: 'Updated', projectId: 'project-a' }], [], syncOptions)
    assert.deepEqual(result, { created: 0, updated: 1, skipped: 0 })
    assert.equal(store.activeSessionId, 's1')
    assert.equal(store.visibleCertificates.length, 1)
    assert.equal(store.sessions.length, 1)
    assert.equal(store.visibleCertificates[0].playerName, 'Updated')
    assert.equal(store.visibleCertificates[0].award, 'Gold')
    assert.equal(store.visibleCertificates[0].workName, 'Manual title')
    assert.deepEqual(server.certSettings.sessionMeta, {})
    assert.deepEqual(Object.keys(calls.writes[0]._revisions), ['certificates'])
  })

  it('updating a different batch selects a real updated batch', async () => {
    const { store } = workflow({ certificates: [previousCertificate, otherCertificate] })
    await store.loadCertificates()
    await store.switchSession('s2')
    await store.syncFromPlayers([{ id: 'a', name: 'Updated', projectId: 'project-a' }], [], syncOptions)
    assert.equal(store.activeSessionId, 's1')
    assert.equal(store.visibleCertificates[0].playerName, 'Updated')
    assert.equal(store.sessions.length, 2)
  })

  it('keeps the original certificate when a player moves projects and syncs only the new one on retry', async () => {
    const { store, server } = workflow({ certificates: [previousCertificate] })
    const target = { id: 'a', name: 'New name', projectId: 'project-b' }
    const options = { ...syncOptions, projectId: 'project-b' }
    assert.deepEqual(await store.syncFromPlayers([target], [], options), { created: 1, updated: 0, skipped: 0 })
    assert.deepEqual(await store.syncFromPlayers([{ ...target, name: 'Updated' }], [], syncOptions),
      { created: 0, updated: 1, skipped: 0 })
    assert.deepEqual(server.certificates[0], previousCertificate)
    assert.equal(server.certificates[1].certNumber, 'P0002')
    assert.equal(server.certificates[1].projectId, 'project-b')
    assert.equal(server.certificates[1].playerName, 'Updated')
  })

  it('skips ambiguous matches, including missing projects and stages, without any write', async () => {
    const target = { id: 'a', name: 'Updated', projectId: 'project-a' }
    const second = { ...previousCertificate, sessionId: 's2' }
    for (const [player, certificates, reason] of [
      [target, [previousCertificate, second], /多份/],
      [target, [previousCertificate, { ...second, certRound: '' }], /多份/],
      [target, [{ ...previousCertificate, certRound: '' }], /阶段/],
      [target, [{ ...previousCertificate, projectId: '' }], /项目/],
      [{ ...target, projectId: '' }, [previousCertificate], /项目/],
      [{ ...target, projectId: '' }, [{ ...previousCertificate, projectId: '' }], /项目/]
    ]) {
      const { store, server, calls } = workflow({ certificates })
      const result = await store.syncFromPlayers([player], [], syncOptions)
      assert.equal(result.skipped, 1)
      assert.equal(result.review[0].name, player.name)
      assert.match(result.review[0].reason, reason)
      assert.deepEqual(server.certificates, certificates)
      assert.equal(calls.writes.length, 0)
    }
  })

  it('fills missing fields from the original registration for this project and round only', async () => {
    const projectId = 'project-a'
    const registrationScope = { projectId, stage: 'province' }
    const fields = { workName: '作品甲', instructor: '陈老师' }
    const people = [
      { ...fields, registrationScope },
      { ...fields, registrationScope },
      { ...fields, registrationScope: { projectId, stage: 'other' } },
      { ...fields, registrationScope: { ...registrationScope, projectId: 'other' } },
      fields, fields, { workName: '错'.repeat(201), instructor: 123 }
    ].map((customFields, index) => ({
      id: String.fromCharCode(97 + index), name: '同名', projectId, customFields,
      stage: index === 1 || index === 5 ? 'other' : 'province'
    }))
    const { store, server } = workflow({ certificates: [previousCertificate] })
    await store.syncFromPlayers(people, [], syncOptions)
    const [manual, ...created] = server.certificates
    assert.equal(manual.workName, 'Manual title')
    assert.equal(manual.instructor, '陈老师')
    const filled = ['作品甲', '陈老师', 0]
    const empty = ['', '', 1]
    assert.deepEqual(created.map(c => [c.workName, c.instructor, c.missingWorkName]),
      [filled, empty, empty, filled, empty, empty])
    const old = { ...previousCertificate, workName: '', missingWorkName: 1, instructor: '手动输入' }
    const retry = workflow({ certificates: [old] })
    await retry.store.syncFromPlayers([people[0]], [], syncOptions)
    assert.equal(retry.server.certificates[0].workName, '作品甲')
    assert.equal(retry.server.certificates[0].missingWorkName, 0)
    assert.equal(retry.server.certificates[0].instructor, '手动输入')
    const event = workflow({ certificates: [{ ...old, importId: 'event:101' }] })
    await event.store.syncFromPlayers([people[0]], [], syncOptions)
    assert.equal(event.server.certificates[0].workName, '')
    assert.equal(event.server.certificates[0].missingWorkName, 1)
  })

  it('refreshes derived rows after edits and rolls back failed writes without mutating previous rows', async () => {
    const { store, calls } = workflow({ certificates: [previousCertificate, otherCertificate] })
    await store.loadCertificates()
    const original = store.visibleCertificates
    await store.updateCert('P0001', { packed: '已打包' })
    assert.equal(original[0].packed, undefined)
    assert.equal(store.getCertStats().packed, 1)
    const saved = store.certificates
    calls.failSave = true
    await assert.rejects(store.saveCert({ ...previousCertificate, packed: '未打包' }), /write denied/)
    assert.equal(store.certificates, saved)
    assert.equal(store.getCertStats().packed, 1)
    assert.equal(store.visibleCertificates[0].packed, '已打包')
  })

  it('mixed synchronization creates a batch only for new certificates', async () => {
    const { store, server } = workflow({ certificates: [previousCertificate] })
    const result = await store.syncFromPlayers([{ id: 'a', name: 'Updated', projectId: 'project-a' }, { id: 'b', name: 'New' }], [], syncOptions)
    assert.deepEqual(result, { created: 1, updated: 1, skipped: 0 })
    assert.equal(store.visibleCertificates.length, 1)
    assert.equal(store.visibleCertificates[0].playerId, 'b')
    assert.equal(server.certificates.find(item => item.playerId === 'a').sessionId, 's1')
    assert.equal(server.certificates.find(item => item.playerId === 'a').award, 'Gold')
    assert.equal(store.sessions.length, 2)
  })

  it('a project with no matching players performs no write and leaves the current batch intact', async () => {
    const { store, calls } = workflow({ certificates: [previousCertificate] })
    await store.loadCertificates()
    const result = await store.syncFromPlayers([{ id: 'b', name: 'B', projectId: 'another' }], [], { ...syncOptions, projectId: 'missing' })
    assert.deepEqual(result, { created: 0, updated: 0, skipped: 0 })
    assert.equal(store.activeSessionId, 's1')
    assert.equal(calls.writes.length, 0)
    assert.equal(store.sessions.length, 1)
  })

  it('viewer switching and reloads need no writes and retain the local selection', async () => {
    const { store, makeStore, calls, server } = workflow({ certificates: [previousCertificate, otherCertificate] })
    calls.failSave = true
    await store.loadCertificates()
    await store.switchSession('s2')
    await store.loadCertificates()
    assert.equal(store.activeSessionId, 's2')
    assert.equal(store.visibleCertificates[0].certNumber, 'P0002')
    const reloaded = makeStore()
    await reloaded.loadCertificates()
    assert.equal(reloaded.activeSessionId, 's2')
    assert.equal(server.certSettings.activeSessionId, 's1')
    assert.equal(calls.writes.length, 0)
  })

  it('an externally removed selected batch falls back to an existing batch', async () => {
    const { store, makeStore, server, calls } = workflow({ certificates: [previousCertificate, otherCertificate] })
    await store.loadCertificates()
    await store.switchSession('s2')
    server.certificates = [clone(previousCertificate)]
    await store.loadCertificates()
    assert.equal(store.activeSessionId, 's1')
    assert.equal(store.visibleCertificates.length, 1)
    const reloaded = makeStore()
    await reloaded.loadCertificates()
    assert.equal(reloaded.activeSessionId, 's1')
    assert.equal(calls.writes.length, 0)
  })

  it('unavailable browser storage does not prevent switching batches', async () => {
    const deniedStorage = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') }, removeItem() { throw new Error('denied') } }
    const { store, calls } = workflow({ certificates: [previousCertificate, otherCertificate] }, deniedStorage)
    await store.loadCertificates()
    await store.switchSession('s2')
    assert.equal(store.activeSessionId, 's2')
    assert.equal(calls.writes.length, 0)
  })

  it('deleting the last certificate in the selected batch selects a remaining batch', async () => {
    const { store } = workflow({ certificates: [previousCertificate, otherCertificate] })
    await store.loadCertificates()
    await store.switchSession('s2')
    await store.deleteCert('P0002', 's2')
    assert.equal(store.activeSessionId, 's1')
    assert.equal(store.visibleCertificates.length, 1)
  })

  it('invalid batch selections and empty imports do not create empty sessions', async () => {
    const { store, calls, server } = workflow({ certificates: [previousCertificate] })
    await store.loadCertificates()
    await assert.rejects(store.switchSession('missing'))
    await assert.rejects(store.importCertificates([{ playerName: 'No certificate number' }]))
    assert.equal(store.activeSessionId, 's1')
    assert.deepEqual(server.certSettings.sessionMeta, {})
    assert.equal(calls.writes.length, 0)
  })

  it('failed synchronization restores the selected batch without changing the browser preference', async () => {
    const { store, calls, makeStore } = workflow({ certificates: [previousCertificate, otherCertificate] })
    await store.loadCertificates()
    await store.switchSession('s2')
    calls.failSave = true
    await assert.rejects(store.syncFromPlayers([{ id: 'a', name: 'Updated', projectId: 'project-a' }], [], syncOptions), /write denied/)
    assert.equal(store.activeSessionId, 's2')
    assert.equal(store.certificates[0].playerName, 'Original')
    const reloaded = makeStore()
    await reloaded.loadCertificates()
    assert.equal(reloaded.activeSessionId, 's2')
  })
})

describe('证书增量保存', () => {
  const setup = () => workflow({ certificates: [previousCertificate, otherCertificate] }, undefined, true)
  it('新增证书字段可增量保存，后续批量操作保留完整快照', async () => {
    const { store, calls, server } = setup()
    const fields = { projectName: '秋季展演', category: '曲艺', level: '二级', groupName: '甲组' }
    await store.updateCert('P0001', fields, 's1')
    assert.deepEqual(calls.writes[0]._certificateEdit, { before: previousCertificate, changes: fields })
    await store.patchCerts([previousCertificate], { packed: '已打包' })
    assert.deepEqual(server.certificates[0], { ...previousCertificate, ...fields, packed: '已打包' })
    assert.deepEqual(server.certificates[1], otherCertificate)
  })
  it('位置提示过期时仍按批次和编号更新，整批操作前重新核对版本', async () => {
    const { store, calls, server } = setup()
    await store.loadCertificates()
    await store.updateCert('P0001', { ...previousCertificate, workName: '作品甲' }, 's1', 1)
    assert.deepEqual(calls.writes[0], {
      _certificateEdit: { before: previousCertificate, changes: { workName: '作品甲' } }
    })
    await store.updateCert('P0001', { workName: '作品乙' }, 's1', 0)
    assert.equal(calls.writes[1]._certificateEdit.before.workName, '作品甲')
    await store.deleteCert('P0002', 's2')
    assert.equal(calls.writes[2]._revisions.certificates, 'c1++')
    assert.equal(server.certificates.length, 1)
    assert.equal(server.certificates[0].workName, '作品乙')
  })

  it('冲突后重试保持原始版本，不能悄悄盖掉他人更正', async () => {
    const { store, server } = setup()
    await store.loadCertificates()
    server.certificates[0].workName = '另一窗口'
    for (let i = 0; i < 2; i++) {
      await assert.rejects(store.updateCert('P0001', { workName: '未确认' }, 's1'), /conflict/)
      assert.equal(server.certificates[0].workName, '另一窗口')
    }
  })

  it('单条保存之后另一窗口的更改会阻止整批写入', async () => {
    const { store, server, calls } = setup()
    await store.loadCertificates()
    await store.updateCert('P0001', { workName: '本窗口' }, 's1')
    server.certificates[1].workName = '其他窗口'
    server._revisions.certificates += '+'
    await assert.rejects(store.deleteCert('P0001', 's1'), /台账已被/)
    assert.equal(calls.writes.length, 1)
    assert.equal(server.certificates[1].workName, '其他窗口')
    assert.equal(store.certificates.length, 2)
  })
})
