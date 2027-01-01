import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('项目看板跨赛段和批次汇总、跳转、简报与无个人明细的项目报表', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const get = async (path, params) => (await (await request.get(path, { headers, params })).json())
  const saved = (await get('/api/data/export')).data
  const send = async (url, data) => {
    const answer = await request.post(url, { headers, data })
    expect(answer.status()).toBe(200)
    return answer.json()
  }
  const projectId = 'winter', stage = '初赛'
  const scope = { projectId, stage }
  const sample = {
    projects: [
      { id: projectId, name: '冬季青少年艺术展演', status: '进行中', startDate: '2026-12-20', endDate: '2027-01-03' },
      { id: 'next', name: '春季艺术节', status: '筹备中' }
    ],
    organizations: ['青禾艺术', '艺星画院', '飞鸟剧团'].map((name, i) => ({ name, id: 'org' + i })),
    players: Array.from({ length: 112 }, (_, i) => ({
      projectId, stage: i < 100 ? stage : '决赛', id: 'a' + i, name: '示例选手' + i,
      orgId: 'org' + i % 3, category: '钢琴', level: '少年组'
    })),
    finances: [{ id: 'f', type: '收入', projectId, amount: 12345.67, category: '赞助费' }],
    eventEntries: [], eventRuns: [], deliveries: [],
    certificates: Array.from({ length: 50 }, (_, i) => ({
      projectId, certNumber: 'ZS-' + i, playerName: '示例选手' + i, sessionId: i < 44 ? 'first' : 'second',
      orgName: i < 36 ? '青禾艺术' : '艺星画院', award: '金奖', packed: i < 48 ? '已打包' : '未打包',
      missingWorkName: i === 49 ? 1 : 0, workName: i === 49 ? '' : '晨光'
    })),
    certSettings: { sessionMeta: { first: { name: '市级展演 · 首批' }, second: { name: '市级展演 · 增补' } } }
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const errorLog = []
  page.on('pageerror', e => errorLog.push(e.message))
  try {
    await send('/api/data/import', { data: sample })
    const path = '/api/data/events'
    const state = () => get(path, scope)
    const plan = await send(path, { action: 'plan', ...scope, rosterRevision: (await state()).rosterRevision,
      order: sample.players.slice(0, 100).map(p => p.id), startsAt: '2026-12-27T12:30', venue: '音乐厅',
      groupMode: 'categoryLevel', slotMinutes: 3, breakEvery: 0, breakMinutes: 0 })
    const ids = (await state()).entries.map(item => item.id)
    let revision = plan.revision
    const update = async payload => { revision = (await send(path, { runId: plan.runId, revision, ...payload })).revision }
    await update({ action: 'attendance', attendance: 'present', ids: ids.slice(0, 78) })
    await update({ action: 'attendance', attendance: 'absent', ids: ids.slice(78, 83) })
    await update({ action: 'scores', changes: ids.slice(0, 70).map((id, i) => ({ id, score: i * 100 })) })
    const delivery = '/api/data/delivery'
    const certs = (await get(delivery, { sessionId: 'first' })).certificates
    for (const [receivingOrg, method] of [['青禾艺术', 'pickup'], ['艺星画院', 'courier']]) {
      const versions = Object.fromEntries(certs.filter(c => c.receivingOrg === receivingOrg).map(c => [c.certNumber, c.version]))
      await send(delivery, { sessionId: 'first', action: 'dispatch', receivingOrg, versions,
        method, carrier: '邮政', tracking: '测试运单', contact: '测试联系人' })
    }

    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text } } })
    }, { user: auth, keys: STORAGE_KEYS })
    await page.goto('/#/projects')
    await page.locator('.project-card').filter({ hasText: '冬季青少年艺术展演' }).getByText('项目看板').click()
    const report = page.locator('.report-page')
    const tasks = report.locator('.tasks tbody tr')
    await expect(tasks).toHaveCount(7)
    await expect(report.locator('.caption')).toContainText('83%')
    await expect(report.locator('.wheel')).toContainText('72%')
    await page.screenshot({ path: info.outputPath('report.png'), fullPage: true, animations: 'disabled' })
    await page.locator('.wb-theme').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.screenshot({ path: info.outputPath('report-dark.png'), fullPage: true, animations: 'disabled' })
    await page.locator('.wb-theme').click()
    await button('复制简报').click()
    const brief = await page.evaluate(() => window.copied)
    expect(brief).toContain('报名 112 人')
    expect(brief).not.toMatch(/示例选手|测试运单|赞助费|12345/)
    await button('项目收支').click()
    await expect(report.locator('.money-totals')).toContainText('12,345.67')
    await button('赛段进度').click()
    await expect(report.locator('.stages tbody tr')).toHaveCount(2)
    await page.getByLabel('筛选当前表格').fill('音乐厅')
    await expect(report.locator('.stages tbody tr')).toHaveCount(1)
    const downloading = page.waitForEvent('download')
    await button('导出项目报表').click()
    const book = XLSX.read(await readFile(await (await downloading).path()), { type: 'buffer' })
    expect(book.SheetNames).toEqual(['项目概况', '待处理', '赛段进度', '机构统计', '制证交付', '奖项分布'])
    expect(XLSX.utils.sheet_to_json(book.Sheets['赛段进度'])).toHaveLength(2)
    expect(JSON.stringify(book.Sheets)).not.toMatch(/示例选手|测试运单|测试联系人|赞助费|12345\.67/)
    await report.getByRole('button', { name: /待处理/ }).click()
    await report.getByRole('link', { name: '成绩录入' }).click()
    await expect(button('成绩录入')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.ev-task')).toContainText('剩余 8 人')
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(8)
    await expect(page.getByLabel('071 号成绩')).toBeVisible()
    await page.screenshot({ path: info.outputPath('task-focus.png'), animations: 'disabled' })
    await button('项目看板').click()
    await report.getByRole('link', { name: '补作品名' }).click()
    await expect(page.locator('.session-chip.active')).toContainText('增补')
    await expect(page.locator('.stat-cards .stat-card .num').first()).toHaveText('1')
    await page.goBack()
    await report.getByRole('link', { name: '签收记录' }).click()
    await expect(page.locator('.dl-scope')).toContainText('冬季青少年艺术展演')
    await expect(page.locator('.dl-record')).toHaveCount(1)
    await expect(page.locator('.dl-record').first()).toContainText('测试运单')
    await page.goBack()
    await report.getByRole('link', { name: '项目详情' }).click()
    await page.getByRole('link', { name: '查看全部批次' }).click()
    await expect(button('制证交付')).toHaveAttribute('aria-pressed', 'true')
    await expect(report.locator('.batches tbody tr')).toHaveCount(2)
    await report.getByRole('button', { name: /待处理/ }).click()
    const select = page.getByLabel('选择项目', { exact: true })
    await select.selectOption('next')
    await expect(report).toContainText('暂无待处理事项')
    await expect(report).not.toContainText('市级展演')
    await select.selectOption(projectId)
    await expect(tasks).toHaveCount(7)
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(report.getByRole('link', { name: '成绩录入' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
    await page.screenshot({ path: info.outputPath('report-mobile.png'), fullPage: true, animations: 'disabled' })
    await page.goto('/#/reports?project=removed')
    await expect(report.getByRole('alert')).toContainText('项目已删除或不存在')
    await expect(button('导出项目报表')).toBeDisabled()
    await report.getByRole('link', { name: '重新选择项目' }).click()
    await expect(select).toBeVisible()
    expect(errorLog).toEqual([])
  } finally {
    await send('/api/data/import', { data: Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])) })
  }
})

