import { defineStore } from 'pinia'
import { ref } from 'vue'
import * as dataService from '../services/dataService.js'
import { useAuditLogStore } from './auditLog'
import { get, post } from '../services/http.js'

const playerSections = ['players', 'config', 'materialTypes', 'projects', 'organizations']
const scanBatchSize = 500

// 扫描结果仅用于展示，不能参与数据库原始行比对。
function persistedPlayer(player) {
  const row = { ...player }
  for (const key of ['materials', 'missingMaterials', 'missingCount', 'missingTypes', 'scanState']) delete row[key]
  return row
}

function materialRequirements(stageMaterials, materialTypes) {
  const orgByType = new Map()
  for (const type of materialTypes) {
    // 同名配置沿用首次匹配的规则。
    if (!orgByType.has(type.name)) orgByType.set(type.name, type.orgId)
  }
  return player => {
    const rules = stageMaterials[player.stage]
    if (!Array.isArray(rules)) return []
    return rules.filter(name => {
      const orgId = orgByType.get(name)
      return !orgId || orgId === player.orgId
    })
  }
}

function historicalMaterials(player) {
  const history = Array.isArray(player.stageHistory) ? player.stageHistory : (Array.isArray(player.history) ? player.history : [])
  const current = history.find(item => item.stage === player.stage)
  return Array.isArray(current?.materials)
    ? current.materials.filter(Boolean).map(item => ({ ...item, stage: item.stage || current.stage }))
    : (Array.isArray(player.materials) ? player.materials : [])
}

/** 扫描成功（包括空数组）以磁盘为准，失败时才使用当前阶段的历史资料。 */
function materialStatus(player, requiredTypes, scanResult) {
  const scanned = scanResult?.success === true && Array.isArray(scanResult.materials)
  const materials = (scanned ? scanResult.materials : historicalMaterials(player))
    .filter(item => item && (!item.playerId || String(item.playerId) === String(player.id)))
    .map(item => ({
      ...item,
      type: item.type || item.materialType || '',
      name: item.file_name || item.name || '',
      uploadDate: item.upload_date || item.uploadDate || '',
      stage: item.stage || ''
    }))
  const uploadedTypes = new Set(materials
    .filter(item => !item.stage || item.stage === player.stage)
    .map(item => item.type))
  const missingTypes = requiredTypes.filter(type => !uploadedTypes.has(type))
  return { materials, requiredTypes, missingTypes, missingCount: missingTypes.length, missingMaterials: missingTypes.length > 0, scanned }
}

export const resolvePlayerMaterialStatus = (player, stageMaterials = {}, materialTypes = [], scanResult = null) => {
  const required = materialRequirements(stageMaterials, materialTypes)
  return materialStatus(player, required(player), scanResult)
}

async function scanPlayerFiles(names, owners) {
  try {
    if (names.length === 1 && owners[0].length <= 1) {
      const id = owners[0][0] ? '&playerId=' + encodeURIComponent(owners[0][0]) : ''
      return [await get(`/api/scan-player-files?name=${encodeURIComponent(names[0])}${id}`)]
    }
    const result = await post('/api/scan-player-files', { names, owners })
    if (result.success && Array.isArray(result.results) && result.results.length === names.length) {
      return result.results
    }
  } catch (e) {
    console.warn('扫描选手文件失败，降级到数据检查:', e)
  }
  // 整批失败或返回条数不符时，不将其他人的资料错配给选手。
  return []
}

