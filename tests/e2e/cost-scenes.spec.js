import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('换项目更新费用候选，保留已填分类和金额，切换视图不新增费用', async ({
  page,
  request
}, info) => {
  const auth = await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })
  const user = await auth.json()
  const headers = { Authorization: 'Bearer ' + user.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const original = await snapshot()
  const load = async data => {
    const response = await request.post('/api/data/import', { headers, data: { data } })
    expect(response.status(), await response.text()).toBe(200)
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
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const category = dialog.getByLabel('费用分类', { exact: true })
  try {
    await load({
      projects: [
        ...original.projects,
        { id: 'scene-class', name: '暑期研修班', type: '培训活动' },
        { id: 'scene-gala', name: '迎新晚会', type: '艺术展演' }
      ],
      finances: [],
      costCatalog: { items: [] }
    })
    await page.goto('/#/finance/costs?project=scene-class')
    await button('＋ 报销').click()
    await expect(dialog.getByLabel('项目阶段（选填）')).toBeVisible()
    await expect(category).toHaveValue('')
    await button('教材费').click()
    await expect(category).toHaveValue('教材费')
    const charge = dialog.getByLabel('实报金额')
    await expect(charge).toHaveValue('')
    await charge.fill('320')
    await page.screenshot({ path: info.outputPath('cost-scene.png'), animations: 'disabled' })
    await category.fill('教师资料印刷')
    await dialog.getByLabel('关联项目').selectOption('scene-gala')
    await expect(button('教材费')).toHaveCount(0)
    await expect(button('演出费')).toBeVisible()
    await expect(category).toHaveValue('教师资料印刷')
    await expect(charge).toHaveValue('320')
    await button('快速录入').click()
    const cell = dialog.getByLabel('第 1 行费用分类')
    await cell.fill('灯光')
    await page.getByRole('option', { name: /灯光音响/ }).click()
    await expect(cell).toHaveValue('灯光音响')
    await button('取消').click()
    await button('放弃编辑').click()
    await expect(dialog).toHaveCount(0)
    await page.goto('/#/finance/new?type=支出&project=scene-gala')
    await button('服装道具').click()
    await expect(page.getByLabel('类别', { exact: true })).toHaveValue('服装道具')
    await expect(page.getByLabel('金额', { exact: true })).toHaveValue('')
    await page.getByRole('combobox', { name: '类型', exact: true }).click()
    await page.getByRole('option', { name: '收入', exact: true }).click()
    await expect(button('服装道具')).toHaveCount(0)
    const data = await snapshot()
    expect(data.finances).toHaveLength(0)
    expect(data.costCatalog.items).toHaveLength(0)
  } finally {
    await load({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog || { items: [] }
    })
  }
})
