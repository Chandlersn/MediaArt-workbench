import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { destinations } from '../../src/utils/navigation.js'

test.beforeEach(async ({ page, request }) => {
  const response = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  expect(response.ok()).toBe(true)
  await page.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
  }, { user: await response.json(), keys: STORAGE_KEYS })
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('全部导航页沿用概览的内容边距、横幅和深色主题，窄屏无页面横向溢出', async ({ page }) => {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/#/')
  const banner = page.locator('main > .desk-page > .desk-banner')
  const layout = () => banner.evaluate(el => {
    const style = getComputedStyle(el)
    return [style.backgroundImage, style.borderRadius, el.parentElement.offsetLeft,
      getComputedStyle(el.parentElement).paddingInlineStart, el.clientWidth]
  })
  await expect(banner).toContainText('工作概览')
  const light = await layout()
  await page.locator('.wb-theme').click()
  const dark = await layout()
  expect(dark[0]).not.toBe(light[0])
  await page.setViewportSize({ width: 390, height: 844 })
  const mobile = await layout()
  for (const { route, title } of destinations) {
    await page.evaluate(path => { location.hash = path }, route)
    await expect(page.locator('.wb-nav-link.active')).toHaveAttribute('title', title)
    await expect(banner.locator('h2')).toBeVisible()
    expect(await layout(), title).toEqual(mobile)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), title).toBeLessThanOrEqual(390)
  }
  expect(errors).toEqual([])
})

test('筛选支持键盘选择、取消，关闭导入弹窗后恢复焦点', async ({ page }) => {
  await page.goto('/#/projects')
  const status = page.getByRole('combobox', { name: '筛选状态' })
  await status.press('Enter')
  await expect(status).toHaveAttribute('aria-expanded', 'true')
  await status.press('ArrowDown')
  await status.press('Enter')
  await expect(status).toContainText('筹备中')
  await status.press('End')
  await status.press('Escape')
  await expect(status).toHaveAttribute('aria-expanded', 'false')
  await expect(status).toContainText('筹备中')
  await expect(status).toBeFocused()
  const action = page.getByRole('button', { name: '批量导入', exact: true })
  await action.click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(action).toBeFocused()
})
