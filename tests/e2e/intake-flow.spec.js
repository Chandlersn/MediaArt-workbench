import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('从创建项目导入报名，按成功导入的项目和赛段核对资料或编排', async ({ page, request }) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () => (await (await request.get('/api/data/load', { headers })).json()).data
  const original = await snapshot()
  const save = async sections => {
    const response = await request.post('/api/data/save', {
      headers, data: { ...sections, _snapshot: true, _revisions: (await snapshot())._revisions }
    })
    expect(response.status()).toBe(200)
  }
  await save({
    projects: [{ id: 'flow-other', name: '夏季展演' }],
    organizations: [{ id: 'flow-org', name: '青禾艺术' }, { id: 'flow-other-org', name: '明月艺术' }],
    players: []
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const link = name => page.locator('.intake-card').getByRole('link', { name, exact: true })
  const choose = async (field, option) => {
    await page.locator('.form-group').filter({ hasText: field }).locator('.custom-select-trigger').click()
    await page.locator('.custom-select-option').getByText(option, { exact: true }).click()
  }
  const upload = csv => page.locator('.intake-card input[type=file]').first().setInputFiles({
    name: '名单.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)
  })
  const confirm = () => page.locator('.confirm-dialog .btn-primary').click()
  try {
    await page.addInitScript(({ auth, k }) => {
      localStorage.setItem(k.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(k.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(k.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(k.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { auth, k: STORAGE_KEYS })
    await page.goto('/#/projects/new')
    await page.getByPlaceholder('请输入项目名称').fill('春季展演')
    await expect(button('创建并导入报名')).toBeDisabled()
    await choose('项目类型 *', '艺术展演')
    await choose('合作机构', '青禾艺术')
    await page.getByPlaceholder('请输入项目名称').click()
    await button('创建并导入报名').click()
    await expect(page).toHaveURL(/#\/intake\?/)
    const projectId = (await snapshot()).projects.find(p => p.name === '春季展演').id
    await expect(page.getByLabel('默认项目')).toHaveValue(projectId)
    await expect(page.getByLabel('默认机构')).toHaveValue('flow-org')
    const download = page.waitForEvent('download')
    await button('下载空白模板').click()
    const book = XLSX.read(await readFile(await (await download).path()), { type: 'buffer', cellNF: true })
    const sheet = book.Sheets['报名名单']
    expect([sheet.G1.v, sheet.H1.v]).toEqual(['级别', '参赛组别'])
    expect([sheet.L1.v, sheet.M1.v]).toEqual(['作品名称', '指导老师'])
    expect([sheet.I2.z, sheet.J2.z]).toEqual(['@', '@'])

    await upload('姓名,机构,项目,赛段,作品名称,指导老师\n陈云,,,,春风,周老师\n李青,明月艺术,夏季展演,复赛,夏夜,李老师\n张明,,,初赛,,\n')
    const skipped = page.getByLabel('导入 张明')
    await skipped.uncheck()
    await page.getByLabel('默认赛段').selectOption('决赛')
    await expect(page.locator('tr').filter({ hasText: '陈云' })).toContainText('决赛')
    await expect(page.locator('tr').filter({ hasText: '李青' })).toContainText('复赛')
    await button('整理资料').click()
    await button('合并报名表').click()
    await expect(page.getByLabel('默认项目')).toHaveValue(projectId)
    await expect(page.getByLabel('默认赛段')).toHaveValue('决赛')
    await expect(skipped).not.toBeChecked()
    // A complete row for another project still requires explicit review.
    await expect(page.getByLabel('导入 李青')).not.toBeChecked()
    await page.getByLabel('导入 李青').check()
    await button('导入所选 2 人').click()
    await confirm()
    await expect(page.getByText('已导入 2 人，失败 0 人，跳过 1 行')).toBeVisible()
    await expect(page.getByText('2 位选手 · 2 家机构')).toBeVisible()
    const players = (await snapshot()).players
    expect(players.find(p => p.name === '陈云')).toMatchObject({ projectId, orgId: 'flow-org', stage: '决赛' })
    expect(players.find(p => p.name === '李青')).toMatchObject({ projectId: 'flow-other', orgId: 'flow-other-org', stage: '复赛' })

    const scopes = page.getByLabel('选择导入项目和赛段')
    await expect(scopes.locator('option')).toHaveCount(3)
    await expect(link('去编排')).toHaveCount(0)
    await expect(link('核对资料')).toHaveCount(0)
    await scopes.selectOption({ label: '夏季展演 · 复赛 · 1 人' })
    await link('核对资料').click()
    await expect(page.getByLabel('筛选催收项目')).toHaveValue('flow-other')
    await expect(page.getByLabel('筛选催收赛段')).toHaveValue('复赛')
    await button('合并报名表').click()
    await scopes.selectOption({ label: '春季展演 · 决赛 · 1 人' })
    await link('去编排').click()
    await expect(page.locator('.ev-controls select').first()).toHaveValue(projectId)
    await expect(page.locator('.ev-controls select').last()).toHaveValue('决赛')
    await page.locator('.ev-controls').getByRole('link', { name: '合并报名表' }).click()
    await expect(page.getByLabel('默认项目')).toHaveValue(projectId)
    await expect(page.getByLabel('默认赛段')).toHaveValue('决赛')

    await page.goto('/#/players?project=flow-other&org=flow-other-org&stage=复赛')
    await button('合并报名表').click()
    await expect(page.getByLabel('默认项目')).toHaveValue('flow-other')
    await expect(page.getByLabel('默认机构')).toHaveValue('flow-other-org')
    await expect(page.getByLabel('默认赛段')).toHaveValue('复赛')
    await upload('姓名,项目,赛段\n林菲,春季展演,决赛\n')
    await expect(page.locator('tr').filter({ hasText: '林菲' })).toContainText('未分配')
    await expect(page.getByLabel('导入 林菲')).not.toBeChecked()
    await button('仅选无冲突项').click()
    await expect(page.getByLabel('导入 林菲')).not.toBeChecked()
    await page.getByLabel('导入 林菲').check()
    await button('导入所选 1 人').click()
    await confirm()
    await expect(link('去编排')).toBeVisible()
    await expect(scopes).toHaveCount(0)
    await link('核对资料').click()
    await expect(page.getByLabel('筛选催收项目')).toHaveValue(projectId)
    await expect(page.getByLabel('筛选催收赛段')).toHaveValue('决赛')

    await page.goto('/#/events?project=flow-other&stage=已取消的赛段')
    await expect(page.getByRole('alert').filter({ hasText: '暂无该赛段' })).toBeVisible()
    await page.locator('.ev-controls').getByRole('link', { name: '合并报名表' }).click()
    await expect(page.getByLabel('默认赛段')).toHaveValue('')
    await upload('姓名,作品名称\n杜琳,春晓\n')
    await expect(page.getByLabel('导入 杜琳')).toBeDisabled()
    await page.getByLabel('默认赛段').selectOption('复赛')
    await expect(page.getByLabel('导入 杜琳')).toBeChecked()
    await page.getByLabel('默认机构').selectOption('flow-other-org')
    await expect(page.locator('tr').filter({ hasText: '杜琳' })).toContainText('明月艺术')
    await page.getByLabel('默认项目').selectOption(projectId)
    await expect(page.getByLabel('默认机构')).toHaveValue('')
    await expect(page.getByLabel('默认赛段')).toHaveValue('初赛')
    await page.getByLabel('默认项目').selectOption('')
    await expect(page.getByText(/导入前指定项目，评奖时才能自动带入/)).toBeVisible()
  } finally {
    await save({ projects: original.projects, organizations: original.organizations, players: original.players })
  }
})
