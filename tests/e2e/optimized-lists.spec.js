import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('列表按页读取、资料批量核对、运营页合并请求与跨模块搜索', async ({ page, request }) => {
  const login = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  const auth = await login.json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const before = (await (await request.get('/api/data/load', { headers })).json()).data
  const sections = {
    projects: Array.from({ length: 24 }, (_, i) => ({
      id: 'p' + i, name: '分页项目' + i, status: i % 2 ? '筹备中' : '进行中'
    })),
    organizations: Array.from({ length: 24 }, (_, i) => ({
      id: 'o' + i, name: '分页机构' + i, type: i % 2 ? '艺术团体' : '培训机构'
    })),
    players: Array.from({ length: 26 }, (_, i) => ({
      id: 's' + i, name: '批量选手' + i, projectId: 'p1', orgId: 'o1', stage: '初赛'
    })),
    finances: [{ id: 'income', date: '2026-01-08', title: '场地收入', type: '收入', amount: 400 }]
  }
  const save = data => request.post('/api/data/save', {
    headers, data: { ...data, _snapshot: true, _revisions: before._revisions }
  })
  const saved = await save(sections)
  expect(saved.status()).toBe(200)
  before._revisions = (await saved.json())._revisions
  const urls = []
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname.startsWith('/api/')) urls.push(url.pathname + url.search)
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
    await expect(page.locator('.stats-grid .stat-value')).toHaveText(['24', '24', '26', '12'])
    await page.goto('/#/projects')
    await expect(page.locator('.project-card')).toHaveCount(10)
    await expect(page.locator('.project-card').nth(1)).toContainText('选手: 26')
    await page.locator('.filter-bar .custom-select-trigger').click()
    await page.locator('.custom-select-option').filter({ hasText: '筹备中' }).click()
    await expect(page.locator('.pagination-info')).toContainText('12 条')
    await page.getByRole('button', { name: '2', exact: true }).click()
    await expect(page.locator('.project-name')).toHaveText(['分页项目21', '分页项目23'])
    await page.getByPlaceholder('搜索项目...').fill('项目11')
    await expect(page.locator('.project-name')).toHaveText(['分页项目11'])
    await page.goto('/#/organizations')
    await expect(page.locator('.org-card')).toHaveCount(10)
    await page.locator('.filter-bar .custom-select-trigger').click()
    await page.locator('.custom-select-option').filter({ hasText: '艺术团体' }).click()
    await expect(page.locator('.pagination-info')).toContainText('12 条')
    expect(urls.filter(url => url.startsWith('/api/data/load'))).toEqual([])

    await page.goto('/#/players')
    await expect(page.locator('#playerMissingMaterialsAlert')).toContainText('26人')
    expect(urls.filter(url => url.startsWith('/api/scan-player-files'))).toEqual(['/api/scan-player-files'])
    await page.goto('/#/finance')
    await expect(page.locator('.finance-item')).toContainText('场地收入')
    await page.getByPlaceholder('搜索摘要...').fill('无匹配')
    await expect(page.locator('.finance-list')).toContainText('暂无财务记录')
    await page.locator('.gs-input').fill('批量选手25')
    await expect(page.locator('.gs-item')).toContainText('批量选手25')
    expect(urls.filter(url => url.startsWith('/api/data/load'))).toEqual([
      '/api/data/load?sections=config,materialTypes,organizations,players,projects&view=roster',
      '/api/data/load?sections=finances,organizations,projects'
    ])
    expect(errors).toEqual([])
  } finally {
    const restored = await save(Object.fromEntries(Object.keys(sections).map(key => [key, before[key]])))
    expect(restored.status()).toBe(200)
  }
})
