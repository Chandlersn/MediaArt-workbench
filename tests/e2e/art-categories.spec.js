import { expect, test } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('艺术类别可手填、跨页筛选并复用历史及导入项，编辑只取原始单行', async ({
  page,
  request
}, info) => {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/load?sections=players', { headers })).json()).data.players
  const previous = await snapshot()
  const reset = async players => {
    const response = await request.post('/api/data/import', {
      headers,
      data: { data: { players } }
    })
    expect(response.status(), await response.text()).toBe(200)
  }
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
  const errors = []
  const loads = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.pathname === '/api/data/load') loads.push(url.searchParams)
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const button = name => page.getByRole('button', { name, exact: true })
  const combo = name => page.getByRole('combobox', { name, exact: true })
  const option = name => page.getByRole('option', { name, exact: true })
  const choose = async (label, name) => {
    await combo(label).click()
    await option(name).click()
  }
  const category = page.getByLabel('自定义艺术类别', { exact: true })
  const cards = page.locator('.player-card')
  const nameField = page.getByPlaceholder('请输入姓名', { exact: true })
  const save = async label => {
    const saving = page.waitForRequest(
      req => req.url().endsWith('/api/data/save') && req.method() === 'POST'
    )
    await button(label).click()
    await expect(page).toHaveURL(/#\/players$/)
    return (await saving).postDataJSON()
  }
  try {
    await reset(
      Array.from({ length: 13 }, (_, i) => ({
        id: 'artist-' + i,
        name: '演示选手' + i,
        gender: '男',
        category: i === 0 ? '  Hip   Hop  ' : i === 1 ? 'ｈｉｐ hop' : '舞蹈'
      }))
    )
    await page.goto('/#/players')
    await expect(cards).toHaveCount(10)
    await button('2').click()
    await expect(cards).toHaveCount(3)
    await choose('筛选类别', 'Hip Hop')
    await expect(cards).toHaveCount(2)
    await choose('筛选类别', '全部类别')
    await expect(cards).toHaveCount(10)

    await button('批量导入').click()
    const file = page.waitForEvent('download')
    await button('下载CSV模板').click()
    await file
    await page.locator('.fda input[type=file]').setInputFiles({
      name: '艺术类别.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('姓名,性别,艺术类别\n示例小禾,女,  书法  \n')
    })
    await button('预览').click()
    await button('确认导入').click()
    await expect(page.getByText('成功导入：1 条')).toBeVisible()
    await button('完成').click()
    await choose('筛选类别', '书法')
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('示例小禾')

    const choices = page.waitForResponse(
      '**/api/data/load?sections=organizations,projects&view=playerChoices'
    )
    await button('添加选手').click()
    const data = (await (await choices).json()).data
    expect(data.artCategories).toContain('书法')
    expect(data.artCategories).toContain('Hip Hop')
    expect(data.players).toBeUndefined()
    expect(data.player).toBeUndefined()
    await nameField.fill('林清')
    await choose('类别', '自定义类别…')
    await expect(category).toBeFocused()
    await category.fill('　 ')
    await button('添加选手').click()
    await expect(page.getByText('艺术类别不能为空')).toBeVisible()
    await category.fill('  民族器乐  ')
    const create = await save('添加选手')
    expect(create._playerCreate.category).toBe('民族器乐')
    await choose('筛选类别', '民族器乐')
    await expect(cards).toHaveCount(1)
    await expect(cards).toContainText('林清')

    await button('添加选手').click()
    await nameField.fill('许小羽')
    await page.getByPlaceholder('请输入专业等级').fill('少年组')
    await choose('类别', '民族器乐')
    await combo('类别').click()
    await expect(option('民族器乐')).toHaveAttribute('aria-selected', 'true')
    await expect(option('Hip Hop')).toHaveCount(1)
    await expect(page.locator('.toast-container')).toHaveCount(0)
    await page.screenshot({ path: info.outputPath('art-categories.png') })
    await page.keyboard.press('Escape')

    const edit = page.waitForResponse(response =>
      response.url().endsWith('&view=playerChoices&playerId=artist-0')
    )
    await page.goto('/#/players/artist-0/edit')
    const row = (await (await edit).json()).data
    expect(row.player.id).toBe('artist-0')
    expect(row.players).toBeUndefined()
    await expect(combo('类别')).toContainText('Hip Hop')
    await button('手动输入').click()
    await category.fill('暂时改名')
    await button('取消输入').click()
    await expect(combo('类别')).toContainText('Hip Hop')
    await nameField.fill('编辑姓名')
    const update = await save('保存修改')
    expect(update._playerEdit.before).toEqual(row.player)
    expect(update._playerEdit.changes.category).toBe('  Hip   Hop  ')
    expect((await snapshot()).find(p => p.id === 'artist-0').category).toBe('  Hip   Hop  ')
    expect(
      loads.filter(
        q =>
          !q.has('view') && (!q.has('sections') || q.get('sections').split(',').includes('players'))
      )
    ).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await reset(previous)
  }
})
