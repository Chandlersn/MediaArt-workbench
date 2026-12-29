import { test, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import path from 'node:path'
import desktop from '../../electron/external.cjs'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { normalizeLibraries } from '../../src/utils/businessLibraries.js'

// Use the production stdio adapter and local socket. Only the Electron window IPC
// boundary is simulated. Keep its descriptor under this test's own output path.
async function connect(home, dispatch) {
  const win = process.platform === 'win32'
  const venv = win ? '.venv/Scripts/python.exe' : '.venv/bin/python'
  const runtime = process.env.WORKBENCH_TEST_PYTHON || (existsSync(venv) ? venv : 'python')
  const base = win ? home : path.join(home, '.local', 'state')
  const descriptor = path.join(
    base,
    'MediaArt-workbench',
    'connect',
    existsSync('runtime/python.exe') ? 'desktop.json' : 'dev.json'
  )
  const stop = desktop.listenLocal(
    descriptor,
    (entry, reply) => {
      dispatch(entry).then(reply, () => reply({ success: false, code: 'IPC_ERROR' }))
    },
    () => {}
  )
  let child
  const close = () => {
    child?.stdin.end()
    stop()
  }
  try {
    await expect.poll(() => existsSync(descriptor)).toBe(true)
    child = spawn(runtime, ['-I', '-B', '-X', 'utf8', 'scripts/connect.py'], {
      env: { ...process.env, LOCALAPPDATA: home, HOME: home },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'inherit']
    })
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    let id = 0
    async function send(method, params) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n')
      const response = JSON.parse((await lines.next()).value)
      expect(response.id).toBe(id)
      expect(response.error).toBeUndefined()
      return response.result
    }
    await send('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'workbench-e2e', version: '1' }
    })
    child.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
    )
    const { tools } = await send('tools/list', {})
    expect(tools.map(t => t.name)).toContain('mediaart_prepare_entries')
    return {
      close,
      async call(name, args) {
        const response = await send('tools/call', { name: 'mediaart_' + name, arguments: args })
        expect(response.structuredContent).toEqual(JSON.parse(response.content[0].text))
        return response.structuredContent
      }
    }
  } catch (error) {
    close()
    throw error
  }
}

