/** 业务数据快照：只提交明确修改的部分，并校验其加载时的版本。 */
import { post, get } from './http.js'

let _data = null
let playerEdit = false
let playerCreate = false
let certificateEdit = false
let _loading = null
let generation = 0
let _queue = Promise.resolve()
const _pending = new Map()
const clone = value => JSON.parse(JSON.stringify(value))

function enqueue(operation) {
  const result = _queue.then(operation)
  _queue = result.catch(() => {})
  return result
}

// 同一轮中的页面、各 Store 合并为一个一致快照。在途请求只能复用已覆盖的段。
export async function load(sections) {
  const full = sections === undefined
  if (!full && (!Array.isArray(sections) || !sections.length ||
      sections.some(key => typeof key !== 'string' || !/^[a-zA-Z]+$/.test(key)))) {
    throw new Error('请指定有效的数据段')
  }
  let request = _loading
  if (!request || (request.started && !request.full &&
      (full || sections.some(key => !request.keys.has(key))))) {
    request = { started: false, full, keys: new Set(sections), generation }
    _loading = request
    request.promise = enqueue(async () => {
      if (generation !== request.generation) throw new Error('登录状态已改变，请重新加载')
      request.started = true
      const query = request.full ? '' : '?sections=' + [...request.keys].sort().join(',')
      const result = await get('/api/data/load' + query)
      if (generation !== request.generation) throw new Error('登录状态已改变，请重新加载')
      if (result.success === false) throw new Error(result.message || '加载数据失败')
      const data = result.data || result
      if (!data || Array.isArray(data) || typeof data !== 'object' || !data._revisions) {
        throw new Error('服务器未返回有效的数据版本，请重新启动服务后重试')
      }
      if (request.full || request.keys.has('players')) {
        playerEdit = result.playerEdit === true && Array.isArray(data.players)
        playerCreate = result.playerCreate === true && Array.isArray(data.players)
      }
      if (request.full || request.keys.has('certificates')) {
        certificateEdit = result.certificateEdit === true && Array.isArray(data.certificates)
      }
      if (request.full) {
        _data = data
        return clone(data)
      }
      _data ??= { _revisions: {} }
      for (const key of request.keys) {
        // 权限收回时，响应可能省略整个段或只返回只读字典，绝不能保留旧版本。
        if (Object.hasOwn(data, key)) _data[key] = data[key]
        else delete _data[key]
        if (Object.hasOwn(data._revisions, key)) _data._revisions[key] = data._revisions[key]
        else delete _data._revisions[key]
      }
    }).finally(() => { if (_loading === request) _loading = null })
  } else if (!request.started) {
    if (full) request.full = true
    else for (const key of sections) request.keys.add(key)
  }
  // 按段加载仅预填缓存，调用者通过 getData 获取副本，避免额外深拷贝整份快照。
  const data = await request.promise
  return full ? data : undefined
}

// Compact views never replace writable snapshots. An older server ignores
// the view parameter and returns a full snapshot, handled by the legacy path.
export function loadPlayerView(choicesOnly = false, playerId) {
  const session = generation
  const view = choicesOnly ? 'playerChoices' : 'roster'
  const sections = choicesOnly ? 'organizations,projects' : 'config,materialTypes,organizations,players,projects'
  return enqueue(async () => {
    if (session !== generation) throw new Error('登录状态已改变，请重新加载')
    const editing = playerId !== undefined
    if (editing && (!choicesOnly || typeof playerId !== 'string' || !playerId.trim())) {
      throw new Error('缺少有效的选手编号')
    }
    const target = editing ? '&playerId=' + encodeURIComponent(playerId) : ''
    const result = await get('/api/data/load?sections=' + sections + '&view=' + view + target)
    if (session !== generation) throw new Error('登录状态已改变，请重新加载')
    if (!result.view && result.data?._revisions) return null
    const data = result.data
    if (!result.success || result.view !== view || !Array.isArray(data?.projects) ||
        !Array.isArray(data.organizations) || (data.artCategories != null && !Array.isArray(data.artCategories)) ||
        (!choicesOnly && (!Array.isArray(data.players) ||
        !Array.isArray(data.materialTypes) || !data.stageMaterials))) {
      throw new Error('选手视图加载失败，请刷新后重试')
    }
    if (editing) {
      // Older servers expose only choices. Only negotiate the legacy editor
      // when neither the single-row field nor its capability was advertised.
      if (!Object.hasOwn(result, 'playerEdit') && !Object.hasOwn(data, 'player') && result.playerCreate === true) return null
      if (result.playerEdit !== true) throw new Error('没有编辑选手权限')
      if (data.player?.id !== playerId) throw new Error('选手不存在或编号不一致，请返回列表')
    }
    _data ??= { _revisions: {} }
    playerCreate = result.playerCreate === true
    return { ...data, canDelete: result.playerDelete === true, canCreate: playerCreate }
  })
}

export function clearData() {
  generation++
  playerEdit = playerCreate = certificateEdit = false
  _queue = Promise.resolve()
  _data = null
  _loading = null
  _pending.clear()
}

