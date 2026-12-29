import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import api from '../../electron/printpress-discovery.cjs'
import bridge from '../../electron/printpress.cjs'

const custom = 'D:\\示例 安装\\批印坊.exe'
const other = 'E:\\Apps\\批印坊.exe'

function fixture(options = {}) {
  const calls = []
  let pref, tmp
  const installed = new Set([custom])
  const storage = {
    async readFile() { if (!pref) throw Object.assign(new Error(), { code: 'ENOENT' }); return pref },
    async writeFile(_, value) { tmp = value },
    async rename() { pref = tmp }
  }
  const params = {
    app: { getPath: key => 'C:\\User\\' + key },
    shell: { readShortcutLink: () => ({ target: custom }) },
    env: { APPDATA: 'C:\\User\\Roaming', ProgramData: 'C:\\ProgramData', PUBLIC: 'C:\\Public' },
    platform: 'win32',
    readRegistry: async () => [],
    exists: async () => false,
    check: async exe => {
      calls.push(exe)
      if (installed.has(exe)) return { exe, cli: 'fake-cli', version: '1.3.0' }
    },
    storage, ...options
  }
  const restart = () => api.createDiscovery(params)
  return { calls, installed, storage, restart, discovery: restart() }
}

describe('本机批印坊检测', () => {
  it('查找公共桌面与开始菜单，跳过失效快捷方式，重启后优先复核记忆位置', async () => {
    const { discovery, calls, restart } = fixture({
      exists: async file => file.includes('Public') || file.includes('ProgramData'),
      shell: { readShortcutLink: file => ({ target: file.includes('Public') ? other : custom }) }
    })
    const state = await discovery.status()
    assert.equal(state.source, 'start')
    assert.equal(state.exe, custom)
    assert.equal(state.cli, undefined)
    assert.deepEqual(calls, [other, custom])
    assert.equal((await restart().status()).source, 'remembered')
    assert.deepEqual(calls, [other, custom, custom])
  })

  it('接受常用目录和注册表的本地程序，忽略网络路径、非目标文件和重复项', async () => {
    const a = fixture({ env: { LOCALAPPDATA: 'D:\\Profile' } })
    a.installed.add('D:\\Profile\\Programs\\printpress\\批印坊.exe')
    assert.equal((await a.discovery.status()).source, 'standard')
    const b = fixture({ readRegistry: async () =>
      ['\\\\remote\\x\\批印坊.exe', 'D:\\other.exe', other, other.toLowerCase(), custom] })
    assert.equal((await b.discovery.status()).source, 'registry')
    assert.deepEqual(b.calls, [other, custom])
  })

  it('并发请求共用扫描，短时复用未安装结果，按需刷新；自动位置失效后继续查找', async () => {
    let scans = 0
    const { discovery, installed } = fixture({ readRegistry: async () => { scans++; return [custom, other] } })
    installed.clear()
    await Promise.all([discovery.status(), discovery.status(), discovery.status()])
    installed.add(custom)
    assert.equal((await discovery.status()).available, false)
    assert.equal(scans, 1)
    assert.equal((await discovery.status({ rescan: true })).exe, custom)
    installed.delete(custom)
    installed.add(other)
    assert.equal((await discovery.resolve({ fresh: true })).exe, other)
    assert.equal(scans, 3)
  })

  it('指定位置失效时不改用别的安装；停用后跨重启不再扫描，可恢复自动检测', async () => {
    const { discovery, restart, installed, calls } = fixture({ readRegistry: async () => [other] })
    installed.add(other)
    await discovery.change('manual', custom)
    installed.delete(custom)
    const state = await restart().status({ rescan: true })
    assert.equal(state.reason, 'missing')
    assert.equal(state.exe, custom)
    assert.deepEqual(calls, [custom, custom, custom])
    await discovery.change('disabled')
    assert.equal((await restart().status()).reason, 'disabled')
    assert.equal(calls.length, 3)
    await discovery.change('auto')
    assert.equal((await discovery.status()).exe, other)
  })

  it('只能从本机选择器设置程序，拒绝页面路径，取消、失败和损坏配置均不替换选择', async () => {
    const { discovery, storage, restart } = fixture()
    const context = { discovery, dialog: {}, parent: { isDestroyed: () => false } }
    assert.equal((await bridge.manage(context, custom)).error, 'invalid')
    context.dialog.showOpenDialog = async () => ({ filePaths: [custom] })
    assert.equal((await bridge.manage(context, 'choose')).status.mode, 'manual')
    context.dialog.showOpenDialog = async () => ({ canceled: true })
    assert.equal((await bridge.manage(context, 'choose')).cancelled, true)
    context.dialog.showOpenDialog = async () => ({ filePaths: [other] })
    assert.equal((await bridge.manage(context, 'choose')).error, 'invalid')
    storage.writeFile = async () => { throw new Error() }
    assert.equal((await bridge.manage(context, 'disabled')).error, 'storage')
    assert.equal((await restart().status()).exe, custom)
    storage.readFile = async () => 'broken'
    assert.equal((await restart().status()).reason, 'config')
  })

  it('连接测试仅在隔离目录查询环境和名单，拒绝目录不匹配并清理临时文件', async () => {
    const seen = []
    const run = async args => {
      seen.push(args)
      return args[0] === 'env' ? { dataDir: args.at(-1) } : []
    }
    assert.ok(await bridge.testConnection({}, run))
    const dir = seen[0].at(-1)
    assert.deepEqual(seen, [['env', '--data-dir', dir], ['dataset', 'list', '--data-dir', dir]])
    await assert.rejects(fs.stat(dir), { code: 'ENOENT' })
    assert.equal(await bridge.testConnection({}, async () => ({ dataDir: 'different' })), false)
  })

  it('连接操作互斥，取消确认不执行程序，停用后凭据有效的证书请求也不得交接', async () => {
    const { discovery } = fixture()
    await discovery.change('manual', custom)
    const context = { discovery, dialog: { showMessageBox: async () => ({ response: 1 }) },
      parent: { isDestroyed: () => false } }
    const waiting = bridge.manage(context, 'test')
    assert.equal((await bridge.manage(context, 'disabled')).error, 'busy')
    assert.ok((await waiting).cancelled)
    await discovery.change('disabled')
    const data = { sessionId: 's', title: '示例', rows: [['01', '甲', '', '', '', '', '', '', '', '', '']] }
    assert.equal((await bridge.handoff(context, data)).state, 'unavailable')
  })

  it('拒绝错误包名、缺少 CLI 的候选；非 Windows 不扫描', async () => {
    const stub = fixture({ platform: 'linux', exists: async () => true })
    assert.equal((await stub.discovery.status()).reason, 'unsupported')
    assert.deepEqual(stub.calls, [])
    if (process.platform !== 'win32') return
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'press-fixture-'))
    try {
      const archive = path.join(base, 'resources', 'app.asar')
      const exe = path.join(base, '批印坊.exe')
      await fs.mkdir(path.join(archive, 'bin'), { recursive: true })
      await fs.writeFile(exe, '')
      const { discovery } = fixture({ check: undefined })
      const manifest = name => fs.writeFile(path.join(archive, 'package.json'), JSON.stringify({ name, version: '1' }))
      await manifest('printpress')
      assert.equal((await discovery.change('manual', exe)).error, 'invalid')
      await fs.writeFile(path.join(archive, 'bin', 'pp.cjs'), 'throw Error()')
      await manifest('wrong')
      assert.equal((await discovery.change('manual', exe)).error, 'invalid')
      await manifest('printpress')
      assert.deepEqual(await discovery.change('manual', exe), {})
      assert.equal((await discovery.status()).version, '1')
    } finally { await fs.rm(base, { recursive: true, force: true }) }
  })
})