test('助手批量收录由桌面核对，同名默认排除，归档重试、版本变化和撤权不会重复入库', async ({
  page,
  request
}, info) => {
  const user = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + user.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const save = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
  const before = await snapshot()
  let seq = 0
  let client, connectionId
  const dispatch = entry =>
    page.evaluate(data => window.sendExternal(data), { ...entry, id: String(++seq) })
  const call = (name, args = {}, connection) =>
    connection ? dispatch({ name: 'mediaart_' + name, args, connection }) : client.call(name, args)
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: '核对助手资料' })
  const field = name => dialog.getByLabel(name, { exact: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const scope = { libraryId: 'lib_reviews', projectId: 'winter' }
  const proposal = {
    ...scope,
    archive: true,
    entries: [
      {
        title: '冬季展演 · 场务复盘',
        fields: {
          process: '团队领队到场后统一签到，志愿者按场次发放资料袋。',
          result: '开场前多支队伍集中到达，签到处一度排队。',
          retrospect: '下次提前半小时开放签到。\n按团队提前分装资料袋，增设领队快速通道。'
        },
        tags: ['现场', '改进']
      },
      { title: '冬季展演 · 场务复盘', fields: { retrospect: '同名资料' } }
    ]
  }
  const gear = { libraryId: 'lib_gear' }
  const maintenanceNotes = '核对接线顺序，逐项确认音箱和返听设备。\n'.repeat(360)
  const stock = {
    ...gear,
    entries: [
      {
        title: '主舞台音箱',
        fields: {
          quantity: '两台',
          status: '可用',
          checkDate: '2026-12-29',
          notes: maintenanceNotes
        }
      },
      { title: '返听音箱', fields: { quantity: '1' } }
    ]
  }
  const prepare = async (duplicate = false) => {
    const schema = await call('library_schema', gear)
    expect(schema.fields).toContainEqual(
      expect.objectContaining({ key: 'notes', kind: 'textarea' })
    )
    expect(JSON.stringify(schema)).not.toContain('私人写作提示')
    const result = await call('prepare_entries', stock)
    expect(result).toMatchObject({ status: 'pending' })
    if (duplicate) {
      await expect(field('收录第 1 条')).not.toBeChecked()
      return result.ticket
    }
    await expect(button('确认收录 2 条')).toBeDisabled()
    await field('数量').fill('2')
    await expect(field('检修记录')).toHaveValue(maintenanceNotes)
    await expect(field('检查日期')).toHaveValue('2026-12-29')
    return result.ticket
  }
  try {
    const knowledge = normalizeLibraries({})
    knowledge.libraries
      .find(l => l.id === gear.libraryId)
      .fields.push(
        { key: 'checkDate', label: '检查日期', kind: 'date', required: false },
        { key: 'notes', label: '检修记录', kind: 'textarea', required: false, hint: '私人写作提示' }
      )
    await save({
      knowledge,
      projects: [{ id: 'winter', name: '冬季展演', status: '已结束' }],
      players: [],
      certificates: []
    })
    await page.addInitScript(
      ({ user, keys }) => {
        localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
        localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
        localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
        localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
        localStorage.setItem('workbench_onboarding_done', '1')
        const responses = new Map()
        window.electronAPI = {
          externalConfiguration: async () => '',
          onExternalTool(handler) {
            window.sendExternal = entry =>
              new Promise(resolve => {
                responses.set(entry.id, resolve)
                handler(entry)
              })
            return () => {
              delete window.sendExternal
            }
          },
          focusExternalTool() {},
          replyExternalTool(id, result) {
            responses.get(id)(result)
            responses.delete(id)
          }
        }
      },
      { user, keys: STORAGE_KEYS }
    )
    await page.goto('/#/libraries/lib_reviews')
    await page.waitForFunction(() => typeof window.sendExternal === 'function')
    client = await connect(info.outputPath('mcp'), entry => {
      connectionId = entry.connection
      return dispatch(entry)
    })
    const access = call('list_libraries', { query: '复盘' })
    await button('允许此连接 15 分钟').click()
    expect(await access).toMatchObject({ total: 1, libraries: [{ libraryId: 'lib_reviews' }] })
    expect(await call('prepare_entries', proposal)).toMatchObject({ code: 'INVALID_ARGUMENTS' })
    expect(await call('prepare_entries', proposal, connectionId)).toMatchObject({
      code: 'RECHECK_REQUIRED'
    })
    expect(await call('library_schema', { libraryId: 'lib_reviews' })).toMatchObject({
      code: 'PROJECT_REQUIRED'
    })
    expect(await call('library_schema', scope)).toMatchObject({ ...scope, canArchive: true })
    const pending = await call('prepare_entries', proposal)
    expect(pending).toEqual({
      success: true,
      status: 'pending',
      count: 2,
      ticket: expect.any(String),
      saved: false,
      archived: 0,
      archiveRequested: true
    })
    const ticket = { ticket: pending.ticket }
    expect(await call('entry_status', ticket)).toEqual(pending)
    expect((await snapshot()).knowledge.lib_reviews).toHaveLength(0)
    await expect(field('收录第 2 条')).not.toBeChecked()
    await expect(field('背景与目标')).toHaveValue(/冬季展演/)
    await page.screenshot({ path: info.outputPath('agent-review.png') })
    await page.setViewportSize({ width: 390, height: 800 })
    await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: info.outputPath('agent-small.png') })
    await page.setViewportSize({ width: 1366, height: 864 })
    await field('经验与改进').fill('下次提前开放分组签到')
    await page.route(
      '**/api/data/archive-record',
      route => route.fulfill({ status: 503, json: { success: false } }),
      { times: 1 }
    )
    await button('确认收录并归档 1 条').click()
    await expect(button('重试未归档项')).toBeVisible()
    expect(await call('entry_status', ticket)).toMatchObject({
      status: 'partial',
      saved: true,
      count: 1,
      archived: 0
    })
    await button('重试未归档项').click()
    await expect(dialog).toContainText('已归档 1 份副本')
    await button('完成').click()
    expect(await call('entry_status', ticket)).toEqual({
      ...pending,
      status: 'saved',
      count: 1,
      saved: true,
      archived: 1
    })
    const state = await snapshot()
    expect(state.knowledge.lib_reviews).toMatchObject([
      {
        title: proposal.entries[0].title,
        links: [{ id: 'winter', type: 'project' }],
        tags: ['现场', '改进'],
        fields: { retrospect: '下次提前开放分组签到' }
      }
    ])
    await expect(page.getByText(proposal.entries[0].title, { exact: true }).first()).toBeVisible()
    const other = call('entry_status', ticket, 'b')
    await button('允许此连接 15 分钟').click()
    expect(await other).toMatchObject({ code: 'NOT_FOUND' })
    const rejected = await prepare()
    await button('拒绝收录').click()
    expect(await call('entry_status', { ticket: rejected })).toMatchObject({
      status: 'declined',
      saved: false
    })
    const stale = await prepare()
    state.knowledge.lib_reviews[0].title = '已在另一页面更改'
    await save({ knowledge: state.knowledge })
    await button('确认收录 2 条').click()
    await expect(dialog.getByRole('alert')).toContainText('未收录')
    await button('关闭').click()
    expect(await call('entry_status', { ticket: stale })).toMatchObject({ status: 'expired' })
    expect((await snapshot()).knowledge.lib_gear).toHaveLength(0)
    const saved = await prepare()
    await button('确认收录 2 条').click()
    await expect(dialog).toContainText('已新增 2 条资料')
    await button('完成').click()
    expect(await call('entry_status', { ticket: saved })).toMatchObject({
      status: 'saved',
      count: 2,
      archived: 0
    })
    const stored = (await snapshot()).knowledge.lib_gear.find(row => row.title === '主舞台音箱')
    expect(stored.fields).toMatchObject({
      quantity: '2',
      notes: maintenanceNotes,
      checkDate: '2026-12-29'
    })
    await prepare(true)
    await dialog.getByRole('button', { name: '结束共享' }).click()
    await expect(dialog).toBeHidden()
    expect((await snapshot()).knowledge.lib_gear).toHaveLength(2)
    expect(errors).toEqual([])
  } finally {
    client?.close()
    // Older exports only replace legacy buckets. Restore the dynamic buckets as well.
    await save({
      knowledge: normalizeLibraries(before.knowledge),
      projects: before.projects,
      players: before.players,
      certificates: before.certificates
    })
  }
})
