import { defineStore } from 'pinia'
import { ref, shallowRef, computed } from 'vue'
import * as dataService from '../services/dataService.js'
import { useAuditLogStore } from './auditLog'

/** 默认编号模板与默认值（换项目/换赛事阶段可复用，存于 certSettings） */
const DEFAULT_SETTINGS = () => ({
  activeSessionId: '',
  sessionMeta: {}, // { [sessionId]: { name, createdAt, kind } }
  templates: {
    // 省赛：可放 {province}{code}{year}{seq}{seq:N} 变量
    province: '【{province}】{code}{year}{seq:4}',
    // 国赛
    national: 'Q{seq}'
  },
  defaults: {
    province: '川',
    code: 'CNRCSOV',
    year: new Date().getFullYear()
  }
})

const LEGACY_SESSION = 'legacy-import'
const SESSION_STORAGE_KEY = 'workbench_certificate_session'

// 当前查看批次属于本标签页的浏览偏好，不应要求写入证书权限。
const readSessionSelection = () => {
  try { return sessionStorage.getItem(SESSION_STORAGE_KEY) || '' } catch { return '' }
}
const rememberSessionSelection = (id) => {
  try {
    if (id) sessionStorage.setItem(SESSION_STORAGE_KEY, id)
    else sessionStorage.removeItem(SESSION_STORAGE_KEY)
  } catch { /* 浏览器禁止存储时仍可在当前页面切换 */ }
}

const normalizeSettings = (s) => {
  const base = DEFAULT_SETTINGS()
  if (!s || typeof s !== 'object') return base
  return {
    activeSessionId: s.activeSessionId || '',
    sessionMeta: (s.sessionMeta && typeof s.sessionMeta === 'object') ? s.sessionMeta : {},
    templates: {
      province: s.templates?.province || base.templates.province,
      national: s.templates?.national || base.templates.national
    },
    defaults: {
      province: s.defaults?.province || base.defaults.province,
      code: s.defaults?.code || base.defaults.code,
      year: s.defaults?.year || base.defaults.year
    }
  }
}

const genSessionId = () => 's-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7)

const isNational = (round) => {
  const r = round || ''
  return r === '全国展演' || r.includes('国赛') || r.includes('全国展演')
}

const validateNumberTemplate = (template) => {
  if (typeof template !== 'string' || !/\{seq(?::\d+)?\}/.test(template)) {
    throw new Error('编号模板必须包含 {seq} 或 {seq:N} 序号变量')
  }
  for (const match of template.matchAll(/\{seq:(\d+)\}/g)) {
    const width = Number(match[1])
    if (width < 1 || width > 20) throw new Error('序号补零位数必须在 1 到 20 之间')
  }
}

/** 把编号模板渲染为字符串：{province}{code}{year}{seq}{seq:N} */
const renderTemplate = (tpl, vars) => {
  return String(tpl).replace(/\{(\w+)(?::(\d+))?\}/g, (m, name, pad) => {
    if (name === 'seq') {
      const s = String(vars.seq ?? '')
      return pad ? s.padStart(Number(pad), '0') : s
    }
    if (name === 'province') return String(vars.province ?? '')
    if (name === 'code') return String(vars.code ?? '')
    if (name === 'year') return String(vars.year ?? '')
    return m // 未知占位符原样保留
  })
}

