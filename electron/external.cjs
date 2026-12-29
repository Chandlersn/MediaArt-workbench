// Private loopback transport between the local stdio adapter and one desktop session.
// No HTTP endpoint, shell, application login token or generic IPC channel is exposed.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const net = require('node:net')
const { randomUUID, randomBytes } = require('node:crypto')

const tools = new Set(['mediaart_list_projects', 'mediaart_list_batches', 'mediaart_project_progress',
  'mediaart_project_tasks', 'mediaart_project_risks', 'mediaart_check_materials', 'mediaart_check_certificates', 'mediaart_open_review',
  'mediaart_list_libraries', 'mediaart_library_schema', 'mediaart_prepare_entries', 'mediaart_entry_status'])
const failure = (code, message) => ({ success: false, code, message })

function endpointPath(packaged) {
  const base = process.platform === 'win32' && process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'state')
  return path.join(base, 'MediaArt-workbench', 'connect', packaged ? 'desktop.json' : 'dev.json')
}

function listenLocal(file, dispatch, disconnect) {
  const secret = randomBytes(32).toString('hex')
  const sockets = new Set()
  let stopped = false
  const server = net.createServer(socket => {
    if (stopped || sockets.size >= 12) return socket.destroy()
    sockets.add(socket)
    const connection = randomUUID()
    let request = '', requestBytes = 0, running = false, timer
    socket.setEncoding('utf8')
    socket.setTimeout(5000, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      clearTimeout(timer)
      sockets.delete(socket)
      disconnect(connection)
    })
    socket.on('data', chunk => {
      requestBytes += Buffer.byteLength(chunk)
      if (running || requestBytes > 64 * 1024) return socket.destroy()
      request += chunk
      const split = request.indexOf('\n')
      if (split < 0) return
      if (split !== request.length - 1) return socket.destroy()
      let packet
      try { packet = JSON.parse(request) } catch { return socket.destroy() }
      request = ''
      if (packet?.secret !== secret) return socket.destroy()
      const { name, args } = packet
      if (name !== 'mediaart_prepare_entries' && requestBytes > 16 * 1024) return socket.destroy()
      requestBytes = 0
      if (name === '_ping') return socket.end('{"success":true,"protocol":1}\n')
      if (!tools.has(name) || !args || typeof args !== 'object' || Array.isArray(args)) return socket.destroy()
      running = true
      socket.setTimeout(0)
      timer = setTimeout(() => socket.destroy(), 55000)
      const complete = value => {
        clearTimeout(timer)
        if (socket.destroyed) return
        running = false
        socket.setTimeout(15 * 60 * 1000)
        const payload = JSON.stringify(value)
        socket.write((Buffer.byteLength(payload) > 1024 * 1024
          ? JSON.stringify(failure('TOO_LARGE', '统计结果过大，请缩小范围。')) : payload) + '\n')
      }
      try { dispatch({ connection, name, args }, complete) } catch { socket.destroy() }
    })
  })
  server.on('error', () => { console.warn('本机 MCP 连接不可用，工作台仍可正常使用。') })
  server.listen(0, '127.0.0.1', () => {
    if (stopped) return server.close()
    const temp = file + '.' + randomUUID()
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      fs.writeFileSync(temp, JSON.stringify({ port: server.address().port, secret }), { mode: 0o600, flag: 'wx' })
      fs.renameSync(temp, file)
    } catch {
      try { fs.unlinkSync(temp) } catch { /* Nothing published. */ }
      console.warn('无法发布本机 MCP 连接信息。')
      server.close()
    }
  })
  return () => {
    if (stopped) return
    stopped = true
    for (const socket of sockets) socket.destroy()
    if (server.listening) server.close()
    try {
      if (JSON.parse(fs.readFileSync(file, 'utf8')).secret === secret) fs.unlinkSync(file)
    } catch { /* A stale descriptor is harmless after the socket closes. */ }
  }
}

function install({ app, ipcMain, window, trusted }) {
  const pending = new Map()
  const contents = window.webContents
  const ready = () => !window.isDestroyed() && trusted({ sender: contents, senderFrame: contents.mainFrame })
  const stop = listenLocal(endpointPath(app.isPackaged), (entry, complete) => {
    if (!ready()) return complete(failure('NOT_READY', '请等工作台首页加载后再试。'))
    const id = randomUUID()
    pending.set(id, { ...entry, complete })
    contents.send('external-tool', { id, ...entry })
  }, connection => {
    for (const [id, entry] of pending) if (entry.connection === connection) pending.delete(id)
    if (ready()) contents.send('external-tool', { connection, closed: true })
  })

  function receive(event, id, result) {
    const item = pending.get(id)
    if (!item || !trusted(event) || event.sender !== contents) return
    pending.delete(id)
    if (result?.success === true && ((item.name === 'mediaart_open_review' && result.reviewOpened) ||
        (item.name === 'mediaart_prepare_entries' && result.status === 'pending' && result.saved === false))) {
      if (window.isMinimized()) window.restore()
      window.show()
      window.focus()
    }
    item.complete(result)
  }
  function focus(event, id) {
    if (!pending.has(id) || !trusted(event) || event.sender !== contents) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }
  ipcMain.on('external-tool-result', receive)
  ipcMain.on('external-tool-focus', focus)
  function close() {
    stop()
    pending.clear()
    ipcMain.removeListener('external-tool-result', receive)
    ipcMain.removeListener('external-tool-focus', focus)
    app.removeListener('before-quit', close)
  }
  app.once('before-quit', close)
  window.once('closed', close)
}

module.exports = { install, listenLocal, endpointPath }
