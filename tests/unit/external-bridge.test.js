import { once, EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import bridge from '../../electron/external.cjs'

const list = 'mediaart_list_projects'
const frame = packet => `${JSON.stringify(packet)}\n`

async function until(test) {
  const deadline = Date.now() + 3000
  while (!test()) {
    if (Date.now() >= deadline) assert.fail('等待临时回环连接超时')
    await pause(10)
  }
}

// Every test uses an ephemeral endpoint. Never open the actual desktop descriptor.
async function isolated(test, reply = (_, complete) => complete({ success: true })) {
  const dir = await mkdtemp(join(tmpdir(), 'mediaart-bridge-test-'))
  const file = join(dir, 'connect', 'desktop.json')
  const calls = [], disconnected = [], sockets = []
  const stop = bridge.listenLocal(file, (entry, complete) => {
    calls.push(entry)
    reply(entry, complete)
  }, id => disconnected.push(id))
  try {
    await until(() => existsSync(file))
    const { port, secret } = JSON.parse(await readFile(file, 'utf8'))
    assert.ok(Number.isInteger(port) && port > 0)
    assert.ok(typeof secret === 'string' && secret.length > 0)

    const connect = async () => {
      const socket = createConnection({ host: '127.0.0.1', port })
      sockets.push(socket)
      let text = '', closed = false, error
      socket.setEncoding('utf8')
      socket.on('data', chunk => { text += chunk })
      socket.on('error', e => { error = e })
      socket.on('close', () => { closed = true })
      await once(socket, 'connect')
      return {
        send: raw => socket.write(raw),
        async call(name, args = {}) {
          socket.write(frame({ secret, name, args }))
          await until(() => closed || text.includes('\n'))
          assert.ok(text.endsWith('\n'))
          const value = JSON.parse(text)
          text = ''
          return value
        },
        async expectClosed() {
          await until(() => closed)
          if (error && error.code !== 'ECONNRESET') throw error
          assert.equal(text, '')
        }
      }
    }
    await test({ connect, calls, disconnected, secret, stop, file })
  } finally {
    stop()
    for (const socket of sockets) socket.destroy()
    await rm(dir, { recursive: true, force: true })
  }
}

describe('桌面 MCP 回环连接', () => {
  it('认证后的探活只返回协议版本并断开，未经认证不能探活', () => isolated(async ({ connect, calls }) => {
    const unauthenticated = await connect()
    unauthenticated.send(frame({ name: '_ping' }))
    await unauthenticated.expectClosed()
    const client = await connect()
    assert.deepEqual(await client.call('_ping'), { success: true, protocol: 1 })
    await client.expectClosed()
    assert.deepEqual(calls, [])
  }))

  it('拒绝凭据错误、未知工具、非法参数、无效 JSON 和超长报文', () => isolated(async ({ connect, calls, secret }) => {
    for (const raw of [
      frame({ name: list, args: {} }), frame({ secret: 'wrong', name: list, args: {} }),
      frame({ secret, name: 'mediaart_print', args: {} }), frame({ secret, name: list, args: [] }),
      frame({ secret, name: list, args: null }), '{\n',
      frame({ secret, name: list, args: { query: 'x'.repeat(16384) } })
    ]) {
      const client = await connect()
      client.send(raw)
      await client.expectClosed()
    }
    assert.deepEqual(calls, [])
  }))

  it('同连接顺序调用保留会话，连接之间隔离，业务端收不到凭据', () => isolated(async ({ connect, calls }) => {
    const first = await connect()
    const scope = { projectId: 'p1', sessionId: '冬季', award: '金奖' }
    assert.deepEqual(await first.call('mediaart_check_certificates', scope), { success: true })
    assert.deepEqual(await first.call('mediaart_open_review', scope), { success: true })
    const second = await connect()
    for (const name of [list, 'mediaart_list_batches', 'mediaart_project_progress', 'mediaart_project_tasks',
      'mediaart_project_risks', 'mediaart_check_materials']) {
      await second.call(name, name === list ? {} : { projectId: 'p1' })
    }
    assert.equal(calls.length, 8)
    const { connection } = calls[0]
    assert.ok(connection)
    assert.deepEqual(calls[0], { connection, name: 'mediaart_check_certificates', args: scope })
    assert.deepEqual(calls[1], { connection, name: 'mediaart_open_review', args: scope })
    assert.notEqual(calls[2].connection, connection)
  }))

  it('资料库查询、结构、待核对提案和回执使用同一连接，仅提案允许超过 16 KiB', () => isolated(async ({ connect, calls, secret }) => {
    const client = await connect()
    const scope = { libraryId: 'lib_meeting', projectId: 'p' }
    const entry = { title: '冬季', fields: { summary: '琴'.repeat(8000) } }
    const args = { ...scope, entries: [entry, entry], archive: false }
    const prepare = 'mediaart_prepare_entries'
    const requests = [
      ['mediaart_list_libraries', {}], ['mediaart_library_schema', scope],
      [prepare, args], ['mediaart_entry_status', { ticket: 'receipt-1' }]
    ]
    for (const [name, params] of requests) {
      assert.deepEqual(await client.call(name, params), { success: true })
    }
    assert.ok(calls[0].connection)
    assert.deepEqual(calls, requests.map(([name, args]) => ({ name, args, connection: calls[0].connection })))
    const oversized = frame({ secret, name: prepare, args: { ...scope, entries: [entry, entry, entry] } })
    assert.ok(oversized.length < 65536 && Buffer.byteLength(oversized) > 65536)
    client.send(oversized.slice(0, 10000))
    client.send(oversized.slice(10000))
    await client.expectClosed()
    assert.equal(calls.length, 4)
    const rejected = await connect()
    rejected.send(frame({ secret, name: 'mediaart_save_entries', args: {} }))
    await rejected.expectClosed()
    assert.equal(calls.length, 4)
  }))

  it('成功创建待核对提案时才唤起桌面，查询回执和拒绝请求不抢焦点', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mediaart-focus-test-'))
    const variable = process.platform === 'win32' ? 'LOCALAPPDATA' : 'HOME'
    const previous = process.env[variable]
    const app = new EventEmitter()
    const ipcMain = new EventEmitter()
    const actions = []
    let socket
    try {
      process.env[variable] = dir
      const file = bridge.endpointPath(false)
      assert.ok(file.startsWith(join(dir, 'MediaArt-workbench')) || file.startsWith(join(dir, '.local')))
      const results = [
        { success: false, code: 'BUSY' },
        { success: true, status: 'pending', saved: false },
        { success: true, status: 'pending', saved: false }
      ]
      const contents = {
        mainFrame: {},
        send(type, entry) {
          if (entry.closed) return
          assert.equal(type, 'external-tool')
          ipcMain.emit('external-tool-result', { sender: contents }, entry.id, results.shift())
        }
      }
      const window = Object.assign(new EventEmitter(), {
        webContents: contents, isDestroyed: () => false, isMinimized: () => true,
        restore: () => actions.push('restore'), show: () => actions.push('show'), focus: () => actions.push('focus')
      })
      bridge.install({ app, window, ipcMain, trusted: e => e.sender === contents })
      await until(() => existsSync(file))
      const { secret, port } = JSON.parse(await readFile(file, 'utf8'))
      socket = createConnection({ host: '127.0.0.1', port })
      await once(socket, 'connect')
      for (const name of ['mediaart_prepare_entries', 'mediaart_entry_status', 'mediaart_prepare_entries']) {
        assert.deepEqual(actions, [])
        const response = once(socket, 'data')
        socket.write(frame({ secret, name, args: {} }))
        await response
      }
      assert.deepEqual(actions, ['restore', 'show', 'focus'])
    } finally {
      socket?.destroy()
      app.emit('before-quit')
      if (previous === undefined) delete process.env[variable]
      else process.env[variable] = previous
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('前一请求未完成时拒绝并发请求，断开时释放连接状态', () => isolated(async ({ connect, calls, secret, disconnected }) => {
    const client = await connect()
    const request = frame({ secret, name: list, args: {} })
    client.send(request)
    await until(() => calls.length === 1)
    client.send(request)
    await client.expectClosed()
    await until(() => disconnected.length === 1)
    assert.deepEqual(disconnected, [calls[0].connection])
    assert.equal(calls.length, 1)
  }, () => {}))

  it('超大响应仅返回错误，按 UTF-8 字节数限制', () => isolated(async ({ connect }) => {
    const result = await (await connect()).call(list)
    assert.equal(result.success, false)
    assert.equal(result.code, 'TOO_LARGE')
    assert.equal('rows' in result, false)
  }, (_, complete) => complete({ success: true, rows: '琴'.repeat(350000) })))

  it('停止时关闭活跃连接并删除本实例的端点，重复停止仍安全', () => isolated(async ({ connect, file, stop }) => {
    const client = await connect()
    await client.call(list)
    stop()
    stop()
    await client.expectClosed()
    assert.equal(existsSync(file), false)
  }))

  it('旧实例停止时保留后续实例已发布的端点', () => isolated(async ({ file, stop }) => {
    const newer = JSON.stringify({ port: 0, secret: 'another-instance' })
    await writeFile(file, newer)
    stop()
    assert.equal(await readFile(file, 'utf8'), newer)
  }))
})
