import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function ledger(page, request) {
  const user = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + user.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const original = await snapshot()
  const load = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
  await page.addInitScript(
    ({ keys, user }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    },
    { keys: STORAGE_KEYS, user }
  )
  const button = name => page.getByRole('button', { name, exact: true })
  const restore = () =>
    load(
      Object.fromEntries(
        ['projects', 'players', 'certSettings', 'certificates'].map(key => [key, original[key]])
      )
    )
  return { button, load, original, snapshot, restore }
}

test('从同步进入编号窗口，先看样码，分别保存两类规则，真实续号并保留已有编号', async ({
  page,
  request
}, info) => {
  const { button, load, original, snapshot, restore } = await ledger(page, request)
  const dialog = page.getByRole('dialog', { name: '证书编号规则' })
  const input = name => dialog.getByLabel(name, { exact: true })
  const samples = dialog.locator('.samples b')
  const projectId = 'numbers-show'
  const problems = []
  page.on('pageerror', e => problems.push(e.message))
  const old = 'YS-2028-0010'
  try {
    await load({
      projects: [
        ...original.projects,
        {
          id: projectId,
          name: '春日艺术节',
          type: '培训活动',
          stageNames: ['入班', '授课', '结业']
        }
      ],
      players: [
        ...original.players,
        ...['张星', '李晴', '林笛'].map((name, i) => ({
          id: projectId + i,
          name,
          projectId,
          stage: '入班'
        }))
      ],
      certSettings: {
        templates: { province: 'P{seq:4}', national: 'Q{seq}' },
        defaults: { province: '川', code: 'P', year: 2028 }
      },
      certificates: [
        { certNumber: old, sessionId: 'prior-numbers', playerName: '旧名单', certRound: '另一阶段' }
      ]
    })
    await page.goto('/#/certificates?projectId=' + projectId)
    await expect(page.locator('.session-label')).toBeVisible()
    await button('从选手同步').click()
    await expect(page.getByRole('combobox', { name: '同步项目' })).toContainText('春日艺术节')
    await expect(page.getByRole('combobox', { name: '同步阶段' })).toContainText('结业')
    await expect(page.locator('.number-summary')).toContainText('P0001')
    await button('调整编号规则').click()
    await expect(samples).toHaveText(['P0001', 'P0002', 'P0003'])
    await dialog.getByText('按年编号', { exact: true }).click()
    await input('编号前缀').fill('YS')
    await input('每次增加').fill('2')
    await expect(samples).toHaveText(['YS-2028-0012', 'YS-2028-0014', 'YS-2028-0016'])
    await expect(dialog).toContainText('已有 YS-2028-0010，每次加 2')
    await page.screenshot({ path: info.outputPath('number-styles.png'), animations: 'disabled' })
    await button('国赛 / 全国展演').click()
    await expect(samples).toHaveText(['Q1', 'Q2', 'Q3'])
    await button('自由组合格式').click()
    const fmt = input('自定义编号格式')
    await fmt.fill('国-')
    await expect(button('保存规则')).toBeDisabled()
    await button('＋ 流水号').click()
    await fmt.press('Home')
    await fmt.press('ArrowRight')
    await button('＋ 年份').click()
    await input('流水号最少几位').fill('3')
    await input('从几号开始').fill('101')
    await expect(samples).toHaveText(['国2028-101', '国2028-102', '国2028-103'])
    await page.screenshot({ path: info.outputPath('number-custom.png'), animations: 'disabled' })
    await input('每次增加').fill('0')
    await expect(button('保存规则')).toBeDisabled()
    await button('常规阶段').click()
    await button('保存规则').click()
    await expect(dialog.getByRole('alert')).toContainText('正整数')
    await input('每次增加').fill('1')
    await button('常规阶段').click()
    await expect(samples.first()).toHaveText('YS-2028-0012')
    expect((await snapshot()).certSettings.templates.province).toBe('P{seq:4}')
    await page.route(
      '**/api/data/save',
      route =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ success: false, message: '模拟保存失败' })
        }),
      { times: 1 }
    )
    await button('保存规则').click()
    await expect(dialog.getByRole('alert')).toContainText('保存失败')
    await expect(input('编号前缀')).toHaveValue('YS')
    await button('保存规则').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.number-summary')).toContainText('YS-2028-0012')
    const saved = await snapshot()
    expect(saved.certificates.map(c => c.certNumber)).toEqual([old])
    expect(saved.certSettings.templates.national).toBe('国{year}-{seq:3}')
    await button('开始同步').click()
    await expect(page.locator('.number-summary')).toHaveCount(0)
    expect((await snapshot()).certificates.map(c => c.certNumber).sort()).toEqual([
      old,
      'YS-2028-0012',
      'YS-2028-0014',
      'YS-2028-0016'
    ])
    await page.reload()
    await expect(page.locator('.session-label')).toBeVisible()
    await page.keyboard.press('Control+k')
    await page.keyboard.insertText('证书编号')
    await page.getByText('选样式、预览并设置证书编号', { exact: true }).click()
    await expect(samples.first()).toHaveText('YS-2028-0018')
    await button('国赛 / 全国展演').click()
    await expect(samples.first()).toHaveText('国2028-101')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button('取消').click()
    await expect(dialog).toHaveCount(0)
    expect(problems).toEqual([])
  } finally {
    await restore()
  }
})

