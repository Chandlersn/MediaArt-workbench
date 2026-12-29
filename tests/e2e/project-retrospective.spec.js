import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('项目结项后从看板复盘，切换项目和权限变化时重新核对', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: `Bearer ${auth.access_token}` }
  const saved = (await (await request.get('/api/data/export', { headers })).json()).data.projects
  const setProjects = async projects => {
    const result = await request.post('/api/data/import', { headers, data: { data: { projects } } })
    expect(result.status()).toBe(200)
  }
  const projects = [
    { id: 'review-ended', name: '秋季艺术展演', status: '已结束', startDate: '2025-10-01', endDate: '2025-10-03' },
    { id: 'review-live', name: '艺术交流周', status: '进行中' },
    { id: 'review-overdue', name: '延期汇演', status: '进行中', endDate: '2020-01-01' },
    { id: 'review-legacy', name: '往届艺术节', status: '已完成' },
    { id: 'review-archived', name: '春季展演 · 归档', status: '已归档' }
  ]
  await page.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
  }, { user: auth, keys: STORAGE_KEYS })

  const report = page.locator('.report-page')
  const select = page.getByLabel('选择项目', { exact: true })
  const status = report.locator('.selector .status')
  const panel = report.getByRole('region', { name: '项目复盘' })
  const review = page.getByRole('button', { name: '记录复盘', exact: true })
  const choose = async id => {
    await select.selectOption(id)
    await expect(page).toHaveURL(new RegExp(`project=${id}$`))
    await expect(report).toHaveAttribute('aria-busy', 'false')
    await expect(status).toHaveText(projects.find(project => project.id === id).status)
  }
  try {
    await setProjects([...saved, ...projects])
    await page.goto('/#/projects/review-ended')
    await expect(page.getByRole('button', { name: '编辑项目', exact: true })).toBeVisible()
    await expect(review).toHaveCount(0)
    await page.getByRole('button', { name: '项目看板', exact: true }).click()
    await expect(status).toHaveText('已结束')
    await expect(panel.getByRole('button', { name: '记录复盘' })).toBeEnabled()
    await page.screenshot({ path: info.outputPath('retrospective.png'), fullPage: true, animations: 'disabled' })

    await test.step('复核期间切换项目，迟到的旧响应不能跳转', async () => {
      let release
      const gate = new Promise(resolve => { release = resolve })
      const endpoint = '**/api/data/project-report?projectId=review-ended'
      await page.route(endpoint, async route => {
        await gate
        await route.continue()
      }, { times: 1 })
      const pending = page.waitForRequest(endpoint)
      const response = page.waitForResponse(endpoint)
      try {
        await review.click()
        await pending
        await choose('review-live')
      } finally {
        release()
      }
      await (await response).finished()
      await expect(select).toHaveValue('review-live')
      await expect(panel).toHaveCount(0)
      await choose('review-overdue')
      await expect(review).toHaveCount(0)
    })

    await test.step('历史结项与归档项目可复盘，只关联当前项目', async () => {
      await choose('review-legacy')
      await expect(review).toBeEnabled()
      await choose('review-archived')
      await review.click()
      await expect(page).toHaveURL(/#\/libraries\/new\?/)
      const query = new URLSearchParams(page.url().split('?')[1])
      expect(Object.fromEntries(query)).toMatchObject({ library: 'lib_reviews', linkType: 'project', linkId: 'review-archived' })
      await expect(page.getByLabel('所属资料库')).toHaveValue('lib_reviews')
      await expect(page.getByPlaceholder('标题（必填）')).toHaveValue('春季展演 · 归档 - 项目复盘')
      await expect(page.locator('.link-chip')).toHaveCount(1)
      await expect(page.locator('.link-chip')).toContainText('项目 · 春季展演 · 归档')
      await page.getByRole('textbox', { name: '经验与改进', exact: true }).fill('保留签到分组')
      await page.getByLabel('所属资料库').selectOption('lib_gear')
      await page.getByLabel('型号规格').fill('X100')
      await page.getByLabel('所属资料库').selectOption('lib_reviews')
      await expect(page.getByRole('textbox', { name: '经验与改进', exact: true })).toHaveValue('保留签到分组')
      await expect(page.locator('.link-chip')).toHaveCount(1)
      await page.goBack()
      await page.getByRole('button', { name: '放弃编辑' }).click()
      await expect(review).toBeEnabled()
    })

    await test.step('项目重启或编辑权限撤回后，复核阻止跳转并隐藏入口', async () => {
      const reopened = projects.map(p => p.id === 'review-archived' ? { ...p, status: '进行中' } : p)
      await setProjects([...saved, ...reopened])
      await review.click()
      await expect(status).toHaveText('进行中')
      await expect(review).toHaveCount(0)
      await choose('review-ended')
      await expect(review).toBeEnabled()
      await page.route('**/api/permissions/me', route => route.fulfill({
        json: { success: true, permissions: { knowledge: ['view'] } }
      }))
      await review.click()
      await expect(panel).toHaveCount(0)
      await expect(status).toHaveText('已结束')
      await choose('review-legacy')
      await expect(review).toHaveCount(0)
    })
  } finally {
    await setProjects(saved)
  }
})
