import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function setup(page, request) {
  const response = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  const user = await response.json()
  const headers = { Authorization: 'Bearer ' + user.access_token }
  const backup = (await (await request.get('/api/data/export', { headers })).json()).data
  const save = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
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
  const data = {
    projects: [],
    players: [],
    organizations: [],
    eventRuns: [],
    eventEntries: [],
    certificates: [],
    deliveries: [],
    knowledge: {}
  }
  const original = Object.fromEntries(Object.keys(data).map(key => [key, backup[key]]))
  return { data, save, restore: () => save(original) }
}
const fit = async page =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

test('空库直接开始，无弹窗，建好项目回到导入并自动选中，切换概览会记住', async ({
  page,
  request
}, info) => {
  const { data, save, restore } = await setup(page, request)
  const calls = []
  page.on('request', req => calls.push(new URL(req.url()).pathname))
  try {
    await save(data)
    await page.goto('/#/')
    const button = name => page.getByRole('button', { name, exact: true })
    await expect(button('上手模式')).toHaveAttribute('aria-pressed', 'true')
    const guide = page.getByRole('region', { name: '上手指引' })
    await expect(guide.getByText('已有报名表')).toBeVisible()
    expect(calls.filter(p => p === '/api/data/dashboard')).toHaveLength(1)
    for (const path of ['/api/data/workday', '/api/data/load', '/api/data/material-check'])
      expect(calls).not.toContain(path)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('home-start.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await fit(page)
    await guide.getByText('已有报名表').click()
    await expect(page).toHaveURL(/projects\/new\?next=intake/)
    await page.goto('/#/intake')
    await expect(button('选择报名表')).toBeVisible()
    await page.getByRole('link', { name: '先建项目' }).click()
    await page.getByPlaceholder('请输入项目名称').fill('第一次展演')
    await page.getByRole('combobox', { name: '类型', exact: true }).click()
    await page.getByRole('option', { name: '艺术展演', exact: true }).click()
    await button('创建并导入报名').click()
    await expect(page.getByLabel('默认项目')).toHaveValue(/.+/)
    const project = await page.getByLabel('默认项目').inputValue()
    await page.goto('/#/?project=' + encodeURIComponent(project))
    await expect(page.locator('.next-step')).toContainText('把选手加入这个项目')
    await fit(page)
    await page.getByRole('link', { name: '手动添加选手' }).click()
    await expect(page.getByRole('combobox', { name: '所属项目' })).toContainText('第一次展演')
    await page.goto('/#/')
    await button('完整概览').click()
    await expect(page.getByRole('region', { name: '每日工作中心' })).toBeVisible()
    await page.reload()
    await expect(button('完整概览')).toHaveAttribute('aria-pressed', 'true')
    await expect(guide).toHaveCount(0)
  } finally {
    await restore()
  }
})

test('已有项目保留完整概览，可切换建议、核对项目和赛段，归档后不提示报名', async ({
  page,
  request
}, info) => {
  const { data, save, restore } = await setup(page, request)
  const button = name => page.getByRole('button', { name, exact: true })
  const nav = page.getByRole('navigation', { name: '主导航' })
  const selector = page.getByLabel('当前办赛项目')
  try {
    await save({
      ...data,
      projects: [
        { id: 'A', name: '成长艺术节', status: '进行中' },
        { id: 'B', name: '往届音乐会', status: '已归档' }
      ],
      players: [{ id: 'ps', name: '小星', stage: '初赛', projectId: 'A' }]
    })
    await page.goto('/#/?project=A')
    await expect(button('完整概览')).toHaveAttribute('aria-pressed', 'true')
    await button('上手模式').click()
    const next = page.locator('.next-step')
    await expect(next).toContainText('初赛 · 1 人待编排')
    await expect(next.locator('a')).toHaveAttribute(
      'href',
      '#/events?project=A&stage=' + encodeURIComponent('初赛') + '&tab=plan&task=unscheduled&origin=desk'
    )
    await page.screenshot({ path: info.outputPath('home-next.png'), animations: 'disabled' })
    await expect(page.locator('#quick-actions a')).toHaveCount(5)
    await button('更多操作').click()
    await expect(page.locator('#quick-actions')).toContainText('管理业务资料')
    await button('收起').click()
    await button('查看进度与全部待办').click()
    await expect(page.locator('.project-desk .task').first()).toBeVisible()
    await selector.selectOption('B')
    await expect(next).toContainText('项目已归档')
    await expect(page.getByText('导入报名表', { exact: true })).toHaveCount(0)
    await nav.getByRole('link', { name: '项目看板' }).click()
    await expect(page.getByLabel('选择项目')).toHaveValue('B')
    await page.getByLabel('选择项目').selectOption('A')
    await expect(nav.getByRole('link', { name: '概览' })).toHaveAttribute('href', '#/?project=A')
    await nav.getByRole('link', { name: '概览' }).click()
    await expect(selector).toHaveValue('A')
    await expect(next).toContainText('初赛')
    await page.keyboard.press('Control+k')
    await page.getByRole('combobox', { name: '全局搜索' }).fill('报销')
    await page.locator('.gs-item').first().click()
    await expect(page).toHaveURL(/finance\/costs\?project=A/)
  } finally {
    await restore()
  }
})

test('资料不可见时不推断空库，查看账号没有创建或导入入口', async ({ page, request }) => {
  await setup(page, request)
  await page.route('**/api/permissions/me', route =>
    route.fulfill({
      json: {
        success: true,
        role: 'viewer',
        permissions: { projects: ['view'], players: ['view'], organizations: ['view'] }
      }
    })
  )
  await page.route('**/api/data/dashboard', route =>
    route.fulfill({
      json: {
        success: true,
        data: {
          projectCount: 0,
          organizationCount: 0,
          playerCount: 0,
          recentProjects: []
        }
      }
    })
  )
  await page.goto('/#/')
  await expect(page.getByRole('button', { name: '完整概览' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(page.locator('.desk-banner a')).toHaveCount(0)
  await page.getByRole('button', { name: '上手模式' }).click()
  const guide = page.getByRole('region', { name: '上手指引' })
  await expect(guide).toContainText('项目编辑权限')
  await expect(guide.getByRole('link')).toHaveCount(1)
  await expect(guide.getByRole('link')).toHaveText('使用说明')
})
