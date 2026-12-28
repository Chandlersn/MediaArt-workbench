import { createRequire } from 'node:module'
import path from 'node:path'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const { getFileMatchers } = require('app-builder-lib/out/fileMatcher.js')
const config = require('../../package.json').build

describe('Desktop distribution', () => {
  it('uses all ten logo sizes in the Windows app and installer', () => {
    const ico = readFileSync(new URL('../../favicon.ico', import.meta.url))
    const png = readFileSync(new URL('../../public/images/mediaart.png', import.meta.url))
    assert.equal(config.win.icon, 'favicon.ico')
    assert.equal(config.nsis.installerIcon, config.win.icon)
    assert.equal(config.nsis.uninstallerIcon, config.win.icon)
    assert.equal(config.nsis.createDesktopShortcut, true)
    assert.equal(ico.readUInt16LE(2), 1)
    const sizes = []
    for (let i = 0; i < ico.readUInt16LE(4); i++) {
      const base = 6 + 16 * i
      const size = ico[base] || 256
      const offset = ico.readUInt32LE(base + 12)
      const image = ico.subarray(offset, offset + ico.readUInt32LE(base + 8))
      assert.equal(ico[base], ico[base + 1])
      assert.equal(ico.readUInt16LE(base + 6), 32)
      assert.equal(image.toString('ascii', 1, 4), 'PNG')
      assert.equal(image.readUInt32BE(16), size)
      assert.equal(image.readUInt32BE(20), size)
      if (size === 128) assert.deepEqual(image, png)
      sizes.push(size)
    }
    assert.deepEqual(sizes, [16, 20, 24, 32, 40, 48, 64, 96, 128, 256])
  })
  it('packages code and excludes business data, secrets and archives', () => {
    assert.equal(config.afterPack, './electron/afterPack.cjs')
    const root = path.resolve('fake-build-root')
    const out = path.join(root, 'out')
    const matchers = getFileMatchers(config, 'extraResources', path.join(out, 'resources'), {
      defaultSrc: root, globalOutDir: out, macroExpander: x => x, customBuildOptions: {}
    })
    function packaged(file) {
      const full = path.join(root, file)
      return matchers.some(m => {
        if (!full.startsWith(m.from + path.sep)) return false
        if (m.isEmpty() || m.containsOnlyIgnore()) m.prependPattern('**/*')
        return m.createFilter()(full, { isDirectory: () => false })
      })
    }
    for (const file of ['data/workbench.db', 'data/workbench.db-wal', 'data/.jwt_secret',
      'data/initial_password.txt', 'data/backup/a.json', 'resources/file', 'MediaArt_Archives/a',
      'assets/photo', 'templates/letter', 'server/.env', 'dist/data/test', 'scripts/local.py']) {
      assert.equal(packaged(file), false, file)
    }
    for (const file of ['server/main.py', 'server/database/schema.sql', 'scripts/desktop.py',
      'scripts/init_admin.py', 'scripts/connect.py', 'scripts/mediaart_mcp.py', 'dist/index.html', 'dist/js/app.js', 'dist/images/mediaart.png', 'dist/images/favicon.ico']) {
      assert.equal(packaged(file), true, file)
    }
    assert.deepEqual(config.files.filter(file => !file.startsWith('!')), ['electron/main.cjs', 'electron/preload.js', 'electron/printpress.cjs', 'electron/printpress-discovery.cjs', 'electron/printpress-review.cjs', 'electron/external.cjs'])
  })
})
