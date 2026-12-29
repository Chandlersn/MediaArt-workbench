import { expect, test } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function login(page, request) {
  const res = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  const user = await res.json()
  await page.addInitScript(
    ({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    },
    { user, keys: STORAGE_KEYS }
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/archive')
}

test('自建分类批量归档，重名编号、定位、预览、撤销与业务入口', async ({ page, request }, info) => {
  const failures = [],
    counts = []
  page.on('pageerror', e => failures.push(e.message))
  page.on('request', req => {
    const path = new URL(req.url()).pathname
    if (['/api/count-files', '/api/archive-summary'].includes(path)) counts.push(path)
  })
  await login(page, request)
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const entries = page.locator('.archive-page .entry')
  const search = page.getByRole('searchbox', { name: '搜索归档' })
  const fit = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(button('浏览业务资料文件')).toBeVisible()
  await expect(
    page.locator('.category').filter({ hasText: '财务管理' }).getByRole('link')
  ).toHaveAttribute('href', /#\/finance\/costs$/)
  await expect(page.locator('.totals')).toContainText('个文件')
  expect(counts).toEqual(['/api/archive-summary'])
  await click('新建分类')
  await page.getByPlaceholder('分类名称').fill('活动交付')
  await click('确定')
  await click('浏览活动交付')
  await click('新建文件夹')
  await page.getByPlaceholder('文件夹名称').fill('开幕式')
  await click('确定')
  await click('浏览开幕式')
  await click('上传文件')
  const dialog = page.getByRole('dialog', { name: '上传归档文件' })
  await dialog.locator('input[type=file]').setInputFiles(
    ['节目清单', '人员清单'].map(name => ({
      name: name + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(name)
    }))
  )
  for (const n of [1, 2]) await dialog.getByLabel('文件标题 ' + n).fill('交付清单')
  await click('上传 2 个文件')
  await expect(entries).toHaveCount(2)
  await expect(entries.filter({ hasText: '_2.txt' })).toHaveCount(1)
  await entries.filter({ hasText: '_2.txt' }).locator('.open-item').click()
  await expect(page.locator('.preview-text')).toHaveText('人员清单')
  await page.keyboard.press('Escape')
  await click('全部归档')
  await expect(page.locator('.category').filter({ hasText: '活动交付' })).toContainText('2 个文件')
  await expect(entries.filter({ hasText: '交付清单' })).toHaveCount(2)
  await fit()
  await expect(page.locator('.toast-container')).toHaveCount(0)
  await page.screenshot({
    path: info.outputPath('archive.png'),
    fullPage: true,
    animations: 'disabled'
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await fit()
  await search.fill('交付清单')
  await expect(entries).toHaveCount(2)
  await fit()
  await entries.filter({ hasText: '_2.txt' }).getByText('定位').click()
  await expect(search).toHaveValue('')
  await expect(page.locator('[data-current-entry]')).toContainText('_2.txt')
  await entries.filter({ hasText: '_2.txt' }).getByTitle('重命名').click()
  await page.getByPlaceholder('新名称').fill('人员名单.txt')
  await click('确定')
  await click('删除人员名单.txt')
  await click('移入回收站')
  await expect(entries).toHaveCount(1)
  await click('撤销删除')
  await expect(entries).toHaveCount(2)
  await click('预览人员名单.txt')
  await expect(page.locator('.preview-text')).toHaveText('人员清单')
  await page.keyboard.press('Escape')
  await click('上一级')
  await expect(button('浏览开幕式')).toBeVisible()
  await click('全部归档')
  await click('删除活动交付')
  await click('移入回收站')
  await expect(button('浏览活动交付')).toHaveCount(0)
  expect(counts).not.toContain('/api/count-files')
  expect(failures).toEqual([])
})

test('目录先显示，统计失败可重试，查看者没有写入入口', async ({ page, request }) => {
  let resume
  const hold = new Promise(resolve => {
    resume = resolve
  })
  await page.route('**/api/permissions/me', route =>
    route.fulfill({ json: { success: true, role: 'viewer', permissions: { resources: ['view'] } } })
  )
  await page.route(
    '**/api/archive-summary?*',
    async route => {
      await hold
      await route.fulfill({ status: 503, json: { message: '不可用' } })
    },
    { times: 1 }
  )
  await login(page, request)
  try {
    await expect(page.getByRole('button', { name: '浏览项目资料' })).toBeVisible()
    await expect(page.getByText('正在统计…')).toBeVisible()
    await expect(page.getByText('新建分类', { exact: true })).toHaveCount(0)
    await expect(page.getByText('导出业务数据', { exact: true })).toHaveCount(0)
  } finally {
    resume()
  }
  await page.getByText('重新统计').click()
  await expect(page.locator('.totals')).toContainText('个文件')
  await page.getByRole('button', { name: '浏览项目资料' }).click()
  await expect(page.locator('[aria-current="page"]').filter({ hasText: '项目资料' })).toBeVisible()
  await expect(page.getByText('上传文件', { exact: true })).toHaveCount(0)
})

test('多文件部分失败后仅重传失败项，回到目录仍保留两个文件', async ({ page, request }) => {
  await login(page, request)
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await click('浏览财务管理')
  await click('上传文件')
  const dialog = page.getByRole('dialog', { name: '上传归档文件' })
  const uploads = []
  await page.route('**/api/upload', async route => {
    uploads.push(route.request().postDataBuffer().toString().includes('receipt-B') ? 'B' : 'A')
    if (uploads.length === 2)
      return route.fulfill({ status: 409, json: { message: '暂时无法写入' } })
    return route.continue()
  })
  await dialog.locator('input[type=file]').setInputFiles(
    ['A', 'B'].map(name => ({
      name: 'receipt-' + name + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(name)
    }))
  )
  await click('上传 2 个文件')
  await expect(dialog.getByRole('alert')).toContainText('暂时无法写入')
  await expect(dialog.getByRole('textbox')).toHaveCount(1)
  await expect(dialog.getByRole('textbox')).toHaveValue('receipt-B')
  await click('上传 1 个文件')
  await expect(dialog).toHaveCount(0)
  expect(uploads).toEqual(['A', 'B', 'B'])
  await page.reload()
  await expect(page.locator('.entry').filter({ hasText: 'receipt-' })).toHaveCount(2)
})

test('按编号存放的资料显示关联姓名，切换目录后旧搜索无法覆盖新结果', async ({ page, request }) => {
  const folder = '02_选手档案/.by-id/id-7031'
  const row = {
    name: 'id-7031',
    path: folder,
    type: 'folder',
    parent: '02_选手档案/.by-id',
    playerName: '李星',
    playerId: 'p1'
  }
  let release
  const hold = new Promise(resolve => {
    release = resolve
  })
  await page.route('**/api/search-archives?*', async route => {
    const q = new URL(route.request().url()).searchParams.get('q')
    if (q === '此前检索') await hold
    return route.fulfill({
      json: { results: q === '此前检索' ? [] : [row], count: 1, truncated: false }
    })
  })
  await page.route('**/api/archive-summary?*', route => {
    if (new URL(route.request().url()).searchParams.get('folder') !== folder)
      return route.continue()
    return route.fulfill({
      json: {
        playerName: '李星',
        playerId: 'p1',
        children: [],
        recent: [],
        fileCount: 0,
        folderCount: 0,
        size: 0,
        partial: false
      }
    })
  })
  await login(page, request)
  const search = page.getByRole('searchbox', { name: '搜索归档' })
  const pending = page.waitForRequest(req => req.url().includes('/api/search-archives?'))
  await search.fill('此前检索')
  await pending
  try {
    await search.fill('李星')
    await page.getByRole('button', { name: '浏览李星 · p1' }).click()
  } finally {
    release()
  }
  await expect(page.locator('.trail')).toContainText('李星 · p1')
  await expect(page.locator('.trail')).not.toContainText('id-7031')
  await expect(page.getByRole('link', { name: '查看选手' })).toHaveAttribute(
    'href',
    /#\/players\/p1$/
  )
  await expect(page.getByText('上传文件', { exact: true })).toHaveCount(0)
  await expect(search).toHaveValue('')
})
