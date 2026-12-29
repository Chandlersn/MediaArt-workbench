import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('新建项目突出两项必填信息，展开设置后保留输入并定位错误，编辑保留完整表单', async ({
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
    (await (await request.get('/api/data/load?sections=projects', { headers })).json()).data
      .projects
  const before = await snapshot()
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
  const button = name => page.getByRole('button', { name, exact: true })
  const combo = name => page.getByRole('combobox', { name, exact: true })
  const create = button('创建项目')
  const next = button('创建并导入报名')
  const toggle = button('更多设置')
  const budget = page.getByPlaceholder('请输入项目预算')
  const manager = page.getByPlaceholder('请输入负责人姓名')
  const fill = async name => {
    await page.getByPlaceholder('请输入项目名称').fill(name)
    await combo('类型').click()
    await page.getByRole('option', { name: '比赛活动', exact: true }).click()
  }
  const fit = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  try {
    await page.route(
      '**/api/data/load?sections=*projectFieldDefaults*',
      route => route.abort('failed'),
      { times: 1 }
    )
    await page.goto('/#/projects/new')
    await expect(create).toBeDisabled()
    await expect(next).toHaveClass(/btn-secondary/)
    await expect(manager).toBeHidden()
    await expect(combo('合作机构')).toBeVisible()
    await fill('少儿音乐节')
    await expect(page.getByRole('alert')).toContainText('保留已填写的内容')
    await expect(create).toBeDisabled()
    await button('重新加载').click()
    await expect(create).toBeEnabled()
    await expect(page.getByPlaceholder('请输入项目名称')).toHaveValue('少儿音乐节')
    await expect(create).toHaveClass(/btn-primary/)
    await toggle.press('Space')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await manager.fill('王老师')
    await budget.fill('-1')
    await toggle.click()
    await expect(budget).toBeHidden()
    await create.click()
    await expect(budget).toBeFocused()
    await expect(manager).toHaveValue('王老师')
    await budget.fill('3000')
    await toggle.click()
    await create.click()
    await expect(page).toHaveURL(/#\/projects$/)
    const saved = (await snapshot()).find(item => item.name === '少儿音乐节')
    expect(saved).toMatchObject({ manager: '王老师', budget: 3000, status: '筹备中' })
    await page.goto('/#/projects/' + saved.id + '/edit')
    await expect(toggle).toHaveCount(0)
    await expect(manager).toBeVisible()
    await expect(manager).toHaveValue('王老师')
    await expect(button('配置阶段')).toBeVisible()
    await expect(button('添加字段')).toBeVisible()

    await page.goto('/#/projects/new?next=intake')
    await fill('校园合唱展演')
    await expect(next).toHaveClass(/btn-primary/)
    await expect(next).toBeEnabled()
    await expect(page.getByText(/下一步导入报名表/)).toBeVisible()
    await expect(page.locator('.toast-container')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('project-start.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await fit()
    await toggle.click()
    await fit()
    await toggle.click()
    await create.click()
    await expect(page).toHaveURL(/#\/\?project=/)
    const target = (await snapshot()).find(item => item.name === '校园合唱展演')
    expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('project')).toBe(
      target.id
    )

    await page.route('**/api/permissions/me', route =>
      route.fulfill({
        json: {
          success: true,
          role: 'editor',
          permissions: { projects: ['view', 'edit'], players: ['view'] }
        }
      })
    )
    await page.goto('/#/projects/new?next=intake')
    await fill('无名单权限')
    await expect(create).toBeEnabled()
    await expect(create).toHaveClass(/btn-primary/)
    await expect(next).toHaveCount(0)
    await expect(page.getByText(/下一步导入报名表/)).toHaveCount(0)
  } finally {
    const response = await request.post('/api/data/import', {
      headers,
      data: { data: { projects: before } }
    })
    expect(response.status(), await response.text()).toBe(200)
  }
})
