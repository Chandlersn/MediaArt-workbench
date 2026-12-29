import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { normalizeLibraries } from '../../src/utils/businessLibraries.js'

test('业务资料库按组建库、维护字段、跨库搜索和原资料兼容', async ({ page, request }, info) => {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data.knowledge
  const original = await snapshot()
  const reset = async knowledge => {
    const res = await request.post('/api/data/import', { headers, data: { data: { knowledge } } })
    expect(res.status(), await res.text()).toBe(200)
  }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(
    ({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    },
    { user: auth, keys: STORAGE_KEYS }
  )
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const link = name => page.getByRole('link', { name, exact: true })
  const input = name => page.getByLabel(name, { exact: true })
  const heading = name => page.locator('main h2').filter({ hasText: name })
  const loaded = () => expect(link('打开项目复盘')).toBeVisible()
  const fit = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true)
  const screenshot = file =>
    page.screenshot({ path: info.outputPath(file), fullPage: true, animations: 'disabled' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1010 })
  try {
    await reset({
      guide: [
        {
          id: 'k-original',
          title: '场馆使用须知',
          fields: { steps: '入场前先验票' },
          tags: ['布展'],
          links: [],
          author: '主办方'
        }
      ]
    })
    await page.goto('/#/knowledge')
    await loaded()
    await expect(page).toHaveURL(/#\/libraries$/)
    await expect(page.getByText('知识库', { exact: true })).toHaveCount(0)
    await expect(link('打开历史资料')).toBeVisible()
    await click('新建资料库')
    await input('资料库名称').fill('演出节目')
    await input('分组').fill('项目执行')
    await input('说明').fill('编排演出顺序，跟踪节目时长和联排进度。')
    await click('赛事图标')
    await click('玫红色')
    for (const [i, name, kind] of [
      [1, '节目类型', 'select'],
      [2, '时长（分）', 'number'],
      [3, '演出日期', 'date'],
      [4, '舞台需求', 'textarea']
    ]) {
      await click('添加字段')
      await input('字段名称 ' + i).fill(name)
      await input('字段类型 ' + i).selectOption(kind)
    }
    await input('必填 1').check()
    await input('字段选项 1').fill('舞蹈\n器乐\n合唱')
    await click('上移字段 4')
    await expect(input('字段名称 3')).toHaveValue('舞台需求')
    await page.screenshot({ path: info.outputPath('library-settings.png'), animations: 'disabled' })
    await click('创建资料库')
    await expect(heading('演出节目')).toBeVisible()
    const libraryId = page.url().split('/').at(-1)
    expect(libraryId).toMatch(/^lib_/)
    await link('新增资料').click()
    await expect(input('所属资料库')).toHaveValue(libraryId)
    await input('资料标题').fill('星光合奏')
    await click('保存资料')
    await expect(page.getByRole('alert')).toContainText('必填')
    await input('节目类型').selectOption('器乐')
    await input('时长（分）').fill('4.5')
    await input('演出日期').fill('2026-12-23')
    await input('舞台需求').fill('三支落地话筒')
    await input('标签').fill('开场，少年组')
    await input('记录人').fill('演出统筹组')
    await click('保存资料')
    await expect(page).toHaveURL(/libraries\/records\/r_/)
    await page.reload()
    await expect(page.locator('main')).toContainText('三支落地话筒')
    await screenshot('library-record.png')
    await link('编辑资料').click()
    await input('资料标题').fill('星光合奏 · 少年组')
    await click('保存资料')
    await link('返回所属库').click()
    await expect(page.locator('.records')).toContainText('星光合奏 · 少年组')
    await click('资料库设置')
    await expect(button('移除字段 1')).toBeDisabled()
    await expect(button('删除空库')).toBeDisabled()
    await input('字段名称 1').fill('节目类别')
    await click('保存设置')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.reload()
    await expect(page.locator('.records')).toContainText('节目类别')
    await expect(page.locator('.records')).toContainText('器乐')
    await input('筛选标签').selectOption('少年组')
    await click('表格')
    await expect(page.locator('table')).toContainText('三支落地话筒')
    const pending = page.waitForEvent('download')
    await click('导出 Excel')
    const book = XLSX.read(await readFile(await (await pending).path()))
    expect(XLSX.utils.sheet_to_json(book.Sheets['业务资料'])[0]).toMatchObject({
      节目类别: '器乐',
      '时长（分）': 4.5
    })
    await link('全部资料库').click()
    await loaded()
    await click('调整顺序')
    await click('前移演出节目')
    await expect(link('打开演出节目')).toBeVisible()
    await expect(button('前移演出节目')).toBeEnabled()
    await expect
      .poll(async () => (await snapshot()).libraries.find(l => l.id === libraryId).position)
      .toBe(1)
    await page.reload()
    await loaded()
    await page.setViewportSize({ width: 1440, height: 1120 })
    await screenshot('libraries.png')
    await input('搜索资料库和资料').fill('落地话筒')
    await expect(page.locator('.hits')).toContainText('星光合奏 · 少年组')
    await input('搜索资料库和资料').fill('')
    await page.setViewportSize({ width: 390, height: 844 })
    await fit()
    await click('设置演出节目')
    await fit()
    await click('复制结构')
    await click('创建资料库')
    await expect(heading('演出节目 副本')).toBeVisible()
    await click('资料库设置')
    await click('删除空库')
    await click('确认删除')
    await loaded()
    await expect(link('打开演出节目 副本')).toHaveCount(0)
    await page.setViewportSize({ width: 1440, height: 1010 })
    await page.getByRole('button', { name: /商户库/ }).click()
    await expect(button('商户')).toHaveAttribute('aria-pressed', 'true')
    await click('完成')
    await page.goto('/#/knowledge/k-original')
    await expect(page).toHaveURL(/#\/libraries\/records\/k-original/)
    await expect(page.locator('main')).toContainText('入场前先验票')
    await link('返回所属库').click()
    await expect(heading('历史资料')).toBeVisible()
    await expect(page.locator('.records')).toContainText('入场前先验票')
    expect((await snapshot()).lib_history[0]).toMatchObject({
      id: 'k-original',
      tags: ['布展'],
      fields: { steps: '入场前先验票' }
    })
    await page.route('**/api/permissions/me', route =>
      route.fulfill({ json: { success: true, permissions: { knowledge: ['view'] } } })
    )
    await page.goto('/#/libraries')
    await loaded()
    await expect(button('新建资料库')).toHaveCount(0)
    await expect(button('设置演出节目')).toHaveCount(0)
    await expect(page.locator('.finance-card')).toHaveCount(0)
    await link('打开演出节目').click()
    await expect(page.locator('.records')).toContainText('星光合奏 · 少年组')
    await expect(link('新增资料')).toHaveCount(0)
    await page.locator('.records .body').first().click()
    await expect(page.locator('main')).toContainText('三支落地话筒')
    await expect(button('删除资料')).toHaveCount(0)
    await page.unroute('**/api/permissions/me')
    await page.reload()
    await click('删除资料')
    await click('确认删除')
    await expect(page.locator('main')).toContainText('这里还没有资料')
    const remaining = await snapshot()
    expect(remaining[libraryId]).toEqual([])
    expect(remaining.lib_history[0].id).toBe('k-original')
    expect(errors).toEqual([])
  } finally {
    await reset(normalizeLibraries(original))
  }
})
