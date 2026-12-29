import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('编排出场、重名签到、批量记分、并列晋级、撤销和首页场次', async ({ request, page }, testInfo) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const backup = (await (await request.get('/api/data/export', { headers })).json()).data
  const today = (await (await request.get('/api/data/workday', { headers })).json()).today
  const restore = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status()).toBe(200)
  }
  const projects = [{ id: 'event-project', name: '冬季展演', startDate: today, stageNames: ['初赛', '城市联演', '决赛'] }]
  const organizations = [{ id: 'event-a', name: '星光艺术' }, { id: 'event-b', name: '新月艺术' }]
  const players = ['同名', '同名', '周青', '杨松'].map((name, i) => ({
    id: 'concert-' + i, name, category: '器乐', level: '少年组', stage: '初赛',
    orgId: organizations[i % 2].id, projectId: projects[0].id, phone: '13800000000'
  }))
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const button = name => page.getByRole('button', { name, exact: true })
  const agree = async () => page.locator('.confirm-dialog .btn-primary').click()
  const shot = name => page.screenshot({ path: testInfo.outputPath(name + '.png'), fullPage: true })
  const exportBook = async title => {
    const download = page.waitForEvent('download')
    await button(title).click()
    return XLSX.read(await readFile(await (await download).path()), { type: 'buffer' })
  }
  const fields = ['players', 'projects', 'organizations', 'finances', 'eventRuns', 'eventEntries']
  try {
    await restore({ players, projects, organizations, finances: [], eventRuns: [], eventEntries: [] })
    await page.addInitScript(({ auth, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { auth, keys: STORAGE_KEYS })
    await page.goto('/#/projects/event-project')
    await button('赛事现场').click()
    await page.getByLabel('场地', { exact: true }).fill('音乐厅')
    await page.getByLabel('每人分钟数').fill('3')
    await page.getByLabel('每几人休息').fill('2')
    await page.getByLabel('休息分钟数').fill('5')
    await expect(page.locator('.ev-table tbody tr').nth(2)).toContainText('09:11')
    await button('下移').first().click()
    await shot('schedule')
    await button('保存编排').click()
    await agree()
    await expect(page.locator('.ev-metrics')).toBeVisible()
    const schedule = await exportBook('导出出场与签到表')
    expect(schedule.SheetNames).toEqual(['出场表', '签到表'])
    const list = XLSX.utils.sheet_to_json(schedule.Sheets['出场表'], { header: 1 })
    expect(list[2][0]).toBe('001')
    expect(JSON.stringify(list)).not.toMatch(/13800000000|concert-/)
    const lookup = page.getByLabel('查找签到选手')
    await lookup.fill('同名')
    await lookup.press('Enter')
    await expect(page.getByRole('status').filter({ hasText: '重名' })).toBeVisible()
    for (const number of ['001', '002', '003']) {
      await lookup.fill(number)
      await lookup.press('Enter')
      await expect(lookup).toHaveValue('')
    }
    await button('剩余标缺席（1）').click()
    await agree()
    await expect(button('撤销缺席')).toBeVisible()
    await shot('checkin')
    await page.reload()
    await expect(button('撤销缺席')).toBeVisible()
    await button('成绩录入').click()
    const first = page.getByLabel('001 号成绩')
    await first.fill('100.01')
    await expect(button('保存成绩（1）')).toBeDisabled()
    await first.fill('98.25')
    await first.press('Enter')
    await expect(page.getByLabel('002 号成绩')).toBeFocused()
    await button('从 Excel 粘贴').click()
    const paste = page.getByLabel('粘贴成绩')
    await paste.fill('002\t错名\t98.25\n003\t0')
    await expect(button('载入草稿（1）')).toBeDisabled()
    await paste.fill('002\t98.25\n003\t0')
    await button('载入草稿（2）').click()
    await expect(page.getByLabel('003 号成绩')).toHaveValue('0.00')
    await button('排名与晋级').click()
    await page.locator('.confirm-dialog .btn-secondary').click()
    await button('保存成绩（3）').click()
    await expect(button('保存成绩（0）')).toBeVisible()
    await button('排名与晋级').click()
    await expect(page.locator('.ev-rank')).toHaveText(['1', '1', '3', '—'])
    await page.locator('.ev-limit').fill('1')
    await button('按名次勾选').click()
    await expect(page.getByPlaceholder('目标赛段')).toHaveValue('城市联演')
    await page.getByPlaceholder('目标赛段').fill('决赛')
    await shot('results')
    await button('晋级所选 2 人').click()
    await agree()
    await expect(page.getByText('晋级 · 决赛', { exact: true })).toHaveCount(2)
    const results = await exportBook('导出成绩表')
    const scores = XLSX.utils.sheet_to_json(results.Sheets['成绩与晋级'], { header: 1 })
    expect(scores[2][scores[1].indexOf('分数')]).toBe(98.25)
    expect(scores[4][scores[1].indexOf('分数')]).toBe(0)
    expect(scores[3][scores[1].indexOf('晋级赛段')]).toBe('决赛')
    const roster = async () => (await (await request.get('/api/data/load?sections=players', { headers })).json()).data.players
    const advanced = (await roster()).filter(p => p.stage === '决赛')
    expect(advanced).toHaveLength(2)
    expect(advanced[0].stageHistory[0].note).toContain('98.25')
    await page.locator('.ev-batches summary').click()
    await button('撤销本批晋级').click()
    // The write is complete but the follow-up GET has not yet returned.
    let release
    const gate = new Promise(resolve => { release = resolve })
    const detail = /\/api\/data\/events\?projectId=/
    const refreshing = page.waitForRequest(detail)
    await page.route(detail, async route => {
      await gate
      await route.continue()
    }, { times: 1 })
    try {
      await agree()
      await refreshing
      await expect(page.locator('.ev-batches')).toHaveCount(0)
      await expect.poll(async () => (await roster()).filter(p => p.stage === '决赛').length).toBe(0)
      await page.goto('/#/')
      await expect(page.locator('.daily')).toBeVisible()
    } finally { release() }
    await page.locator('.daily').getByText('冬季展演 · 初赛 · 音乐厅').click()
    await expect(page.locator('.ev-metrics div').nth(1).locator('b')).toHaveText('3')
    await page.locator('.ev-table tbody tr').first().getByRole('link').click()
    await expect(page.locator('.player-events')).toContainText('98.25 分')
    await page.locator('.player-events a').first().click()
    await expect(page.locator('.ev-metrics div').nth(4).locator('b')).toHaveText('3')
    expect(errors).toEqual([])
  } finally {
    await restore(Object.fromEntries(fields.map(key => [key, backup[key]])))
  }
})
