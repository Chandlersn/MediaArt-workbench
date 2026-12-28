// Windows discovery is passive. Only the native picker may set a manual executable.
const { promises: fs } = require('node:fs')
const path = require('node:path').win32
const execFile = require('node:util').promisify(require('node:child_process').execFile)

const program = '批印坊.exe'
const local = file => typeof file === 'string' && /^[a-z]:[\\/]/i.test(file) && !file.includes('\0')
const supported = file => local(file) && path.basename(file).toLowerCase() === program
const ttl = 60000

// Only query fixed local registry branches, without interpolating page or registry data into code.
const registryQuery = String.raw`
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
foreach ($hive in 'HKCU:\Software','HKLM:\Software','HKLM:\Software\WOW6432Node') {
  $base = "$hive\Microsoft\Windows\CurrentVersion"
  (Get-ItemProperty -LiteralPath "$base\App Paths\批印坊.exe").'(default)'
  Get-ItemProperty -Path "$base\Uninstall\*" | Where-Object {
    $_.DisplayName -match '^(批印坊|PrintPress)(\s|$)' -or $_.PSChildName -eq 'printpress'
  } | ForEach-Object {
    if ($_.InstallLocation) { $_.InstallLocation.Trim('"').TrimEnd('\') + '\批印坊.exe' }
    if ($_.DisplayIcon) { ($_.DisplayIcon -replace ',\s*-?\d+$','').Trim('"') }
  }
}
exit 0`

async function registry(env) {
  if (!local(env.SystemRoot)) return []
  const ps = path.join(env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const { stdout } = await execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', registryQuery], {
    windowsHide: true, timeout: 4000, maxBuffer: 65536, encoding: 'utf8', shell: false
  })
  return stdout.split(/\r?\n/).map(line => line.trim()).filter(supported).slice(0, 24)
}

async function inspect(file) {
  if (!supported(file)) return null
  try {
    const exe = await fs.realpath(file)
    if (!supported(exe) || !(await fs.stat(exe)).isFile()) return null
    const archive = path.join(path.dirname(exe), 'resources', 'app.asar')
    const manifest = path.join(archive, 'package.json')
    const cli = path.join(archive, 'bin', 'pp.cjs')
    if ((await fs.stat(manifest)).size > 1024 * 1024) return null
    const pkg = JSON.parse(await fs.readFile(manifest, 'utf8'))
    if (pkg.name !== 'printpress' || typeof pkg.version !== 'string' || !pkg.version ||
        !(await fs.stat(cli)).isFile()) return null
    return { exe, cli, version: pkg.version }
  } catch { return null }
}

function shortcuts(app, env) {
  const links = []
  function add(base, ...parts) {
    if (local(base)) links.push(path.join(base, ...parts, '批印坊.lnk'))
  }
  try { add(app.getPath('desktop')) } catch { /* Redirected or unavailable desktop. */ }
  add(env.PUBLIC, 'Desktop')
  for (const base of [env.APPDATA, env.ProgramData]) {
    for (const group of ['', '批印坊', 'printpress']) {
      add(base, 'Microsoft', 'Windows', 'Start Menu', 'Programs', group)
    }
  }
  return links
}

