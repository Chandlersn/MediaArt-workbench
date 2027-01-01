import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('现场评奖、手工补录、核对表、生成新批次、跳转证书和变动复核', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: `Bearer ${auth.access_token}` }
  const backup = async () => (await (await request.get('/api/data/export', { headers })).json()).data
  const saved = await backup()
  const send = async (url, data) => {
    const answer = await request.post(url, { headers, data })
    expect(answer.status()).toBe(200)
    return answer.json()
  }
  const projectId = 'event-awards', stage = '省赛'
  const scope = { projectId, stage }
  const sample = {
    projects: [{ id: projectId, name: '冬季艺术展演' }], organizations: [{ id: 'org', name: '青禾艺术' }],
    players: ['周林', '周林', '乔安', '方明', '陆青'].map((name, i) => ({
      ...scope, id: `a${i}`, name, orgId: 'org', category: '钢琴', level: '五级',
      extraFields: [{ name: '参赛组别', type: 'text', value: '少年组' }],
      customFields: i === 0 ? { workName: '晨曦', instructor: '夏老师', registrationScope: scope } : {}
    })),
    finances: [], eventEntries: [], eventRuns: [], deliveries: [],
    certificates: [{ sessionId: 'preserved', certNumber: 'ZS-0008', playerName: '保留原记录', award: '已复核' }],
    certSettings: { templates: { province: 'ZS-{seq:4}' } }
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await send('/api/data/import', { data: sample })
    const path = '/api/data/events'
    const state = async () => (await (await request.get(path, { headers, params: scope })).json())
    const plan = await send(path, { action: 'plan', ...scope, rosterRevision: (await state()).rosterRevision,
      order: sample.players.map(p => p.id), startsAt: '2026-12-27T12:30', venue: '音乐厅',
      groupMode: 'categoryLevel', slotMinutes: 5, breakEvery: 0, breakMinutes: 0 })
    const ids = (await state()).entries.map(item => item.id)
    let revision = plan.revision
    const update = async payload => { revision = (await send(path, { runId: plan.runId, revision, ...payload })).revision }
    await update({ action: 'attendance', attendance: 'present', ids: ids.slice(0, 3) })
    await update({ action: 'attendance', attendance: 'absent', ids: ids.slice(3, 4) })
    await update({ action: 'scores', changes: [9625, 9625, 7200].map((score, i) => ({ id: ids[i], score })) })
    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { user: auth, keys: STORAGE_KEYS })
    const eventPath = `/#/events?${new URLSearchParams({ project: projectId, stage })}`
    await page.goto(eventPath)
    await button('评奖与制证').click()
    const panel = page.locator('.award-panel')
    const rows = panel.locator('tbody tr')
    const columns = panel.locator('thead th')
    const field = (n, name) => page.getByLabel(`${n} 号${name}`, { exact: true })
    const shared = ['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构',
      '艺术类别', '专业等级', '项目名称']
    const rankColumns = ['出场号', '姓名', '艺术类别', '专业等级', '分数', '组内名次', '建议奖项',
      '奖项调整', '证书奖项', '状态', '证书编号', '选送机构']
    const byHeader = (index, label) => rows.nth(index).locator('td').nth(rankColumns.indexOf(label))
    await expect(rows).toHaveCount(5)
    await expect(columns).toHaveText(rankColumns)
    await expect(byHeader(0, '证书奖项')).toHaveText('金奖')
    await expect(byHeader(1, '证书奖项')).toHaveText('金奖')
    await expect(byHeader(2, '证书奖项')).toHaveText('银奖')
    await expect(byHeader(3, '状态')).toHaveText('缺席')
    await expect(byHeader(4, '状态')).toHaveText('待签到')
    await expect(panel).toContainText('1 人待签到或待记分')
    await expect(panel).not.toContainText('钢琴 · 五级')
    await field('002', '奖项').selectOption('1')
    await field('003', '奖项').selectOption('skip')
    await page.getByLabel('评奖方式').selectOption('score')
    await page.getByLabel('第 1 档分界').fill('96.25')
    await expect(field('002', '奖项')).toHaveValue('1')
    await expect(field('003', '奖项')).toHaveValue('skip')
    await button('证书字段').click()
    const detailHeaders = ['出场号', '姓名', '组别', '艺术类别', '专业等级', '作品名称', '指导老师',
      '赛段', '选送机构', '项目名称', '奖项', '状态', '证书编号']
    await expect(columns).toHaveText(detailHeaders)
    await expect(panel).toContainText('批印坊接收 11 列证书字段')
    await expect(field('001', '作品名称')).toHaveValue('晨曦')
    await expect(field('001', '指导老师')).toHaveValue('夏老师')
    await expect(field('001', '组别')).toHaveValue('少年组')
    await expect(field('001', '艺术类别')).toHaveValue('钢琴')
    await expect(field('001', '专业等级')).toHaveValue('五级')
    await expect(field('002', '作品名称')).toHaveValue('')
    await expect(field('004', '组别')).toHaveCount(0)
    await field('001', '作品名称').fill('晨光初稿')
    await field('001', '作品名称').press('Enter')
    await expect(field('002', '作品名称')).toBeFocused()
    await field('001', '指导老师').fill('')
    await field('001', '组别').fill('少年甲组')
    await field('001', '艺术类别').fill('钢琴独奏')
    await field('001', '专业等级').fill('六级')
    for (const name of ['组别', '艺术类别', '专业等级']) await field('002', name).fill('')
    await expect(button('生成 3 份证书')).toBeDisabled()
    await expect(button('导出评奖核对表')).toBeDisabled()
    await button('重新预览').click()
    await expect(button('生成 2 份证书')).toBeEnabled()
    await expect(field('001', '指导老师')).toHaveValue('')
    await expect(field('001', '作品名称')).toHaveValue('晨光初稿')
    await expect(field('002', '组别')).toHaveValue('')
    await expect(rows.nth(0).locator('td').nth(detailHeaders.indexOf('赛段'))).toHaveText('省级展演')
    await field('001', '作品名称').fill('晨光')
    await field('001', '指导老师').fill('刘老师')
    await button('评奖核对').click()
    await expect(byHeader(0, '艺术类别')).toHaveText('钢琴')
    await expect(byHeader(0, '专业等级')).toHaveText('五级')
    await expect(byHeader(0, '组内名次')).toHaveText('1')
    await expect(byHeader(1, '组内名次')).toHaveText('1')
    await button('重新预览').click()
    await expect(button('生成 2 份证书')).toBeEnabled()
    await expect(byHeader(0, '证书编号')).toHaveText('ZS-0009')
    await expect(byHeader(1, '证书编号')).toHaveText('ZS-0010')
    await expect(byHeader(1, '建议奖项')).toHaveText('金奖')
    await expect(byHeader(1, '证书奖项')).toHaveText('银奖')
    await expect(byHeader(2, '状态')).toHaveText('暂不发证')
    const viewport = page.viewportSize()
    await page.setViewportSize({ width: 1740, height: 1120 })
    await page.evaluate(() => { window.scrollTo(0, 0) })
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.screenshot({ path: info.outputPath('awards.png'), animations: 'disabled', fullPage: true })
    await button('证书字段').click()
    await expect(field('001', '作品名称')).toHaveValue('晨光')
    await expect(field('001', '指导老师')).toHaveValue('刘老师')
    await page.evaluate(() => { window.scrollTo(0, 0) })
    await page.screenshot({ path: info.outputPath('awards-fields.png'), animations: 'disabled', fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    const grid = page.getByRole('region', { name: '证书字段核对表' })
    const atEdge = await grid.evaluate(el => {
      el.scrollLeft = el.scrollWidth
      const left = el.getBoundingClientRect().left
      const [number, name] = el.querySelectorAll('tbody tr:first-child td')
      return el.scrollLeft > 0 && Math.abs(number.getBoundingClientRect().left - left) < 3 &&
        name.getBoundingClientRect().left > left && name.getBoundingClientRect().right < left + el.clientWidth
    })
    expect(atEdge).toBe(true)
    await page.setViewportSize(viewport)
    await grid.evaluate(el => { el.scrollLeft = 0 })
    const downloading = page.waitForEvent('download')
    await button('导出评奖核对表').click()
    const file = XLSX.read(await readFile(await (await downloading).path()), { type: 'buffer' })
    expect(file.SheetNames).toEqual(['评奖核对表', '评奖规则'])
    const ledger = XLSX.utils.sheet_to_json(file.Sheets['评奖核对表'], { header: 1, defval: '' })
    expect(ledger[0]).toEqual(['出场号', '现场艺术类别', '现场专业等级', '分数', '组内名次',
      '建议奖项', '状态', '复核', ...shared])
    expect(ledger[1]).toEqual(['001', '钢琴', '五级', 96.25, 1, '金奖', '待生成', '',
      'ZS-0009', '周林', '少年甲组', '金奖', '省级展演', '晨光', '刘老师', '青禾艺术', '钢琴独奏', '六级', '冬季艺术展演'])
    expect(ledger[2][ledger[0].indexOf('组别')]).toBe('')
    expect(ledger[3][ledger[0].indexOf('状态')]).toBe('暂不发证')
    await panel.getByRole('button', { name: /待补作品 1/ }).click()
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText('ZS-0010')
    await button('生成 2 份证书').click()
    await expect(page.getByText(/包含筛选范围外的全部待生成记录/)).toBeVisible()
    await button('确认生成').click()
    await expect(page.getByText('已新增 2 份证书')).toBeVisible()
    await expect(panel.locator('.ev-tag.present')).toHaveCount(2)
    await expect(field('001', '作品名称')).toHaveCount(0)
    const data = await backup()
    expect(data.certificates).toHaveLength(3)
    const cert = data.certificates.find(row => row.certNumber === 'ZS-0009')
    expect(cert).toMatchObject({
      playerId: 'a0', workName: '晨光', instructor: '刘老师', groupName: '少年甲组',
      category: '钢琴独奏', level: '六级', projectName: '冬季艺术展演', certRound: '省级展演'
    })
    expect(data.certificates.find(c => c.certNumber === 'ZS-0010')).toMatchObject({
      award: '银奖', groupName: '', category: '', level: ''
    })
    expect(data.certificates.find(c => c.sessionId === 'preserved').award).toBe('已复核')
    for (const name of ['打开本批证书', '核对批印坊名单', '补录 1 份作品名', '核对交付']) {
      await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('href', new RegExp(`sessionId=${cert.sessionId}`))
    }
    const handoff = await page.getByRole('link', { name: '核对批印坊名单' }).getAttribute('href')
    await page.getByText('补录 1 份作品名').click()
    await expect(page.locator('.session-chip.active')).toContainText('现场评奖')
    const missing = page.locator('.cert-table tbody tr')
    await expect(missing).toHaveCount(1)
    await expect(missing).toContainText('ZS-0010')
    await update({ action: 'scores', changes: [{ id: ids[0], score: 9525 }] })
    await page.getByRole('link', { name: '返回省赛评奖名单' }).click()
    await expect(rows.first()).toContainText('生成后有变化')
    await expect(page.getByLabel('003 号奖项')).toHaveValue('skip')
    await expect(button('生成 0 份证书')).toBeDisabled()
    await rows.first().getByText('ZS-0009').click()
    await expect(page.locator('.cert-table tbody tr')).toHaveCount(1)
    await expect(page.locator('.cert-table tbody tr')).toContainText('晨光')
    await page.goto(new URL(handoff, page.url()).href)
    const dialog = page.getByRole('dialog', { name: '批印坊名单' })
    await expect(dialog).toContainText('本次 2 份')
    await expect(dialog).toContainText('晨光')
    await expect(dialog).toContainText('刘老师')
    await expect(dialog).not.toContainText('保留原记录')
    await expect(dialog.locator('thead th')).toHaveText(shared)
    const handed = dialog.locator('tbody tr').filter({ hasText: 'ZS-0009' })
    await expect(handed.locator('td')).toHaveText(ledger[1].slice(8))
    await expect(dialog).not.toContainText('钢琴 · 五级')
    const confirmResult = dialog.getByLabel('已核对 1 份现场记录，确认沿用台账')
    const download = dialog.getByRole('button', { name: '下载 Excel 单表' })
    await expect(download).toBeDisabled()
    await dialog.getByLabel('仅查看需复核的证书').check()
    await expect(dialog.locator('tbody tr')).toHaveCount(1)
    await expect(handed).toBeVisible()
    await confirmResult.check()
    // A new correction does not change the eleven printable values but does invalidate consent.
    await update({ action: 'scores', changes: [{ id: ids[0], score: 9500 }] })
    await download.click()
    await expect(dialog).toContainText('现场复核信息有变化')
    await expect(confirmResult).not.toBeChecked()
    await expect(download).toBeDisabled()
    await confirmResult.check()
    const [list] = await Promise.all([page.waitForEvent('download'), download.click()])
    const handedBook = XLSX.read(await readFile(await list.path()), { type: 'buffer' })
    const exported = XLSX.utils.sheet_to_json(handedBook.Sheets['证书名单'], { header: 1, defval: '' })
    expect(exported[0]).toEqual(shared)
    expect(exported).toHaveLength(3)
    expect(exported.find(row => row[0] === 'ZS-0009')).toEqual(ledger[1].slice(8))
    await dialog.getByRole('button', { name: '关闭批印坊名单' }).click()
    await page.getByRole('link', { name: '返回省赛评奖名单' }).click()
    await field('003', '奖项').selectOption('auto')
    await button('重新预览').click()
    await expect(button('生成 1 份证书')).toBeEnabled()
    await expect(byHeader(2, '证书编号')).toHaveText('ZS-0011')

    // A successful issue followed by a failed refresh must keep its own
    // receipt. The previous two certificates belong to another batch.
    let writes = 0
    await page.route('**/api/data/event-awards', route => {
      if (route.request().postDataJSON().action === 'issue') {
        writes++
        return route.continue()
      }
      return route.fulfill({ status: 503, json: { message: '模拟刷新中断' } })
    })
    await button('生成 1 份证书').click()
    await button('确认生成').click()
    await expect(panel.getByRole('alert')).toContainText('证书已生成，名单刷新失败')
    await expect(panel).toContainText('已新增 1 份证书')
    await expect(button('生成 1 份证书')).toHaveCount(0)
    await page.getByRole('link', { name: '打开本批证书' }).click()
    await expect(page.locator('.cert-table tbody tr')).toHaveCount(1)
    await expect(page.locator('.cert-table tbody tr')).toContainText('ZS-0011')
    expect(writes).toBe(1)
    await page.goto('/#/delivery?sessionId=' + encodeURIComponent(cert.sessionId))
    const affected = page.locator('.dl-table tr').filter({ hasText: 'ZS-0009' })
    await expect(affected).toContainText('制证后有变化')
    await affected.getByRole('button', { name: '打包' }).click()
    await button('暂不打包').click()
    await expect(affected).toContainText('待打包')
    await affected.getByRole('button', { name: '打包' }).click()
    await button('已核对，按原证打包').click()
    await button('登记交付 · 1 份').click()
    await page.getByLabel('交付方式').selectOption('pickup')
    await page.getByLabel('领取人').fill('周老师')
    await expect(button('核对交付')).toBeDisabled()
    await page.getByLabel('已核对以上证书，仍按原证交付').check()
    await button('核对交付').click()
    await button('确认交付').click()
    await button('查看明细').click()
    await expect(affected).toContainText('交付时已核对原证')
    expect(errors).toEqual([])
  } finally {
    await send('/api/data/import', { data: Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])) })
  }
})