export function getData(key) {
  if (key === undefined) return clone(_data ?? {})
  return clone(_data?.[key] ?? [])
}

/** Store 应在加载数据时保存此版本，不能在保存前取别的页面刷新后的版本。 */
export function getRevision(key) {
  return _data?._revisions?.[key]
}

export function setData(key, value, revision = getRevision(key)) {
  if (!_data || typeof revision !== 'string' || !revision) {
    throw new Error('数据尚未成功加载，请刷新后重试；本次修改尚未保存')
  }
  if (!Object.hasOwn(_data._revisions, key)) throw new Error(`不支持保存的数据类型：${key}`)
  const entry = { value: clone(value), revision }
  _pending.set(key, entry)
}

export async function save(fieldDefaults, costEstimate) {
  if (!_data) throw new Error('数据尚未成功加载，已中止保存')
  // 在调用时冻结这次修改，避免排队过程中被其他页面的修改或加载替换。
  const estimate = costEstimate && { projectId: costEstimate.projectId, sourceVersion: costEstimate.sourceVersion }
  if (estimate && (fieldDefaults || !_pending.has('finances'))) throw new Error('请单独保存项目测算')
  const batch = estimate ? new Map([['finances', _pending.get('finances')]]) : new Map(_pending)
  for (const [key, entry] of batch) {
    if (_pending.get(key) === entry) _pending.delete(key)
  }
  // Keep the optional form definition in this exact save, never in a future pending batch.
  if (fieldDefaults) {
    const { key, value, revision } = fieldDefaults
    if (!revision || !_data._revisions[key]) throw new Error('常用字段尚未加载，请刷新后再试')
    batch.set(key, { value: clone(value), revision })
  }
  if (!batch.size) return { success: true, _revisions: { ..._data._revisions } }
  _loading = null
  const session = generation
  return enqueue(async () => {
    if (session !== generation) throw new Error('登录状态已改变，请重新加载')
    const payload = { _snapshot: true, _revisions: {} }
    if (estimate) payload._costEstimate = estimate
    for (const [key, entry] of batch) {
      payload[key] = entry.value
      payload._revisions[key] = entry.revision
    }
    const result = await post('/api/data/save', payload)
    if (session !== generation) throw new Error('登录状态已改变，请重新加载')
    if (!result.success) throw new Error(result.message || '保存失败，未修改服务端数据')
    // 缓存只记录已提交的数据；值和版本一起更新，避免在途加载留下旧值配新版本。
    for (const [key, entry] of batch) {
      _data[key] = entry.value
      if (result._revisions?.[key]) _data._revisions[key] = result._revisions[key]
    }
    return result
  })
}

export function supportsPlayerEdit() {
  return playerEdit
}

export function supportsPlayerCreate() {
  return playerCreate
}

export function supportsCertificateEdit() {
  return certificateEdit
}

function writeRow(section, command, args, verify) {
  const input = clone(args)
  const session = generation
  _loading = null
  return enqueue(async () => {
    if (session !== generation || !_data) throw new Error('登录状态已改变，请重新加载')
    const result = await post('/api/data/save', { [command]: input })
    if (session !== generation || !_data) throw new Error('登录状态已改变，请重新加载')
    if (!result?.success) throw new Error(result?.message || '保存失败，请刷新后核对')
    // 单条回执不能为另一窗口的其他行背书，下次批量操作必须重新核对整段版本。
    delete _data[section]
    delete _data._revisions[section]
    if (section === 'players' && input._fieldDefaults) {
      delete _data.playerFieldDefaults
      delete _data._revisions.playerFieldDefaults
    }
    const saved = verify(result, input)
    if (!saved) throw new Error('无法确认保存结果，请刷新后核对')
    return saved
  })
}

function playerCommand(args, defaults) {
  if (!defaults) return args
  const { value, revision } = defaults
  return { ...args, _fieldDefaults: { value, revision } }
}

export function savePlayerEdit(before, changes, defaults) {
  return writeRow('players', '_playerEdit', playerCommand({ before, changes }, defaults), ({ player }, input) =>
    player?.id === input.before.id && player)
}

export function createPlayer(fields, defaults) {
  return writeRow('players', '_playerCreate', playerCommand(fields, defaults), ({ player }) => player?.id && player)
}

export function deleteRosterPlayers(selection) {
  return writeRow('players', '_playerDelete', selection, ({ deleted }, input) =>
    Array.isArray(deleted) && deleted.length === input.length &&
    deleted.every((id, index) => id === input[index].id) && deleted)
}

export function saveCertificateEdit(before, changes) {
  return writeRow('certificates', '_certificateEdit', { before, changes }, ({ certificate }, input) =>
    certificate?.certNumber === input.before.certNumber &&
    (certificate.sessionId || 'legacy-import') === (input.before.sessionId || 'legacy-import') && certificate)
}

export function isLoaded(key) {
  return _data !== null && (key === undefined || Object.hasOwn(_data, key))
}
