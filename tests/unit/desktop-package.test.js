import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { getFileMatchers } = require('app-builder-lib/out/fileMatcher.js')
const config = require('../../package.json').build

describe('Desktop distribution', () => {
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
      'scripts/init_admin.py', 'dist/index.html', 'dist/js/app.js']) {
      assert.equal(packaged(file), true, file)
    }
    assert.deepEqual(config.files.filter(file => !file.startsWith('!')), ['electron/main.cjs', 'electron/preload.js'])
  })
})
