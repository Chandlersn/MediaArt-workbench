import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { normalizeLibraries } from '../../src/utils/businessLibraries.js'

test('资料连续录入仅保留项目，草稿可恢复，归档失败不重写资料，详情可重试和复用', async ({
  page,
  request
}, info) => {
  const user = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + user.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const update = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
  const before = await snapshot()
  const records = async () => (await snapshot()).knowledge.lib_gear
  const field = name => page.getByLabel(name, { exact: true })
  const button = name => page.getByRole('button', { name, exact: true })
  const link = name => page.getByRole('link', { name, exact: true })
  const archive = page.locator('.archive-notice')
  const toggle = field('保存时生成归档副本')
  const title = field('资料标题')
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(
    ({ keys, user }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    },
    { keys: STORAGE_KEYS, user }
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  try {
    await update({
      knowledge: normalizeLibraries({}),
      projects: [...before.projects, { id: 'archive-course', name: '夏季培训班', status: '已结束' }]
    })
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async text => {
            window.lastLibraryInstruction = text
          }
        }
      })
    })
    await page.goto('/#/reports?project=archive-course')
    await page.locator('.retrospective').getByRole('button', { name: '复制助手指令' }).click()
    const projectTask = await page.evaluate(() => window.lastLibraryInstruction)
    expect(projectTask).toContain('lib_reviews')
    expect(projectTask).toContain('archive-course')
    await page.goto('/#/libraries/new?library=lib_gear&linkType=project&linkId=archive-course')
    await expect(page.locator('.link-chip')).toContainText('项目 · 夏季培训班')
    await title.fill('舞台音箱')
    await field('保管人').fill('第一位保管人')
    await field('标签').fill('第一条专用标签')
    await toggle.check()
    await button('保存并继续').click()
    await expect(archive).toContainText('05_知识资源/04_业务资料/设备物料/舞台音箱-')
    await expect(title).toHaveValue('')
    await expect(toggle).not.toBeChecked()
    await expect(field('保管人')).toHaveValue('')
    await expect(field('标签')).toHaveValue('')
    await expect(page.locator('.link-chip')).toContainText('项目 · 夏季培训班')
    await title.fill('拾音话筒')
    await expect(page.locator('.draft-state')).toContainText('草稿已暂存')
    await page.reload()
    await button('恢复草稿').click()
    await expect(title).toHaveValue('拾音话筒')
    await expect(field('保管人')).toHaveValue('')
    await expect(page.locator('.link-chip')).toHaveCount(1)
    await page.route(
      '**/api/data/archive-record',
      route =>
        route.fulfill({
          status: 500,
          json: { success: false, message: '模拟归档目录不可写' }
        }),
      { times: 1 }
    )
    await toggle.check()
    await button('保存并继续').click()
    await expect(page).toHaveURL(/libraries\/records\/r_/)
    await expect(archive).toContainText('资料已保存')
    const saved = await records()
    expect(saved).toHaveLength(2)
    expect(saved.find(row => row.title === '拾音话筒').links).toEqual([
      { type: 'project', id: 'archive-course', name: '夏季培训班' }
    ])
    await button('重试归档').click()
    await expect(archive).toContainText('05_知识资源/04_业务资料/设备物料/拾音话筒-')
    const path = await archive.locator('p').textContent()
    await button('生成归档副本').click()
    await expect(archive).toContainText('已复用归档副本')
    await expect(archive.locator('p')).toHaveText(path)
    expect(await records()).toEqual(saved)
    await page.screenshot({ path: info.outputPath('library-archive.png'), animations: 'disabled' })
    await link('编辑资料').click()
    await expect(button('保存并继续')).toHaveCount(0)
    await title.fill('无线话筒')
    await toggle.check()
    await button('保存资料').click()
    await expect(archive).toContainText('设备物料/无线话筒-')
    expect(await records()).toHaveLength(2)
    const detail = page.url()
    await link('返回所属库').click()
    await expect(page.locator('.records')).toContainText('无线话筒')
    await page.locator('.library-detail').getByRole('button', { name: '复制助手指令' }).click()
    const libraryTask = await page.evaluate(() => window.lastLibraryInstruction)
    expect(libraryTask).toContain('lib_gear')
    expect(libraryTask).not.toContain('archive-course')
    const { knowledge } = await snapshot()
    knowledge.lib_gear.find(row => row.title === '无线话筒').title = '已核对话筒'
    await update({ knowledge })
    const notify = libraryId =>
      page.evaluate(
        id =>
          window.dispatchEvent(
            new CustomEvent('workbench:entries-saved', { detail: { libraryId: id } })
          ),
        libraryId
      )
    let reloads = 0
    page.on('request', req => {
      if (req.url().includes('/api/data/load?sections=knowledge')) reloads++
    })
    await button('资料库设置').click()
    await expect(button('保存设置')).toBeVisible()
    await notify('lib_gear')
    await button('取消').click()
    await notify('lib_reviews')
    await notify('lib_gear')
    await expect(page.locator('.records')).toContainText('已核对话筒')
    expect(reloads).toBe(1)
    await page.goto(detail)
    await expect(link('编辑资料')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true)
    await page.route('**/api/permissions/me', route =>
      route.fulfill({
        json: { success: true, permissions: { knowledge: ['view', 'edit'] } }
      })
    )
    await page.reload()
    await expect(link('编辑资料')).toBeVisible()
    await expect(button('生成归档副本')).toHaveCount(0)
    await link('编辑资料').click()
    await expect(title).toHaveValue('已核对话筒')
    await expect(toggle).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await update({ knowledge: normalizeLibraries(before.knowledge), projects: before.projects })
  }
})