test('同步隔离同选手旧项目，补齐本阶段报名信息，跳过归属不明的旧证书', async ({
  page,
  request
}) => {
  const { button, load, original, snapshot, restore } = await ledger(page, request)
  const projectId = 'ledger-training'
  const certRound = '结业'
  const scope = { projectId, stage: certRound }
  const previous = (i, id, certNumber) => ({
    playerId: projectId + i,
    playerName: '原姓名',
    projectId: id,
    certRound,
    certNumber,
    sessionId: 'old-' + certNumber,
    workName: '旧作品'
  })
  try {
    await load({
      projects: [
        ...original.projects,
        { id: projectId, name: '夏季培训班', type: '培训活动', stageNames: ['入班', certRound] },
        { id: 'ledger-winter', name: '冬季培训班', type: '培训活动' }
      ],
      players: [
        ...original.players,
        ...['张星', '李晴', '林笛', '刘青'].map((name, i) => ({
          id: projectId + i,
          name,
          ...scope,
          customFields: { registrationScope: scope, workName: '新曲', instructor: '张老师' }
        }))
      ],
      certSettings: { templates: { province: 'A{seq:2}-{seq:4}', national: 'Q{seq}' } },
      certificates: [
        previous(0, 'ledger-winter', 'A09-0009'),
        previous(1, projectId, 'A01-0001'),
        previous(2, '', 'A02-0002'),
        previous(3, projectId, 'A03-0003'),
        previous(3, projectId, 'A04-0004')
      ]
    })
    await page.goto('/#/certificates?projectId=' + projectId)
    await expect(page.locator('.session-label')).toBeVisible()
    await button('从选手同步').click()
    await expect(page.locator('.number-summary')).toContainText('A10-0010')
    await button('开始同步').click()
    await expect(page.locator('.sync-review')).toContainText('林笛 · 缺少项目归属')
    await expect(page.locator('.sync-review')).toContainText('刘青 · 有多份可能匹配的证书')
    const { certificates } = await snapshot()
    expect(certificates).toHaveLength(6)
    const get = number => certificates.find(c => c.certNumber === number)
    expect(get('A09-0009')).toMatchObject({ playerName: '原姓名', projectId: 'ledger-winter' })
    expect(get('A10-0010')).toMatchObject({
      projectId,
      playerName: '张星',
      workName: '新曲',
      instructor: '张老师'
    })
    expect(get('A01-0001')).toMatchObject({
      playerName: '李晴',
      workName: '旧作品',
      instructor: '张老师'
    })
    expect(certificates.filter(c => c.playerName === '原姓名')).toHaveLength(4)
    await button('收起提示').click()
    await expect(page.locator('.sync-review')).toHaveCount(0)
  } finally {
    await restore()
  }
})
