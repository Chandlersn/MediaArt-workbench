import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('外部工具按连接授权，名单只在工作台展示，修改或撤销后阻断旧请求', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const saved = (await (await request.get('/api/data/export', { headers })).json()).data
  const save = async data => {
    const response = await request.post('/api/data/import', { headers, data: { data } })
    if (!response.ok()) throw new Error((await response.json()).message || String(response.status()))
  }
  const cert = (certNumber, playerName, award, projectId = 'winter') => ({
    sessionId: 'w', projectId, certNumber, playerName, workName: '晨光', award, certRound: '省级展演',
    instructor: '张老师', orgName: '青禾机构'
  })
  const sample = {
    players: [], finances: [], eventRuns: [], eventEntries: [], deliveries: [],
    organizations: [{ id: 'org', name: '青禾机构' }],
    projects: [{ id: 'winter', name: '冬季展演' }, { id: 'summer', name: '夏季展演' }],
    certSettings: { sessionMeta: { w: { name: '冬季评奖', stage: '初赛', projectId: 'winter', kind: 'event' } } },
    certificates: [cert('P0001', '王小明', '金奖'), cert('P0002', '李明', '银奖'),
      cert('P0003', '跨项目选手', '金奖', 'summer'), cert('P0004', '退赛选手', '退赛')]
  }
  let seq = 0
  const call = (name, args = {}, connection = 'a') => page.evaluate(
    entry => window.sendExternal(entry), { name: 'mediaart_' + name, args, connection, id: String(++seq) })
  const button = name => page.getByRole('button', { name, exact: true })
  const consent = page.getByRole('dialog', { name: '允许本机外部工具访问工作台？' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await save(sample)
    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
      localStorage.setItem('workbench_nav_mode', 'common')
      const responses = new Map()
      window.electronAPI = {
        externalConfiguration: async client => client === 'codex' ? '[mcp_servers.mediaart]' : '{"mcpServers":{"mediaart":{}}}',
        onExternalTool(handler) {
          window.sendExternal = entry => new Promise(resolve => { responses.set(entry.id, resolve); handler(entry) })
          return () => { delete window.sendExternal }
        },
        focusExternalTool() {},
        replyExternalTool(id, result) { responses.get(id)(result); responses.delete(id) },
        printPressStatus: async () => ({ available: true }),
        printPressHistory: async () => ({ state: 'history', total: 1, unknown: 0,
          recent: [{ mode: 'print', status: 'ok', trial: true, recordCount: 1, createdAt: '2026-12-28T11:00:00Z' }] }),
        printPressHandoff: async () => { window.wasSent = true; return { state: 'cancelled' } }
      }
    }, { user: auth, keys: STORAGE_KEYS })
    await page.goto('/#/projects')
    await page.waitForFunction(() => typeof window.sendExternal === 'function')
    expect(await call('delete_projects')).toMatchObject({ code: 'INVALID_ARGUMENTS' })
    const denied = call('list_projects')
    await expect(consent).toBeVisible()
    await button('拒绝').click()
    expect(await denied).toMatchObject({ code: 'ACCESS_DENIED' })
    const first = call('list_projects', { query: '冬季' })
    await expect(consent).toContainText('查找项目')
    await page.screenshot({ path: info.outputPath('external.png') })
    await button('允许此连接 15 分钟').click()
    expect(await first).toMatchObject({ projects: [{ projectId: 'winter', name: '冬季展演' }] })
    const project = { projectId: 'winter' }
    const scope = { ...project, sessionId: 'w', award: '金奖', round: '省级展演' }
    const report = await call('project_progress', project)
    expect(report).toMatchObject({ success: true, certificates: { active: 2, withdrawn: 1 } })
    const queue = await call('project_tasks', project)
    expect(queue).toMatchObject({ materialsChecked: false, participationAvailable: true })
    expect(queue.tasks).toContainEqual(expect.objectContaining({ scope: '冬季评奖', name: '待打包', value: 2 }))
    expect(JSON.stringify(queue)).not.toMatch(/王小明|跨项目选手|青禾机构|P0001|finances|target/)
    expect(await call('check_materials', project)).toMatchObject({ success: true, registered: 0, stages: [] })
    expect(await call('project_tasks', { projectId: 'gone' })).toMatchObject({ code: 'SCOPE_CHANGED' })
    expect(await call('project_risks', { ...project, stage: '初赛' })).toMatchObject({ code: 'INVALID_ARGUMENTS' })
    sample.players = ['a', 'b', 'c'].map(id => ({
      id, name: '同名学员', projectId: id === 'c' ? 'summer' : 'winter', stage: '初赛', orgId: 'org',
      idCard: id === 'b' ? '' : '00000020000101003X'
    }))
    await save(sample)
    const risks = await call('project_risks', project)
    expect(risks).toEqual({
      success: true, projectId: 'winter', registered: 2, duplicateCardGroups: 0, sameNameGroups: 1,
      scheduled: 0, present: 0, unscored: 0, advanced: 0, promotionConflicts: 0, stages: []
    })
    const batches = await call('list_batches', project)
    expect(batches.batches).toEqual([{ sessionId: 'w', name: '冬季评奖', stage: '初赛',
      rounds: ['省级展演'], awards: ['金奖', '银奖'], total: 3 }])
    expect(await call('open_review', scope)).toMatchObject({ code: 'RECHECK_REQUIRED' })
    const check = await call('check_certificates', scope)
    expect(check).toMatchObject({ canReview: true, total: 1, eligible: 1 })
    expect(await call('open_review', { ...scope, award: '银奖' })).toMatchObject({ code: 'RECHECK_REQUIRED' })
    const secondClient = call('open_review', scope, 'b')
    await expect(consent).toBeVisible()
    await button('允许此连接 15 分钟').click()
    expect(await secondClient).toMatchObject({ code: 'RECHECK_REQUIRED' })
    sample.certificates[0].workName = '更新后的作品'
    await save(sample)
    expect(await call('open_review', scope)).toMatchObject({ code: 'RECHECK_REQUIRED' })
    await call('check_certificates', scope)
    const opened = await call('open_review', scope)
    expect(opened).toMatchObject({ success: true, reviewOpened: true, sent: false, printed: false })
    expect(JSON.stringify([report, batches, check, opened])).not.toMatch(/王小明|P0001|张老师|青禾机构|更新后的作品|revision|certNumbers|finance/i)
    await expect(page).toHaveURL(/#\/projects$/)
    const review = page.getByRole('dialog', { name: '批印坊名单' })
    await expect(review).toContainText('王小明')
    await expect(review).toContainText('更新后的作品')
    await expect(review).not.toContainText('跨项目选手')
    await expect(review).not.toContainText('李明')
    await button('核对批印坊进度').click()
    await expect(review).toContainText('试打已提交')
    await expect(review).toContainText('无法证明实际出纸')
    expect(await page.evaluate(() => !!window.wasSent)).toBe(false)
    sample.certificates[0].workName = '第三稿'
    await save(sample)
    await button('交接并打开批印坊').click()
    await expect(review).toContainText('范围或内容已变更')
    expect(await page.evaluate(() => !!window.wasSent)).toBe(false)
    await button('关闭批印坊名单').click()
    await button('外部连接 2 · 结束共享').click()
    const retry = call('list_batches', project)
    await expect(consent).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await retry).toMatchObject({ code: 'ACCESS_DENIED' })
    await page.goto('/#/guide')
    await page.getByText('用 Codex 或 WorkBuddy 调用工作台', { exact: true }).click()
    await button('Codex · config.toml').click()
    await expect(page.getByLabel('MCP 配置片段')).toHaveValue('[mcp_servers.mediaart]')
    await button('WorkBuddy · mcp.json').click()
    await expect(page.getByLabel('MCP 配置片段')).toHaveValue('{"mcpServers":{"mediaart":{}}}')
    await button('退出').click()
    await expect(button('登录')).toBeVisible()
    expect(await call('list_projects')).toMatchObject({ code: 'LOGIN_REQUIRED' })
    expect(errors).toEqual([])
  } finally {
    const recovery = await (await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })).json()
    headers.Authorization = 'Bearer ' + recovery.access_token
    await save(Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])))
  }
})