export const useCertificateStore = defineStore('certificate', () => {
  // 证书按不可变快照发布。修改时替换数组及改动的行，保留旧快照供失败回滚。
  const certificates = shallowRef([])
  const certSettings = ref(normalizeSettings(null))
  const activeSessionId = ref(readSessionSelection())
  const loading = ref(false)
  const loaded = ref(false)
  let operationQueue = Promise.resolve()
  const enqueue = (operation) => {
    const result = operationQueue.then(operation)
    operationQueue = result.catch(() => {})
    return result
  }
  let revisions = {}
  let patchedLedger = null
  let needsDefaults = false
  const fromServer = rows => rows.map(c => ({ ...c, sessionId: c.sessionId || LEGACY_SESSION }))
  const error = ref(null)
  const lastImport = ref(null)

  const AWARD_ORDER = ['特金奖', '金奖', '银奖', '铜奖', '退赛']

  // 分组和计数共用索引，切换批次时无需重新遍历全量证书。
  const rowsBySession = computed(() => {
    const groups = Object.create(null)
    for (const c of certificates.value) {
      const sid = c.sessionId || LEGACY_SESSION
      if (!groups[sid]) groups[sid] = []
      groups[sid].push(c)
    }
    return groups
  })
  const sessions = computed(() => {
    const groups = rowsBySession.value
    return Object.keys(groups).map(sid => {
      const meta = certSettings.value.sessionMeta?.[sid] || {}
      const name = meta.name || (sid === LEGACY_SESSION ? '历史导入' : `批次 ${sid.slice(-4)}`)
      return {
        id: sid,
        name,
        count: groups[sid].length,
        kind: meta.kind || (sid === LEGACY_SESSION ? 'legacy' : 'import'),
        createdAt: meta.createdAt || ''
      }
    }).sort((a, b) => {
      if (a.id === LEGACY_SESSION) return -1
      if (b.id === LEGACY_SESSION) return 1
      return (b.createdAt || '').localeCompare(a.createdAt || '')
    })
  })

  // 当前会话可见证书
  const visibleCertificates = computed(() => {
    const aid = activeSessionId.value || LEGACY_SESSION
    return rowsBySession.value[aid] || []
  })

  const templates = computed(() => certSettings.value.templates)
  const defaults = computed(() => certSettings.value.defaults)

  const selectAvailableSession = () => {
    const ids = sessions.value.map(s => s.id)
    const preferred = [activeSessionId.value, certSettings.value.activeSessionId]
    activeSessionId.value = preferred.find(id => id && ids.includes(id)) || ids[0] || ''
    rememberSessionSelection(activeSessionId.value)
  }

  const readCertificates = async () => {
    loaded.value = false
    loading.value = true
    error.value = null
    try {
      await dataService.load(['certificates', 'certSettings'])
      const raw = dataService.getData('certificates') || []
      // 旧数据（无 sessionId）统一归入 legacy 会话，保证可见、可切换
      certificates.value = fromServer(raw)
      patchedLedger = null
      needsDefaults = false
      certSettings.value = normalizeSettings(dataService.getData('certSettings'))
      selectAvailableSession()
      revisions = { certificates: dataService.getRevision('certificates'), certSettings: dataService.getRevision('certSettings') }
      loaded.value = true
      return true
    } catch (e) {
      console.error('加载证书失败:', e)
      error.value = e.message
      return false
    } finally {
      loading.value = false
    }
  }

  const loadCertificates = () => enqueue(readCertificates)

  const transaction = (operation, { keepOriginal = false } = {}) => enqueue(async () => {
    await ensureLoaded()
    // 设置中的 sessionMeta、templates、defaults 也必须整块替换。
    const before = {
      certificates: certificates.value,
      certSettings: { ...certSettings.value },
      activeSessionId: activeSessionId.value,
      lastImport: lastImport.value, needsDefaults
    }
    loading.value = true
    error.value = null
    try {
      const result = await operation()
      selectAvailableSession()
      return result
    } catch (e) {
      certificates.value = before.certificates
      certSettings.value = before.certSettings
      activeSessionId.value = before.activeSessionId
      lastImport.value = before.lastImport
      needsDefaults = before.needsDefaults
      // A retry after a conflict must compare against the same original row.
      // Reloading silently here would apply the stale draft over another operator's edit.
      loaded.value = keepOriginal
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })

  const ensureLoaded = async () => {
    if (!loaded.value) await readCertificates()
    if (!loaded.value) throw new Error(error.value || '证书数据加载失败，无法保存，请重试')
  }

  // A row reply covers only that row. Validate the last committed immutable ledger
  // before using a fresh revision to save a bulk edit, import or deletion.
  const verifyPatchedLedger = async () => {
    await dataService.load(['certificates'])
    const current = fromServer(dataService.getData('certificates'))
    if (JSON.stringify(current) !== JSON.stringify(patchedLedger)) {
      throw new Error('证书台账已被其他操作修改，请刷新核对后重试')
    }
    revisions.certificates = dataService.getRevision('certificates')
  }

  const persistSections = async (keys) => {
    if (patchedLedger && keys.includes('certificates')) await verifyPatchedLedger()
    const values = { certificates: certificates.value, certSettings: certSettings.value }
    for (const key of keys) dataService.setData(key, values[key], revisions[key])
    const result = await dataService.save()
    for (const key of keys) revisions[key] = result._revisions?.[key] ?? revisions[key]
    if (keys.includes('certificates')) {
      patchedLedger = null
      needsDefaults = true
    }
  }

  const getCertById = (certNumber, sessionId) => {
    const sid = sessionId || activeSessionId.value || LEGACY_SESSION
    return rowsBySession.value[sid]?.find(c => c.certNumber === certNumber) || null
  }

  const getCertsByProject = (projectId) => {
    if (!projectId) return []
    return certificates.value.filter(c => c.projectId === projectId)
  }

  const getCertsByOrg = (orgId) => {
    if (!orgId) return []
    return certificates.value.filter(c => c.orgId === orgId)
  }

  // 聚合统计：默认作用于当前会话；可按 award / certRound / language / packed 过滤
  const getCertStats = (filter = {}, source = visibleCertificates.value) => {
    let list = source
    if (filter.projectId) list = list.filter(c => c.projectId === filter.projectId)
    if (filter.orgId || filter.orgName) {
      list = list.filter(c =>
        (filter.orgId ? c.orgId === filter.orgId : false) ||
        (filter.orgName ? c.orgName === filter.orgName : false)
      )
    }
    // 奖项：空值按「未分类」处理，与下方 byAward 的分组口径保持一致
    if (filter.award) list = list.filter(c => (c.award || '未分类') === filter.award)
    if (filter.certRound) list = list.filter(c => c.certRound === filter.certRound)
    if (filter.language) list = list.filter(c => c.language === filter.language)
    if (filter.packed) list = list.filter(c => c.packed === filter.packed)
    if (filter.missingWorkName) list = list.filter(c => c.missingWorkName)

    const byAward = Object.create(null)
    const byRound = Object.create(null)
    const byLanguage = {}
    const byOrg = {}
    let packedCount = 0
    let unpackedCount = 0
    let missingWorkName = 0

    for (const c of list) {
      const award = c.award || '未分类'
      byAward[award] = (byAward[award] || 0) + 1
      const round = c.certRound || '未分类'
      byRound[round] = (byRound[round] || 0) + 1
      const lang = c.language || '未分类'
      byLanguage[lang] = (byLanguage[lang] || 0) + 1
      const org = c.orgName || '未归类'
      byOrg[org] = (byOrg[org] || 0) + 1
      if (c.packed === '已打包') packedCount++
      else if (c.packed === '未打包') unpackedCount++
      if (c.missingWorkName) missingWorkName++
    }

    const awardSorted = AWARD_ORDER
      .filter(a => byAward[a] != null)
      .map(a => ({ award: a, count: byAward[a] }))
      .concat(
        Object.keys(byAward)
          .filter(a => !AWARD_ORDER.includes(a))
          .map(a => ({ award: a, count: byAward[a] }))
      )

    const topOrgs = Object.keys(byOrg)
      .map(org => ({ org, count: byOrg[org] }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)

    return {
      total: list.length,
      byAward: awardSorted,
      byRound,
      byLanguage,
      byOrg: topOrgs,
      packed: packedCount,
      unpacked: unpackedCount,
      missingWorkName
    }
  }

  // 全量持久化（证书 + 编号规则/会话设置）
  const persistAll = async () => {
    await persistSections(['certificates', 'certSettings'])
  }

  // 导入：每次导入 = 一个新会话，互不合并；切换/删除会话由用户控制
  const importCertificates = (list, importMeta = {}) => transaction(async () => {
    await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      const sessionId = genSessionId()
      const sessionName = importMeta.sessionName || importMeta.fileName || `导入批次`
      const rows = (Array.isArray(list) ? list : [])
        .filter(r => r && r.certNumber)
        .map(r => ({ ...r, sessionId }))
      if (!rows.length) throw new Error('没有可导入的有效证书，请检查台账中的证书编号')
      certificates.value = certificates.value.concat(rows)
      certSettings.value.sessionMeta = {
        ...certSettings.value.sessionMeta,
        [sessionId]: { name: sessionName, createdAt: new Date().toISOString(), kind: 'import' }
      }
      certSettings.value.activeSessionId = sessionId
      activeSessionId.value = sessionId
      await persistAll()
      lastImport.value = {
        ...importMeta,
        at: new Date().toISOString(),
        count: rows.length,
        sessionId
      }
      try {
        const auditStore = useAuditLogStore()
        await auditStore.addLog({
          action: 'import_certificates',
          actionType: 'create',
          target: '证书',
          description: `导入证书数据 ${rows.length} 条（会话：${sessionName}；源文件：${importMeta.fileName || '未知'}）`
        })
      } catch (e) {
        console.warn('记录审计日志失败:', e)
      }
      return rows.length
    } catch (e) {
      console.error('保存证书失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })
  // 切换会话（仅改变可视范围，不触达数据）
  const switchSession = (id) => enqueue(async () => {
    await ensureLoaded()
    if (!id) return
    if (!sessions.value.some(session => session.id === id)) throw new Error('该证书批次已不存在，请刷新后重试')
    activeSessionId.value = id
    rememberSessionSelection(id)
  })
  // 删除会话：仅抹除该会话下的证书，其余会话不受影响
  const deleteSession = (id) => transaction(async () => {
    await ensureLoaded()
    if (!id) return 0
    loading.value = true
    try {
      const before = certificates.value.length
      certificates.value = certificates.value.filter(c => (c.sessionId || LEGACY_SESSION) !== id)
      const removed = before - certificates.value.length
      const meta = { ...certSettings.value.sessionMeta }
      delete meta[id]
      certSettings.value.sessionMeta = meta
      if (activeSessionId.value === id) {
        const remaining = sessions.value
        activeSessionId.value = remaining.length ? remaining[0].id : ''
        certSettings.value.activeSessionId = activeSessionId.value
      }
      await persistAll()
      return removed
    } catch (e) {
      console.error('删除会话失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })
  // 保存编号规则 / 默认值（持久化到后端 certSettings）
  const saveSettings = () => transaction(async () => {
    await ensureLoaded()
    await persistSections(['certSettings'])
  })
  const updateTemplateSettings = (patch) => transaction(async () => {
    await ensureLoaded()
    if (patch.templates) {
      const templates = { ...certSettings.value.templates, ...patch.templates }
      Object.values(templates).forEach(validateNumberTemplate)
      certSettings.value.templates = templates
    }
    if (patch.defaults) certSettings.value.defaults = { ...certSettings.value.defaults, ...patch.defaults }
    await persistSections(['certSettings'])
  })
  // 单条 upsert（手动修正）
  const saveCert = (certData) => transaction(async () => {
    await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      const now = new Date().toISOString()
      const sid = certData.sessionId || activeSessionId.value || LEGACY_SESSION
      const idx = certificates.value.findIndex(c => c.certNumber === certData.certNumber && (c.sessionId || LEGACY_SESSION) === sid)
      const merged = { ...certData, sessionId: sid, updatedAt: now }
      const next = certificates.value.slice()
      if (idx >= 0) {
        next[idx] = merged
      } else {
        merged.createdAt = merged.createdAt || now
        next.push(merged)
      }
      certificates.value = next
      await persistSections(['certificates'])
      return merged
    } catch (e) {
      console.error('保存证书失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })
  const updateCert = (certNumber, patch, sessionId, position) => transaction(async () => {
    const sid = sessionId || activeSessionId.value || LEGACY_SESSION
    const matches = c => c?.certNumber === certNumber && (c.sessionId || LEGACY_SESSION) === sid
    const fast = dataService.supportsCertificateEdit?.()
    if (fast && needsDefaults) {
      // After a bulk insert the server may have filled in missing columns or timestamps.
      await dataService.load(['certificates'])
      if (dataService.getRevision('certificates') !== revisions.certificates) {
        throw new Error('证书台账已变化，请重新加载')
      }
      certificates.value = fromServer(dataService.getData('certificates'))
      needsDefaults = false
    }
    const rows = certificates.value
    const idx = Number.isInteger(position) && matches(rows[position]) ? position : rows.findIndex(matches)
    if (idx < 0) return null
    const before = rows[idx]
    const next = rows.slice()
    if (fast) {
      const changes = {}
      for (const key of ['playerName', 'groupName', 'award', 'certRound', 'workName', 'instructor',
        'language', 'promotion', 'packed', 'orgName', 'receivingOrg']) {
        if (Object.hasOwn(patch, key) && patch[key] !== before[key]) changes[key] = patch[key]
      }
      if (!Object.keys(changes).length) return before
      const saved = await dataService.saveCertificateEdit(before, changes)
      next[idx] = { ...saved, sessionId: sid }
      revisions.certificates = null
      patchedLedger = next
      certificates.value = next
      return next[idx]
    }
    next[idx] = { ...before, ...patch, sessionId: sid, updatedAt: new Date().toISOString() }
    certificates.value = next
    await persistSections(['certificates'])
    return next[idx]
  }, { keepOriginal: true })
  const deleteCert = (certNumber, sessionId) => transaction(async () => {
    await ensureLoaded()
    const sid = sessionId || activeSessionId.value || LEGACY_SESSION
    certificates.value = certificates.value.filter(c =>
      !((c.certNumber === certNumber) && ((c.sessionId || LEGACY_SESSION) === sid)))
    await persistSections(['certificates'])
  })

  /**
   * 与视图层的 certKey 保持一致的键构造（certNumber + sessionId，sessionId 为空则用空串）。
   * 两边必须一致，否则「勾选」与「批量操作」会对不上。
   */
  const refKey = (certNumber, sessionId) =>
    JSON.stringify([String(certNumber ?? ''), sessionId || ''])

  /**
   * 批量删除证书（只持久化一次，不是逐条循环）。
   * @param refs [{ certNumber, sessionId }]
   * @return 实际删除的条数
   */
  const deleteCerts = (refs) => transaction(async () => {
    const keys = new Set((refs || []).map(r => refKey(r.certNumber, r.sessionId)))
    if (!keys.size) return 0
    const before = certificates.value.length
    certificates.value = certificates.value.filter(c => !keys.has(refKey(c.certNumber, c.sessionId)))
    const removed = before - certificates.value.length
    if (removed) await persistSections(['certificates'])
    return removed
  })

  /**
   * 批量修改证书字段（只持久化一次）。
   * @param refs [{ certNumber, sessionId }]
   * @param patch 要写入的字段，如 { award: '金奖' }
   * @return 实际修改的条数
   */
  const patchCerts = (refs, patch) => transaction(async () => {
    const keys = new Set((refs || []).map(r => refKey(r.certNumber, r.sessionId)))
    const fields = Object.keys(patch || {})
    if (!keys.size || !fields.length) return 0
    let changed = 0
    certificates.value = certificates.value.map(c => {
      if (!keys.has(refKey(c.certNumber, c.sessionId))) return c
      changed += 1
      const next = { ...c, ...patch }
      // 作品名称有联动字段：空值标记要同步，否则缺料检测会失真
      if ('workName' in patch) {
        next.missingWorkName = String(patch.workName ?? '').trim() ? 0 : 1
      }
      return next
    })
    if (changed) await persistSections(['certificates'])
    return changed
  })
  // ===== 自动关联：新增证书归入新会话，已有证书在原会话内更新 =====

  /**
   * 依据当前已有证书，计算某赛事阶段的下一个序号
   * 通过编号模板反推前缀（模板中 {seq} 之前的部分），再取该前缀之后数字的最大值。
   */
  const nextSequence = (round, list, opts = {}) => {
    const tpl = isNational(round) ? certSettings.value.templates.national : certSettings.value.templates.province
    const vars = {
      province: opts.province ?? certSettings.value.defaults.province,
      code: opts.code ?? certSettings.value.defaults.code,
      year: opts.year ?? certSettings.value.defaults.year,
      seq: ''
    }
    const prefix = renderTemplate(tpl, vars)
    let max = 0
    for (const c of (list || [])) {
      if ((c.certRound || '') !== round) continue
      const cn = String(c.certNumber || '')
      if (prefix && cn.startsWith(prefix)) {
        const digits = cn.slice(prefix.length).replace(/\D/g, '')
        if (digits) max = Math.max(max, Number(digits))
      }
    }
    return max
  }

  /**
   * 生成符合编号模板的证书编号
   * @param {string} round 证书阶段，按 isNational 选择编号模板
   * @param {number} seq 序号
   * @param {object} opts { province, code, year }
   */
  const formatCertNumber = (round, seq, opts = {}) => {
    const tpl = isNational(round) ? certSettings.value.templates.national : certSettings.value.templates.province
    const vars = {
      province: opts.province ?? certSettings.value.defaults.province,
      code: opts.code ?? certSettings.value.defaults.code,
      year: opts.year ?? certSettings.value.defaults.year,
      seq
    }
    return renderTemplate(tpl, vars)
  }

  /**
   * 从选手库同步生成证书（自动关联的核心）
   * 沿用已有实体信息；已存在的「选手+赛事阶段」只刷新身份字段。
   * 只有新增证书时才创建新会话；已有证书保留编号、手工字段及原会话。
   *
   * @param {Array} playerList 选手数据
   * @param {Array} orgList 机构数据
   * @param {object} opts { projectId, certRound, assignNumbers, province, code, year }
   * @returns {Promise<{created:number, updated:number, skipped:number}>}
   */
  const syncFromPlayers = (playerList = [], orgList = [], opts = {}) => transaction(async () => {
    await ensureLoaded()
    loading.value = true
    error.value = null
    try {
      const round = opts.certRound || '省级展演'
      if (opts.assignNumbers) {
        validateNumberTemplate(isNational(round) ? certSettings.value.templates.national : certSettings.value.templates.province)
      }
      const projectId = opts.projectId || ''
      const genOpts = {
        province: opts.province ?? certSettings.value.defaults.province,
        code: opts.code ?? certSettings.value.defaults.code,
        year: opts.year ?? certSettings.value.defaults.year
      }
      const orgNameById = new Map()
      for (const o of orgList) {
        if (o && o.id) orgNameById.set(o.id, o.name || '')
      }

      const targets = playerList.filter(p => p && (p.name || '').trim() && (!projectId || p.projectId === projectId))
      if (!targets.length) return { created: 0, updated: 0, skipped: 0 }
      const pool = certificates.value.slice()
      const used = new Set()
      const indexByPlayer = new Map()
      // 历史无赛段的证书仍可匹配。跨批次重复时只修改原先 find 命中的第一条。
      for (const [index, c] of pool.entries()) {
        if (opts.assignNumbers) used.add(c.certNumber)
        if ((!c.certRound || c.certRound === round) && !indexByPlayer.has(c.playerId)) {
          indexByPlayer.set(c.playerId, index)
        }
      }
      let seq = opts.assignNumbers ? nextSequence(round, pool, genOpts) : 0
      let created = 0
      let updated = 0
      let skipped = 0
      const now = new Date().toISOString()
      const updatedSessions = new Set()
      const sessionId = genSessionId()
      const sessionName = `从选手同步 · ${round}`

      for (const p of targets) {
        const orgName = orgNameById.get(p.orgId) || p.orgName || ''
        const index = indexByPlayer.get(p.id)
        if (index !== undefined) {
          const existing = pool[index]
          pool[index] = {
            ...existing,
            playerName: p.name || existing.playerName,
            orgName: orgName || existing.orgName,
            orgId: p.orgId || existing.orgId,
            groupName: p.category || existing.groupName,
            receivingOrg: existing.receivingOrg || orgName,
            projectId: existing.projectId || p.projectId || projectId,
            updatedAt: now
          }
          updatedSessions.add(existing.sessionId || LEGACY_SESSION)
          updated++
          continue
        }
        if (!opts.assignNumbers) { skipped++; continue }
        let certNumber = ''
        let attempts = 0
        do {
          seq++
          attempts++
          if (!Number.isSafeInteger(seq) || attempts > used.size + 1) {
            throw new Error('无法生成唯一证书编号，请检查编号模板和已有编号')
          }
          certNumber = formatCertNumber(round, seq, genOpts)
        } while (used.has(certNumber))
        used.add(certNumber)

        pool.push({
          certNumber,
          sessionId,
          projectId: p.projectId || projectId,
          orgId: p.orgId || '',
          orgName,
          playerId: p.id,
          playerName: p.name || '',
          groupName: p.category || '',
          award: '',
          certRound: round,
          workName: '',
          instructor: '',
          language: '',
          promotion: '',
          packed: '待核对',
          missingWorkName: 1,
          isWithdrawn: 0,
          receivingOrg: orgName,
          sourceSheet: '',
          importId: '',
          createdAt: now,
          updatedAt: now
        })
        created++
      }

      if (!created && !updated) return { created, updated, skipped }
      certificates.value = pool
      if (created) {
        certSettings.value.sessionMeta = {
          ...certSettings.value.sessionMeta,
          [sessionId]: { name: sessionName, createdAt: now, kind: 'sync' }
        }
        certSettings.value.activeSessionId = sessionId
        activeSessionId.value = sessionId
        await persistAll()
      } else {
        // 纯更新不建立空批次；当前批次不在更新范围时展示首个有更新的批次。
        if (!updatedSessions.has(activeSessionId.value)) activeSessionId.value = updatedSessions.values().next().value
        await persistSections(['certificates'])
      }

      try {
        const auditStore = useAuditLogStore()
        await auditStore.addLog({
          action: 'sync_certificates_from_players',
          actionType: created ? 'create' : 'update',
          target: '证书',
          description: `从选手库同步证书：新增 ${created} 条、更新 ${updated} 条（赛事阶段：${round}；${created ? `新增会话：${sessionName}` : '更新原会话'}）`
        })
      } catch (e) {
        console.warn('记录审计日志失败:', e)
      }

      return { created, updated, skipped }
    } catch (e) {
      console.error('从选手库同步证书失败:', e)
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  })
  return {
    certificates,
    certSettings,
    activeSessionId,
    sessions,
    visibleCertificates,
    templates,
    defaults,
    loading,
    loaded,
    error,
    lastImport,
    loadCertificates,
    getCertById,
    getCertsByProject,
    getCertsByOrg,
    getCertStats,
    importCertificates,
    syncFromPlayers,
    switchSession,
    deleteSession,
    saveSettings,
    updateTemplateSettings,
    formatCertNumber,
    nextSequence,
    saveCert,
    updateCert,
    deleteCert,
    deleteCerts,
    patchCerts
  }
})