export const usePlayerStore = defineStore('player', () => {
  const players = ref([])
  const currentPlayer = ref(null)
  const loading = ref(false)
  const loaded = ref(false)
  let revision = null
  let singleEdit = false
  const error = ref(null)
  let mutationQueue = Promise.resolve()
  const mutate = operation => {
    const result = mutationQueue.then(operation)
    mutationQueue = result.catch(() => {})
    return result
  }

  const readPlayers = async () => {
    loaded.value = false
    loading.value = true
    error.value = null
    try {
      await dataService.load(playerSections)
      players.value = dataService.getData('players') || []
      invalidateMissingMaterialsCache()
      revision = dataService.getRevision('players')
      singleEdit = dataService.supportsPlayerEdit()
      loaded.value = true
      return true
    } catch (e) {
      console.error('加载选手失败:', e)
      error.value = e.message
      return false
    } finally {
      loading.value = false
    }
  }

  const loadPlayers = () => mutate(readPlayers)

  const ensureLoaded = async () => {
    if (!loaded.value) await readPlayers()
    if (!loaded.value) throw new Error(error.value || '数据加载失败，无法保存，请重试')
  }

  const persist = async (candidate, defaults) => {
    dataService.setData('players', candidate, revision)
    const result = await dataService.save(defaults)
    revision = result._revisions?.players ?? revision
    // 整段保存返回版本号，重新加载后才有包含数据库默认字段的原始行。
    singleEdit = false
    players.value = candidate
    if (currentPlayer.value) {
      currentPlayer.value = players.value.find(p => p.id === currentPlayer.value.id) || null
    }
  }

  const getPlayerById = (id) => {
    if (!id) return null
    return players.value.find(p => String(p.id) === String(id))
  }

  const setCurrentPlayer = (player) => {
    currentPlayer.value = player
  }

  const savePlayer = (playerData, defaults, original) => mutate(async () => {
    const isNew = !playerData.id
    if (original !== undefined && (isNew || original?.id !== playerData.id))
      throw new Error('选手编号已变化，请刷新后重试')
    if (!original && (!isNew || !dataService.supportsPlayerCreate?.())) await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      let saved
      if (isNew && dataService.supportsPlayerCreate?.()) {
        const fields = persistedPlayer(playerData)
        for (const key of ['id', 'createdAt', 'updatedAt']) delete fields[key]
        saved = await dataService.createPlayer(fields, defaults)
        revision = null
        if (loaded.value) players.value.push(saved)
      } else if (original || (!isNew && singleEdit)) {
        const index = players.value.findIndex(p => p.id === playerData.id)
        if (!original && index === -1) throw new Error('选手不存在，请刷新后重试')
        // Compare the exact row the form opened, even if a list refreshed during editing.
        const before = original ?? persistedPlayer(players.value[index])
        const changes = persistedPlayer(playerData)
        for (const key of ['id', 'createdAt', 'updatedAt']) delete changes[key]
        saved = await dataService.savePlayerEdit(before, changes, defaults)
        revision = null
        if (index !== -1) players.value[index] = saved
        if (currentPlayer.value?.id === saved.id) currentPlayer.value = saved
      } else {
        if (revision === null && !await readPlayers()) throw new Error(error.value || '重新加载名单失败')
        loading.value = true
        const now = new Date().toISOString()
        const record = { ...playerData, updatedAt: now }
        const candidate = [...players.value]
        if (isNew) {
          record.id = `pl${Date.now()}`
          record.createdAt = now
          candidate.push(record)
        } else {
          const index = players.value.findIndex(p => p.id === playerData.id)
          if (index === -1) throw new Error('选手不存在，请刷新后重试')
          candidate[index] = { ...players.value[index], ...record }
        }
        await persist(candidate, defaults)
        saved = getPlayerById(record.id)
      }

      invalidateMissingMaterialsCache()

      try {
        const auditStore = useAuditLogStore()
        await auditStore.addLog({
          action: isNew ? 'create_player' : 'update_player',
          actionType: isNew ? 'create' : 'update',
          target: '选手',
          description: `${isNew ? '创建' : '更新'}选手"${playerData.name || '未命名'}"`
        })
      } catch (e) {
        console.warn('记录审计日志失败:', e)
      }

      return saved
    } catch (e) {
      console.error('保存选手失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })

  const updatePlayer = async (id, playerData) => {
    return savePlayer({ ...playerData, id })
  }

  const deletePlayer = id => deletePlayers([id])

  const deletePlayers = (ids, rosterRows = null) => mutate(async () => {
    if (!rosterRows) await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      const selected = new Set(ids)
      let removed
      if (rosterRows) {
        removed = rosterRows.filter(player => selected.has(player.id))
        if (removed.length !== ids.length || removed.some(player => !player.rowVersion)) {
          throw new Error('选手已变更，请刷新后核对')
        }
        await dataService.deleteRosterPlayers(removed.map(({ id, rowVersion }) => ({ id, rowVersion })))
        revision = null
        loaded.value = false
        players.value = []
        currentPlayer.value = null
      } else {
        removed = await removeFromSnapshot(selected)
      }

      invalidateMissingMaterialsCache()
      for (const player of removed) {
        try {
          await useAuditLogStore().addLog({
            action: 'delete_player',
            actionType: 'delete',
            target: '选手',
            description: `删除选手"${player.name || '未命名'}"`
          })
        } catch (e) {
          console.warn('记录审计日志失败:', e)
        }
      }
    } catch (e) {
      console.error('删除选手失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })

  const removeFromSnapshot = async selected => {
    if (revision === null) {
      const fingerprint = () => JSON.stringify(players.value.filter(row => selected.has(row.id)).map(persistedPlayer))
      const expected = fingerprint()
      if (!await readPlayers()) throw new Error(error.value || '重新加载名单失败')
      loading.value = true
      if (fingerprint() !== expected) throw new Error('选手已变更，请重新核对后删除')
    }
    const removed = []
    const remaining = []
    for (const player of players.value) {
      if (selected.has(player.id)) removed.push(player)
      else remaining.push(player)
    }
    if (removed.length) await persist(remaining)
    return removed
  }

  const getPlayersByOrg = (orgId) => {
    return players.value.filter(p => p.orgId === orgId)
  }

  const getPlayersByProject = (projectId) => {
    return players.value.filter(p => p.projectId === projectId)
  }

  const getPlayerStats = () => {
    return { total: players.value.length }
  }

  // 计算缺失资料的选手（带缓存，5 秒内不重复计算）
  let missingMaterialsCache = null
  let missingMaterialsCacheTime = 0

  const getPlayerMaterialStatus = (player, scanResult = null) => {
    const config = dataService.getData('config') || {}
    return resolvePlayerMaterialStatus(player, config.stageMaterials || {}, dataService.getData('materialTypes') || [], scanResult)
  }

  const applyMaterialStatus = (player, status) => {
    player.missingMaterials = status.missingMaterials
    player.missingCount = status.missingCount
    player.missingTypes = status.missingTypes
    player.scanState = !status.requiredTypes?.length ? 'unconfigured' : status.scanned ? 'scanned' : 'failed'
  }

  const refreshPlayerMaterials = async (player) => {
    if (!dataService.isLoaded('materialTypes')) await dataService.load(playerSections)
    const [scanResult] = await scanPlayerFiles([player.name], [[String(player.id || '')].filter(Boolean)])
    const status = getPlayerMaterialStatus(player, scanResult)
    player.materials = status.materials
    applyMaterialStatus(player, status)
    invalidateMissingMaterialsCache()
    return status
  }

  // 一次读取整份资料规则。姓名目录兼容旧档，新整理的文件按选手 ID 分开计算。
  const refreshMissingMaterials = async (list, isCurrent = () => true, rules = null) => {
    if (!rules && !dataService.isLoaded('materialTypes')) await dataService.load(playerSections)
    // The compact view owns fresh rows and carries no stale scan flags.
    if (rules && !Object.keys(rules.stageMaterials).length) return 0
    const required = materialRequirements(
      rules?.stageMaterials ?? dataService.getData('config')?.stageMaterials ?? {},
      rules?.materialTypes ?? dataService.getData('materialTypes') ?? []
    )
    const byName = new Map()
    for (const player of list) {
      const types = required(player)
      if (!types.length) {
        applyMaterialStatus(player, { missingMaterials: false, missingCount: 0, missingTypes: [] })
        continue
      }
      if (!byName.has(player.name)) byName.set(player.name, [])
      byName.get(player.name).push({ player, types })
    }
    const names = [...byName.keys()]
    let total = 0
    for (let i = 0; i < names.length; i += scanBatchSize) {
      const batch = names.slice(i, i + scanBatchSize)
      const owners = batch.map(name => byName.get(name).map(({ player }) => String(player.id || '')).filter(Boolean))
      const results = await scanPlayerFiles(batch, owners)
      if (!isCurrent()) return
      batch.forEach((name, index) => {
        for (const { player, types } of byName.get(name)) {
          const status = materialStatus(player, types, results[index])
          player.materials = status.materials
          applyMaterialStatus(player, status)
          if (status.missingMaterials) total++
        }
      })
    }
    return total
  }

  const calculateMissingMaterials = async () => {
    await ensureLoaded()
    if (missingMaterialsCache && Date.now() - missingMaterialsCacheTime < 5000) {
      return missingMaterialsCache
    }

    const list = players.value
    await refreshMissingMaterials(list)
    if (list !== players.value) return calculateMissingMaterials()
    const missingPlayers = list.filter(p => p.missingMaterials).map(player => ({
      id: player.id, name: player.name, stage: player.stage, category: player.category,
      missingCount: player.missingCount, missingTypes: player.missingTypes
    }))
    missingMaterialsCache = { total: missingPlayers.length, players: missingPlayers }
    missingMaterialsCacheTime = Date.now()
    return missingMaterialsCache
  }

  const invalidateMissingMaterialsCache = () => {
    missingMaterialsCache = null
    missingMaterialsCacheTime = 0
  }

  const getMissingMaterialsCount = async () => {
    const result = await calculateMissingMaterials()
    return result.total
  }

  const getMissingMaterialsPlayers = async () => {
    const result = await calculateMissingMaterials()
    return result.players
  }

  return {
    players,
    currentPlayer,
    loading,
    loaded,
    error,
    loadPlayers,
    getPlayerById,
    setCurrentPlayer,
    savePlayer,
    updatePlayer,
    deletePlayer,
    deletePlayers,
    getPlayersByOrg,
    getPlayersByProject,
    getPlayerStats,
    calculateMissingMaterials,
    getPlayerMaterialStatus,
    refreshPlayerMaterials,
    refreshMissingMaterials,
    invalidateMissingMaterialsCache,
    getMissingMaterialsCount,
    getMissingMaterialsPlayers
  }
})
