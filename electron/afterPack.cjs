// Build-time Python can come from a virtualenv. The installed application never uses it.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

module.exports = async function afterPack({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'win32') return
  const root = packager.projectDir
  const local = path.join(root, '.venv', 'Scripts', 'python.exe')
  const python = process.env.WORKBENCH_BUILD_PYTHON || (fs.existsSync(local) ? local : 'python.exe')
  execFileSync(python, ['-B', '-X', 'utf8', path.join(root, 'scripts', 'build_desktop_runtime.py'),
    path.join(appOutDir, 'resources')], { cwd: root, windowsHide: true, stdio: 'inherit' })
}
