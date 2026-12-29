import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('首页导航、快捷搜索、键盘、主题记忆、窄屏抽屉和减少动效', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const backup = async () => (await (await request.get('/api/data/export', { headers })).json()).data
  const saved = await backup()
  const send = async (url, data) => {
    const answer = await request.post(url, { headers, data })
    expect(answer.status()).toBe(200)
    return answer.json()
  }
  const day = (await (await request.get('/api/data/workday', { headers })).json()).today
  const sample = {
    projects: ['冬季音乐展演', '青少年创意美术节', '校园戏剧交流周', '春季舞蹈展演'].map((name, i) => ({
      id: 'shell-' + i, name, type: '艺术展演', status: i === 0 ? '进行中' : '筹备中',
      startDate: i < 2 ? day : ''
    })),
    players: Array.from({ length: 128 }, (_, i) => ({ id: 'subject-' + i, name: '选手' + i })),
    organizations: Array.from({ length: 16 }, (_, i) => ({ id: 'org-' + i, name: '机构' + i })),
    finances: [], workItems: [], deliveries: [], certificates: [], eventEntries: [], eventRuns: []
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await send('/api/data/import', { data: sample })
    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { user: auth, keys: STORAGE_KEYS })
    await send('/api/data/workday', { action: 'add', title: '确认音乐厅彩排时间', dueDate: day })
    await send('/api/data/workday', { action: 'add', title: '复核展演证书名单', dueDate: day })
    await page.goto('/#/')
    const nav = page.getByRole('navigation', { name: '主导航' })
    const commonNav = nav.getByRole('button', { name: '常用', exact: true })
    const fullNav = nav.getByRole('button', { name: '全部', exact: true })
    const screenshot = name => page.screenshot({ path: info.outputPath(name + '.png'), fullPage: true, animations: 'disabled' })
    const dimensions = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    await expect(page.locator('.stats-grid .stat-value')).toHaveText(['4', '16', '128', '3'])
    await expect(page.getByLabel('完成 复核展演证书名单')).toBeVisible()
    await expect.poll(() => page.locator('.wb-brand img').evaluate(el => el.naturalWidth)).toBe(128)
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0)
    await expect.poll(dimensions).toBe(true)
    await screenshot('workspace')
    await expect(fullNav).toHaveAttribute('aria-pressed', 'true')
    await expect(nav.getByRole('link', { name: '物料清单' })).toBeVisible()
    await expect(nav.getByRole('link', { name: /打印中心|模板管理/ })).toHaveCount(0)
    await commonNav.press('Space')
    await expect(nav.getByRole('link')).toHaveCount(11)
    await expect(nav.getByRole('link', { name: '打印中心' })).toHaveCount(0)
    await expect(nav.getByRole('link', { name: '模板管理' })).toHaveCount(0)
    await screenshot('workspace-common')
    await page.locator('.daily .item').filter({ hasText: '确认音乐厅彩排时间' }).getByText('删除').click()
    const dialog = page.getByRole('dialog', { name: '删除待办' })
    await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByLabel('完成 确认音乐厅彩排时间')).toBeVisible()
    await button('收起侧栏').click()
    await expect.poll(() => nav.evaluate(el => el.clientWidth)).toBe(70)
    await fullNav.click()
    await expect(nav.getByRole('link', { name: '物料清单' })).toBeVisible()
    await commonNav.click()
    await page.reload()
    await expect(commonNav).toHaveAttribute('aria-pressed', 'true')
    await expect(button('展开侧栏')).toBeVisible()
    await button('展开侧栏').click()
    await page.keyboard.press('Control+k')
    const field = page.getByRole('combobox', { name: '全局搜索' })
    await expect(field).toBeFocused()
    await expect(page.getByText('快捷前往')).toBeVisible()
    for (const title of ['物料清单', '归档管理']) {
      await field.fill(title)
      await expect(page.locator('.gs-item').first()).toContainText(title)
      await field.press('Enter')
      await expect(nav.getByRole('link', { name: title })).toHaveAttribute('aria-current', 'page')
      await expect(commonNav).toHaveAttribute('aria-pressed', 'true')
      await nav.getByRole('link', { name: '概览' }).click()
      await expect(nav.getByRole('link')).toHaveCount(11)
      await page.keyboard.press('Control+k')
    }
    await field.fill('冬季音乐展演')
    await expect(page.locator('.gs-item')).toHaveCount(1)
    await field.press('ArrowDown')
    await expect(page.locator('.gs-chosen')).toContainText('冬季音乐展演')
    await screenshot('workspace-search')
    await field.press('Enter')
    await expect(page).toHaveURL(/projects\/shell-0/)
    await nav.getByRole('link', { name: '概览' }).click()
    await page.locator('.desk-metric').last().click()
    await expect(page.locator('.project-list .project-card')).toHaveCount(3)
    await screenshot('workspace-projects')
    await nav.getByRole('link', { name: '概览' }).click()
    await page.keyboard.press('Control+k')
    await field.fill('冬季音乐展演')
    await field.press('Escape')
    await expect(page.locator('.gs-panel')).toHaveCount(0)
    await button('切换深色模式').click()
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator('.desk-project')).toHaveCount(4)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await screenshot('workspace-dark')
    for (const width of [1280, 1024, 901, 760, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await expect.poll(dimensions).toBe(true)
    }
    await expect(button('打开导航')).toBeVisible()
    await screenshot('workspace-mobile')
    await button('打开导航').click()
    await expect(nav).toBeVisible()
    await expect(page.locator('main')).toHaveAttribute('inert', '')
    await fullNav.click()
    await expect(nav.getByRole('link', { name: '使用说明' })).toBeVisible()
    await commonNav.click()
    await expect(nav.getByRole('link')).toHaveCount(11)
    await page.keyboard.press('Escape')
    await expect(button('打开导航')).toBeFocused()
    await button('打开导航').click()
    await nav.getByRole('link', { name: '证书交付' }).click()
    await expect(page.locator('.delivery .dl-empty')).toContainText('暂无证书')
    await expect(page.locator('main')).not.toHaveAttribute('inert', '')
    await expect.poll(dimensions).toBe(true)
  } finally {
    await send('/api/data/import', { data: Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])) })
  }
  await button('退出').click()
  await page.locator('.user-info').getByRole('button', { name: '登录' }).click()
  await expect(page.getByLabel('用户名', { exact: true })).toBeFocused()
  await button('显示密码').click()
  await expect(page.getByLabel('密码', { exact: true })).toHaveAttribute('type', 'text')
  await page.keyboard.press('Escape')
  await expect(page.locator('.login-modal')).toHaveCount(0)
  expect(errors).toEqual([])
})