test('看板忽略过期响应，无查看权限时隐藏相关栏目，剪贴板被禁用时可手动复制', async ({ page, request }) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  await page.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
  }, { user: auth, keys: STORAGE_KEYS })

  let unblock
  const slow = new Promise(resolve => { unblock = resolve })
  const projects = [{ id: 'first', name: '项目一' }, { id: 'slow', name: '项目二' }, { id: 'last', name: '项目三' }]
  const endpoint = '/api/data/project-report'
  const delayed = res => res.url().includes(endpoint + '?projectId=slow')
  await page.route('**' + endpoint + '*', async route => {
    const projectId = new URL(route.request().url()).searchParams.get('projectId')
    if (projectId === 'slow') await slow
    const n = projectId === 'last' ? 25 : 1
    const counts = { active: n, received: 0, ready: 0, sent: 0, unpacked: n, missingOrg: 0, withdrawn: 0, missingWork: 0 }
    const batches = Array.from({ length: n }, (_, i) => ({
      ...counts, unpacked: 1, active: 1, id: String(i), name: projectId + '-' + (i + 1)
    }))
    await route.fulfill({ json: { success: true, projectId, projects, report: {
      generatedAt: '2026-12-27T10:30:22+08:00', certificates: { ...counts, batches, awards: [] }
    } } })
  })
  await page.goto('/#/reports?project=first')
  const select = page.getByLabel('选择项目', { exact: true })
  const report = page.locator('.report-page')
  await expect(report).toContainText('first-1')
  const start = page.waitForRequest(delayed)
  await select.selectOption('slow')
  await start
  const finished = page.waitForResponse(delayed)
  await select.selectOption('last')
  await expect(report).toContainText('last-1')
  unblock()
  await (await finished).finished()
  await report.getByRole('button', { name: '下一页' }).click()
  await expect(report.locator('tbody tr')).toHaveCount(5)
  await expect(report).toContainText('last-25')
  await report.getByLabel('筛选当前表格').fill('last-19')
  await expect(report.locator('tbody tr')).toHaveCount(1)
  await expect(report).not.toContainText('slow-1')
  await expect(report).not.toContainText('赛事进度')
  await expect(report).not.toContainText('项目收支')
  await report.getByRole('button', { name: '复制简报' }).click()
  await expect(report.locator('textarea')).toHaveValue(/项目三.*\n有效证书 25 份/)
  await expect(report.locator('textarea')).toBeFocused()
})
