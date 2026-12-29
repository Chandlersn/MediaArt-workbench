import { expect, test } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function login(page, request) {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  await page.addInitScript(
    ({ auth, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    },
    { auth, keys: STORAGE_KEYS }
  )
  return { Authorization: 'Bearer ' + auth.access_token }
}
const field = page => page.getByRole('combobox', { name: '全局搜索' })

test('任务先于业务结果展示，保留键盘选择并带入项目，不自动新增单据', async ({
  page,
  request
}, info) => {
  const headers = await login(page, request)
  const data = async () =>
    (await (await request.get('/api/data/load?sections=projects', { headers })).json()).data
  const save = async projects => {
    const { _revisions } = await data()
    const response = await request.post('/api/data/save', {
      headers,
      data: { projects, _snapshot: true, _revisions }
    })
    expect(response.status(), await response.text()).toBe(200)
  }
  const original = (await data()).projects
  const project = { id: 'lookup-active', name: '新年音乐会', status: '进行中' }
  let release
  const waiting = new Promise(resolve => {
    release = resolve
  })
  try {
    await save([...original, project])
    await page.route(
      '**/api/search?*',
      async route => {
        await waiting
        await route.fulfill({
          json: {
            total: 1,
            results: { projects: [{ title: '报销制度复核', route: '/projects/lookup-active' }] }
          }
        })
      },
      { times: 1 }
    )
    await page.goto('/#/reports?project=lookup-active')
    await expect(page.getByLabel('选择项目')).toHaveValue(project.id)
    await page.keyboard.press('Control+k')
    const search = field(page)
    const response = page.waitForRequest(req => req.url().includes('/api/search?'))
    await search.fill('我要报销')
    await response
    await expect(page.locator('.gs-item')).toContainText('成本与结算')
    await search.press('ArrowDown')
    release()
    await expect(page.locator('.gs-item')).toHaveCount(2)
    await expect(page.locator('.gs-chosen')).toContainText('成本与结算')
    await page.screenshot({ path: info.outputPath('task-search.png'), animations: 'disabled' })
    await search.press('Enter')
    await expect(page.getByLabel('核算项目')).toHaveValue(project.id)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.goto('/#/reports?project=lookup-active')
    await expect(page.getByLabel('选择项目')).toHaveValue(project.id)
    await search.fill('导入名单')
    await page.locator('.gs-item').filter({ hasText: '合并报名表' }).click()
    await expect(page.getByLabel('默认项目')).toHaveValue(project.id)
  } finally {
    release()
    await save(original)
  }
})

test('无项目上下文时可以直接打开报名导入，范围筛选和受限权限下隐藏任务', async ({
  page,
  request
}) => {
  await login(page, request)
  await page.route('**/api/search?*', route => route.fulfill({ json: { total: 0, results: {} } }))
  await page.goto('/#/archive')
  const search = field(page)
  await search.fill('导入名单')
  await page.locator('.gs-item').filter({ hasText: '合并报名表' }).click()
  await expect(page).toHaveURL(/#\/intake\?tab=registration$/)
  await page.route('**/api/permissions/me', route =>
    route.fulfill({
      json: {
        success: true,
        role: 'viewer',
        permissions: { players: ['view'], projects: ['view'], organizations: ['view'] }
      }
    })
  )
  await page.reload()
  for (const text of ['导入名单', '工资']) {
    await search.fill(text)
    await expect(page.locator('.gs-panel')).toContainText('未找到相关结果')
    await expect(page.locator('.gs-item')).toHaveCount(0)
  }
  await search.fill('签到')
  await expect(page.locator('.gs-item')).toContainText('现场签到')
  await page.locator('.gs-panel').getByRole('button', { name: '筛选', exact: true }).click()
  await page.locator('.gs-chip').first().click()
  await expect(page.locator('.gs-item')).toHaveCount(0)
  await page.locator('.gs-panel').getByRole('button', { name: '重置筛选' }).click()
  await expect(page.locator('.gs-item')).toContainText('现场签到')
})
