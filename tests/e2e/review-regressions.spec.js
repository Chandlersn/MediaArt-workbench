import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('财务分页与图例、晋级记录、筛选失败、账号切换和 CSV 重试', async ({ page, request, context }) => {
  const login = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  const auth = await login.json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () => (await (await request.get('/api/data/load', { headers })).json()).data
  const original = await snapshot()
  const save = async sections => {
    const response = await request.post('/api/data/save', {
      headers, data: { ...sections, _snapshot: true, _revisions: (await snapshot())._revisions }
    })
    expect(response.status()).toBe(200)
  }
  const testRows = {
    projects: [{ id: 'pj', name: '原项目' }],
    players: [{ id: 'p1', name: '晋级演示', stage: '初赛' }],
    finances: Array.from({ length: 200 }, (_, i) => ({
      id: 'f' + i, date: '2026-01-01', type: i < 2 ? '支出' : '收入',
      amount: i === 0 ? 800 : i === 1 ? 200 : 1, title: '记录' + i,
      category: ['服装', '交通', '报名', '赞助'][i < 2 ? i : i % 2 + 2]
    }))
  }
  await save(testRows)
  try {
    await page.addInitScript(({ auth, k }) => {
      localStorage.setItem(k.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(k.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(k.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(k.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { auth, k: STORAGE_KEYS })
    await page.goto('/#/finance')
    for (const size of [20, 50, 100]) {
      await page.locator('.pagination-info .custom-select-trigger').click()
      await page.locator('.custom-select-option').filter({ hasText: new RegExp('^' + size + '$') }).click()
      await expect(page.locator('.finance-item')).toHaveCount(size)
      await page.locator('.btn-page').filter({ hasText: /^2$/ }).click()
      await expect(page.locator('.btn-page.active')).toHaveText('2')
      await expect(page.locator('.finance-item')).toHaveCount(size)
    }
    const point = await page.evaluate(async () => {
      const chartUrl = performance.getEntriesByType('resource').find(r => r.name.includes('/js/chart-')).name
      const mod = await import(chartUrl)
      const Chart = Object.values(mod).find(c => typeof c?.getChart === 'function')
      const chart = Chart.getChart('financeCategoryChart')
      window.chartProbe = chart
      const box = chart.legend.legendHitBoxes[0]
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    })
    await page.locator('#financeCategoryChart').click({ position: point })
    await expect.poll(() => page.evaluate(() => window.chartProbe.getDataVisibility(0))).toBe(false)
    await page.locator('.chart-tab').filter({ hasText: '支出' }).click()
    await expect.poll(() => page.evaluate(() => window.chartProbe.getDatasetMeta(0).total)).toBe(1000)

    await page.goto('/#/players/p1')
    await page.getByRole('button', { name: '晋级下一阶段' }).click()
    await page.locator('.modal-overlay.active .custom-select-trigger').first().click()
    await page.locator('.custom-select-option').filter({ hasText: /^决赛$/ }).click()
    await page.getByPlaceholder('请输入备注').fill('晋级备注')
    const edit = page.waitForRequest(req => req.url().endsWith('/api/data/save') && req.method() === 'POST')
    await page.locator('.modal-content').getByRole('button', { name: '确定', exact: true }).click()
    const body = (await edit).postDataJSON()
    expect(body.players).toBeUndefined()
    expect(body._playerEdit.before.id).toBe('p1')
    expect(body._playerEdit.changes.stage).toBe('决赛')
    await expect(page.getByText('晋级记录已保存', { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.locator('.history-item')).toHaveCount(1)
    await expect(page.locator('.history-note')).toHaveText('晋级备注')
    await expect(page.getByText('暂无赛事记录')).toHaveCount(0)

    await page.goto('/#/projects')
    await expect(page.locator('.project-name')).toHaveText('原项目')
    await page.route('**/api/projects/list?*', route => route.fulfill({
      status: 500, json: { success: false, message: '模拟查询失败' }
    }), { times: 1 })
    await page.getByPlaceholder('搜索项目...').fill('原项目')
    await expect(page.getByText('加载失败，点击重试')).toBeVisible()
    const all = page.getByRole('button', { name: '全选', exact: true })
    await expect(all).toBeDisabled()
    await expect(page.locator('.project-card')).toHaveCount(0)
    await page.getByText('加载失败，点击重试').click()
    await expect(page.locator('.project-name')).toHaveText('原项目')
    await all.click()
    await save({ projects: [{ id: 'pj', name: '原项目新版' }] })
    const remove = page.getByRole('button', { name: '批量删除', exact: true })
    await remove.click()
    await page.locator('.confirm-dialog .btn-danger').click()
    await expect(page.locator('.project-name')).toHaveText('原项目新版')
    await all.click()
    await remove.click()
    await expect(page.locator('.confirm-dialog')).toBeVisible()
    const other = await context.newPage()
    await other.goto('/')
    await other.evaluate(key => localStorage.setItem(key, 'next-session'), STORAGE_KEYS.SESSION)
    await expect(page.locator('.confirm-dialog')).toHaveCount(0)
    await other.close()
    expect((await snapshot()).projects[0].name).toBe('原项目新版')

    await page.goto('/#/players')
    await page.locator('.players-page').getByRole('button', { name: '批量导入', exact: true }).click()
    await page.getByRole('button', { name: '下载CSV模板' }).click()
    await page.locator('.modal-content input[type=file]').first().setInputFiles({
      name: 'fixture.csv', mimeType: 'text/csv', buffer: Buffer.from('姓名,备注\r\n赵测试,"第一行,\r\n第二行"\r\n')
    })
    await page.getByRole('button', { name: '预览', exact: true }).click()
    await expect(page.locator('.preview-table tbody tr')).toHaveCount(1)
    let calls = 0
    await page.route('**/api/import-players', async route => {
      calls++
      await new Promise(resolve => setTimeout(resolve, 200))
      await route.continue()
    })
    const response = page.waitForResponse(r => r.url().endsWith('/api/import-players'))
    await page.getByRole('button', { name: '确认导入', exact: true }).dblclick()
    expect((await response).status()).toBe(200)
    expect(calls).toBe(1)
    const imported = (await snapshot()).players.filter(row => row.name === '赵测试')
    expect(imported).toHaveLength(1)
    expect(imported[0].note).toBe('第一行,\n第二行')
  } finally {
    await save(Object.fromEntries(Object.keys(testRows).map(key => [key, original[key]])))
  }
})

test('全局检索同号证书时切换到所选批次并精确定位编号', async ({ page, request }) => {
  const login = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  const auth = await login.json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const load = async () => (await (await request.get('/api/data/load?sections=certificates,certSettings', { headers })).json()).data
  const original = await load()
  const save = async ({ certificates, certSettings }) => {
    const result = await request.post('/api/data/save', { headers, data: {
      certificates, certSettings, _snapshot: true, _revisions: (await load())._revisions
    } })
    expect(result.status()).toBe(200)
  }
  await save({
    certificates: [
      { certNumber: 'A+01', sessionId: 'S&1', playerName: '同号甲' },
      { certNumber: 'A+010', sessionId: 'S&1', playerName: '相似编号' },
      { certNumber: 'A+01', sessionId: 'S2', playerName: '同号乙' }
    ],
    certSettings: { activeSessionId: 'S2', sessionMeta: {
      'S&1': { name: '甲批次' }, S2: { name: '乙批次' }
    } }
  })
  try {
    await page.addInitScript(({ auth, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { auth, keys: STORAGE_KEYS })
    await page.goto('/')
    for (const [name, batch] of [['同号甲', '甲批次'], ['同号乙', '乙批次']]) {
      await page.locator('.gs-input').fill('同号')
      await expect(page.locator('.gs-item')).toHaveCount(2)
      await page.locator('.gs-item').filter({ hasText: name }).click()
      await expect(page.locator('.session-chip.active .session-name')).toHaveText(batch)
      await expect(page.locator('tbody tr')).toHaveCount(1)
      await expect(page.locator('tbody tr')).toContainText(name)
    }
  } finally {
    await save(original)
  }
})
