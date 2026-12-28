import nodeAssert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const mainPath = fileURLToPath(new URL('../../electron/main.cjs', import.meta.url))
const mainSource = fs.readFileSync(mainPath, 'utf8')

function loadMain(platform = 'win32', packaged = false) {
  const spawns = []
  const events = {}
  const timeouts = []
  const context = vm.createContext({
    require(name) {
      if (name === 'electron') return {
        app: { isPackaged: packaged, on: (name, callback) => { events[name] = callback } },
        ipcMain: { handle() {} }
      }
      if (name === 'path') return path
      if (name === 'http') return {}
      if (name === 'child_process') return {
        spawn(...args) {
          spawns.push(args)
          return { on() {} }
        }
      }
      throw new Error(`Unexpected dependency: ${name}`)
    },
    process: { platform, env: { ACCIO_PYTHON_PATH: 'wrong.exe', WORKBENCH_PYTHON: 'missing.exe' } },
    __dirname: path.dirname(mainPath),
    console: { log() {}, error() {} },
    clearInterval() {},
    setTimeout(callback) { timeouts.push(callback) }
  })
  vm.runInContext(mainSource, context, { filename: mainPath })
  return {
    context, spawns, events, timeouts,
    own(child) {
      context.testChild = child
      vm.runInContext('pythonProcess = testChild', context)
    }
  }
}

describe('Electron Python process ownership', () => {
  it('leaves an externally started server and other Python processes running', () => {
    const { context, spawns, timeouts } = loadMain()
    context.stopPythonServer()
    nodeAssert.equal(spawns.length, 0)
    nodeAssert.equal(timeouts.length, 0)
  })

  it('stops only the owned Windows PID once across repeated quit events', () => {
    const main = loadMain()
    main.own({ pid: 4321, exitCode: null, signalCode: null })
    main.events['before-quit']()
    main.events['will-quit']()
    main.context.stopPythonServer()
    nodeAssert.equal(main.spawns.length, 1)
    const [command, args, options] = main.spawns[0]
    nodeAssert.equal(command, 'taskkill')
    nodeAssert.deepEqual(Array.from(args), ['/pid', '4321', '/f', '/t'])
    nodeAssert.equal(options.windowsHide, true)
    nodeAssert.equal(main.timeouts.length, 0)
  })

  it('never terminates an exited child whose PID could have been reused', () => {
    for (const state of [{ exitCode: 0, signalCode: null }, { exitCode: null, signalCode: 'SIGTERM' }]) {
      const main = loadMain()
      main.own({ pid: 4321, ...state })
      main.context.stopPythonServer()
      nodeAssert.equal(main.spawns.length, 0)
    }
  })

  it('signals only its own child on other platforms', () => {
    const main = loadMain('linux')
    const signals = []
    main.own({ pid: 4321, exitCode: null, signalCode: null, kill: signal => signals.push(signal) })
    main.context.stopPythonServer()
    main.context.stopPythonServer()
    nodeAssert.deepEqual(signals, ['SIGTERM'])
    nodeAssert.equal(main.spawns.length, 0)
  })
})

describe('Desktop readiness', () => {
  it('resolves the window logo in both development and the packaged distribution', () => {
    const dev = loadMain()
    assert.equal(dev.context.getWindowIcon(), path.resolve('public/images/mediaart.png'))
    const app = loadMain('win32', true)
    app.context.process.resourcesPath = path.resolve('安装 目录', 'resources')
    assert.equal(app.context.getWindowIcon(), path.join(app.context.process.resourcesPath, 'dist/images/mediaart.png'))
  })

  it('opens a distinct entry after upgrading without switching origins or clearing stored sessions', () => {
    const { context } = loadMain('win32', true)
    const before = new URL(context.desktopEntryURL('2.13.0'))
    const after = new URL(context.desktopEntryURL('2.14.1'))
    assert.equal(before.origin, after.origin)
    assert.equal(after.origin, 'http://127.0.0.1:8080')
    assert.equal(after.pathname, '/')
    assert.notEqual(before.href, after.href)
    assert.equal(after.searchParams.get('build'), '2.14.1')
    assert.equal(new URL(context.desktopEntryURL('2.14.1+local #1')).hash, '')
  })

  it('always uses the isolated packaged interpreter for Windows shortcuts', () => {
    const { context } = loadMain('win32', true)
    const base = path.resolve('安装 目录', 'resources')
    const script = path.join(base, 'scripts', 'desktop.py')
    const launch = context.getPythonLaunch(base, script)
    assert.equal(launch.command, path.join(base, 'runtime', 'python.exe'))
    assert.deepEqual(Array.from(launch.args), ['-I', '-B', '-X', 'utf8', script, '--legacy-root', base])
  })

  it('requires a valid workbench status and the expected server instance', () => {
    const { context } = loadMain()
    const ok = { success: true, status: 'ok', database: 'sqlite', version: '2.3', counts: { users: 1 } }
    assert.equal(context.validBackend({}, undefined, undefined), false)
    assert.equal(context.validBackend(ok, undefined, 'child'), false)
    assert.equal(context.validBackend(ok, 'foreign', 'child'), false)
    assert.equal(context.validBackend(ok, 'child', 'child'), true)
    assert.equal(context.validBackend(ok), true)
  })
})
