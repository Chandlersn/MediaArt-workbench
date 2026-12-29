import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('用示例练习报名查重不会加载或提交真实名单，关闭后复原', async ({ page, request }, info) => {
  const user = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  await page.addInitScript(
    ({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    },
    { user, keys: STORAGE_KEYS }
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/')
  const button = name => page.getByRole('button', { name, exact: true })
  await button('上手模式').click()
  const practice = button('用示例练习查重')
  await expect(practice).toBeVisible()
  const calls = []
  page.on('request', req => {
    const path = new URL(req.url()).pathname
    if (path.startsWith('/api/') && (req.method() !== 'GET' || path === '/api/data/load'))
      calls.push(path)
  })
  await practice.click()
  const modal = page.getByRole('dialog', { name: '练习报名查重' })
  const check = modal.getByRole('checkbox', { name: '第 2 行 李青' })
  await expect(modal).toContainText('已选 2 / 3 人')
  await expect(check).not.toBeChecked()
  await expect(modal.getByText('疑似重复', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath('practice.png'), animations: 'disabled' })
  await check.check()
  await expect(modal).toContainText('两条李青都选中了')
  await button('仅选无冲突项').click()
  await expect(check).not.toBeChecked()
  await check.check()
  await button('结束练习').click()
  await expect(modal).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  await practice.click()
  await expect(check).not.toBeChecked()
  await expect(modal).toContainText('已选 2 / 3 人')
  expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(modal).toHaveCount(0)
  expect(calls).toEqual([])
})