async function discover({ app, shell, env, readRegistry, check, exists }, pref, rescan) {
  if (pref.mode === 'disabled') return { available: false, mode: pref.mode, reason: 'disabled' }
  const seen = new Set()
  const candidate = async (file, source) => {
    if (!supported(file) || seen.has(file.toLowerCase())) return
    seen.add(file.toLowerCase())
    const tool = await check(file)
    if (tool) return { ...tool, available: true, mode: pref.mode, source }
  }
  if (pref.mode === 'manual') {
    return await candidate(pref.exe, 'manual') ||
      { available: false, mode: 'manual', reason: 'missing', exe: pref.exe }
  }
  if (!rescan) {
    const previous = await candidate(pref.exe, 'remembered')
    if (previous) return previous
  }
  for (const link of shortcuts(app, env)) {
    try {
      if (!await exists(link)) continue
      const tool = await candidate(shell.readShortcutLink(link).target,
        /\\Start Menu\\/i.test(link) ? 'start' : 'desktop')
      if (tool) return tool
    } catch { /* A missing or broken link is not fatal. */ }
  }
  for (const base of [local(env.LOCALAPPDATA) && path.join(env.LOCALAPPDATA, 'Programs'),
    env.ProgramFiles, env['ProgramFiles(x86)']]) {
    if (!local(base)) continue
    for (const folder of ['printpress', '批印坊']) {
      const tool = await candidate(path.join(base, folder, program), 'standard')
      if (tool) return tool
    }
  }
  let incomplete = false
  try {
    for (const file of await readRegistry(env)) {
      const tool = await candidate(file, 'registry')
      if (tool) return tool
    }
  } catch { incomplete = true }
  return await candidate(pref.exe, 'remembered') ||
    { available: false, mode: 'auto', reason: incomplete ? 'incomplete' : 'absent' }
}

function createDiscovery({ app, shell, env = process.env, platform = process.platform,
  readRegistry = registry, check = inspect, exists = file => fs.access(file).then(() => true, () => false),
  storage = fs }) {
  const file = () => path.join(app.getPath('userData'), 'printpress-local.json')
  let cached, expires = 0, scanning, changing
  async function read() {
    try {
      const { mode, exe } = JSON.parse(await storage.readFile(file(), 'utf8'))
      if (mode === 'disabled') return { mode }
      if (['auto', 'manual'].includes(mode) && supported(exe)) return { mode, exe }
      if (mode === 'auto' && !exe) return { mode }
      return { mode: 'invalid' }
    } catch (e) { return { mode: e.code === 'ENOENT' ? 'auto' : 'invalid' } }
  }
  async function save(pref) {
    const dest = file()
    await storage.writeFile(dest + '.tmp', JSON.stringify(pref), { encoding: 'utf8', mode: 0o600 })
    await storage.rename(dest + '.tmp', dest)
  }
  function remember(tool) {
    cached = tool
    expires = Date.now() + ttl
    return tool
  }
  async function scan(rescan) {
    if (platform !== 'win32') return remember({ available: false, reason: 'unsupported' })
    const pref = await read()
    if (pref.mode === 'invalid') return remember({ available: false, mode: pref.mode, reason: 'config' })
    const tool = await discover({ app, shell, env, readRegistry, check, exists }, pref, rescan)
    if (tool.available && pref.mode === 'auto' && tool.exe !== pref.exe) {
      try { await save({ mode: 'auto', exe: tool.exe }) } catch { tool.warning = 'storage' }
    }
    return remember(tool)
  }
  async function resolve({ fresh = false, rescan = false } = {}) {
    if (changing) await changing
    if (scanning) return scanning
    if (!fresh && !rescan && cached && Date.now() < expires) return cached
    scanning = scan(rescan).finally(() => { scanning = null })
    return scanning
  }
  async function change(mode, selected) {
    if (changing || platform !== 'win32') return { error: 'busy' }
    changing = (async () => {
      if (scanning) await scanning
      if (mode === 'manual') {
        const tool = supported(selected) && await check(selected)
        if (!tool) return { error: 'invalid' }
        selected = tool.exe
      } else if (!['auto', 'disabled'].includes(mode)) return { error: 'invalid' }
      try { await save({ mode, exe: mode === 'manual' ? selected : undefined }) }
      catch { return { error: 'storage' } }
      cached = null
      await scan(false)
      return {}
    })().finally(() => { changing = null })
    return changing
  }
  async function status(options) {
    const { cli, ...publicStatus } = await resolve(options)
    return publicStatus
  }
  return { status, resolve, change }
}

module.exports = { createDiscovery }
