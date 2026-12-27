import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('现场评奖、手工补录、核对表、生成新批次、跳转证书和变动复核', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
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
    players: ['周林', '周林', '乔安', '方明'].map((name, i) => ({
      ...scope, id: 'a' + i, name, orgId: 'org', category: '钢琴', level: '少年组',
      customFields: i === 0 ? { workName: '晨曦', instructor: '夏老师', registrationScope: scope } : {}
    })),
    finances: [], eventEntries: [], eventRuns: [],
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
    await update({ action: 'attendance', attendance: 'absent', ids: ids.slice(3) })
    await update({ action: 'scores', changes: [9625, 9625, 7200].map((score, i) => ({ id: ids[i], score })) })
    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { user: auth, keys: STORAGE_KEYS })
    const eventPath = '/#/events?' + new URLSearchParams({ project: projectId, stage })
    await page.goto(eventPath)
    await button('评奖与制证').click()
    const rows = page.locator('.award-panel tbody tr')
    await expect(rows).toHaveCount(4)
    await expect(rows.nth(0)).toContainText('拟发 金奖')
    await expect(rows.nth(1)).toContainText('拟发 金奖')
    await expect(rows.nth(2)).toContainText('拟发 银奖')
    await expect(rows.nth(3)).toContainText('缺席')
    await expect(page.getByLabel('001 号作品名称')).toHaveValue('晨曦')
    await expect(page.getByLabel('001 号指导老师')).toHaveValue('夏老师')
    await expect(page.getByLabel('002 号作品名称')).toHaveValue('')
    await page.getByLabel('评奖方式').selectOption('score')
    await page.getByLabel('第 1 档分界').fill('96.25')
    await page.getByLabel('001 号作品名称').fill('晨光')
    await page.getByLabel('001 号指导老师').fill('刘老师')
    await page.getByLabel('003 号奖项').selectOption('skip')
    await expect(button('生成 3 份证书')).toBeDisabled()
    await button('重新预览').click()
    await expect(button('生成 2 份证书')).toBeEnabled()
    await expect(rows.nth(0)).toContainText('ZS-0009')
    await expect(rows.nth(1)).toContainText('ZS-0010')
    await page.screenshot({ path: info.outputPath('awards.png'), fullPage: true })
    const downloading = page.waitForEvent('download')
    await button('导出评奖核对表').click()
    const file = XLSX.read(await readFile(await (await downloading).path()), { type: 'buffer' })
    expect(file.SheetNames).toEqual(['评奖核对表', '评奖规则'])
    const ledger = XLSX.utils.sheet_to_json(file.Sheets['评奖核对表'], { header: 1 })
    expect(ledger[1][4]).toBe(96.25)
    expect(ledger[3][8]).toBe('暂不发证')
    await button('生成 2 份证书').click()
    await button('确认生成').click()
    await expect(page.getByText('已新增 2 份证书')).toBeVisible()
    await expect(page.locator('.award-panel .ev-tag.present')).toHaveCount(2)
    const data = await backup()
    expect(data.certificates).toHaveLength(3)
    const cert = data.certificates.find(row => row.certNumber === 'ZS-0009')
    expect(cert.playerId).toBe('a0')
    expect(cert.workName).toBe('晨光')
    expect(cert.instructor).toBe('刘老师')
    expect(data.certificates.find(c => c.sessionId === 'preserved').award).toBe('已复核')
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
    expect(errors).toEqual([])
  } finally {
    await send('/api/data/import', { data: Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])) })
  }
})
