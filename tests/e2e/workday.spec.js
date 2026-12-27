import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('每日待办、合并报名表、整理与撤销资料、按机构核对和跟进', async ({ page, request }, testInfo) => {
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
  const backup = Object.fromEntries(['projects', 'players', 'organizations', 'config', 'materialTypes'].map(k => [k, original[k]]))
  await save({
    projects: [{ id: 'intake-pj', name: '青少年展演' }],
    organizations: [{ id: 'intake-org', name: '青禾艺术', contact: '周老师' }],
    players: [], config: { ...original.config, stageMaterials: { 初赛: ['报名表'] } },
    materialTypes: [{ id: 'entry-form', name: '报名表' }]
  })
  const button = name => page.getByRole('button', { name, exact: true })
  const confirm = () => page.locator('.confirm-dialog .btn-primary').click()
  try {
    await page.addInitScript(({ auth, k }) => {
      localStorage.setItem(k.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(k.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(k.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(k.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { auth, k: STORAGE_KEYS })
    await page.goto('/#/')
    await page.getByLabel('待办内容').fill('确认展演时间')
    await page.locator('.daily form button').click()
    const task = page.getByLabel('完成 确认展演时间')
    await expect(task).toBeVisible()
    await task.click()
    await expect(task).toHaveCount(0)
    await page.reload()
    await button('查看已完成待办（1）').click()
    await expect(task).toBeChecked()
    await page.locator('.daily').getByText('合并报名表').click()
    const template = page.waitForEvent('download')
    await button('下载空白模板').click()
    const templateBook = XLSX.read(await readFile(await (await template).path()), { type: 'buffer', cellNF: true })
    expect(templateBook.Sheets['报名名单'].I2.z).toBe('@')
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ['报名名单'], ['学员姓名', '项目名称'], ['李青', '青少年展演']
    ]), '青禾艺术')
    const xlsx = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
    const inputs = page.locator('.intake-card input[type=file]')
    await inputs.first().setInputFiles([
      { name: '名单.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: xlsx },
      { name: '青禾艺术.csv', mimeType: 'text/csv', buffer: Buffer.from('姓名,所属项目\n李青,青少年展演\n陈云,青少年展演\n') }
    ])
    await expect(page.getByText('疑似重复', { exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('registration.png') })
    await button('导入所选 2 人').click()
    await confirm()
    await expect(page.getByText('已导入 2 人，失败 0 人，跳过 1 行')).toBeVisible()
    await expect(page.getByText('2 位选手 · 1 家机构')).toBeVisible()
    await button('整理资料').click()
    await inputs.last().setInputFiles(['李青_报名表.txt', '李青 报名表.pdf'].map(name => ({
      name, mimeType: 'text/plain', buffer: Buffer.from('青禾表单')
    })))
    await button('整理所选 2 份').click()
    await confirm()
    await expect(page.getByText('跳过重复 1 份')).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('files.png') })
    const player = (await snapshot()).players.find(p => p.name === '李青')
    const preview = await request.get('/api/preview-text', { headers, params: {
      name: player.name, source: 'player', playerId: player.id, materialType: '报名表', fileName: '李青_初赛__报名表.txt'
    } })
    expect(preview.status()).toBe(200)
    expect(JSON.stringify(await preview.json())).toContain('青禾表单')
    await button('机构催收').click()
    const message = page.getByLabel('催收文案', { exact: true })
    await expect(message).toHaveValue(/周老师.*[\s\S]*陈云/)
    await expect(message).not.toHaveValue(/李青/)
    const download = page.waitForEvent('download')
    await button('导出缺项清单').click()
    const sheet = XLSX.read(await readFile(await (await download).path()), { type: 'buffer' })
    const missing = XLSX.utils.sheet_to_json(sheet.Sheets['待补资料'])
    expect(missing.map(p => p['姓名'])).toEqual(['陈云'])
    await page.getByLabel('下次跟进').fill('2027-01-20')
    await page.getByLabel('跟进备注').fill('周老师说明天提交')
    await button('记录跟进').click()
    await expect(page.locator('.history')).toContainText('周老师说明天提交')
    await page.screenshot({ path: testInfo.outputPath('org.png') })
    await button('整理资料').click()
    await button('撤销已归档').click()
    await confirm()
    await expect(page.getByText('已撤销', { exact: true })).toBeVisible()
    await page.goto('/#/')
    const follow = page.locator('.daily').getByText(/周老师说明天提交/)
    await expect(follow).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('overview.png') })
    await follow.click()
    await expect(message).toHaveValue(/李青/)
    await expect(message).toHaveValue(/陈云/)
    await expect(page.locator('.history')).toContainText('周老师说明天提交')
  } finally {
    const state = await (await request.get('/api/data/workday', { headers })).json()
    for (const row of [...state.tasks, ...state.followups]) {
      await request.post('/api/data/workday', { headers, data: { id: row.id, action: row.kind === 'task' ? 'remove' : 'toggle', done: true } })
    }
    await save(backup)
  }
})
