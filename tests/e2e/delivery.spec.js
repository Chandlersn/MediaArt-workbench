import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('证书按机构核对、分次交付、备份、签收、作废与自取', async ({ page, request }, info) => {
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
  const cert = (id, playerName, workName, award, orgName = '青禾艺术') => ({
    certNumber: 'ZS-000' + id, sessionId: 'winter', playerName, workName, award, orgName,
    certRound: '省级展演', packed: '待核对'
  })
  const sample = {
    certSettings: { sessionMeta: { winter: { name: '冬季展演 · 省赛' }, spring: { name: '春季展演' } } },
    certificates: [
      { ...cert(1, '周林', '晨光', '金奖'), groupName: '少年组' }, cert(2, '李珊', '小溪', '银奖'),
      { ...cert(3, '许远', '海岸', '银奖', '青禾分校'), receivingOrg: '青禾艺术' },
      cert(4, '刘冬', '青山', '金奖', '星辰画室'), cert(5, '高婉', '黎明', '退赛'),
      cert(6, '张田', '花园', '铜奖', ''), { ...cert(1, '同号选手', '飞鸟', '金奖'), sessionId: 'spring' }
    ],
    deliveries: []
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await send('/api/data/import', { data: sample })
    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    }, { user: auth, keys: STORAGE_KEYS })
    await page.goto('/#/certificates?sessionId=winter')
    await expect(page.locator('.session-chip.active')).toContainText('冬季展演')
    await button('证书交付').click()
    await page.locator('.dl-groups button').filter({ hasText: '青禾艺术' }).click()
    const field = page.getByLabel('证书号', { exact: true })
    const scan = async code => {
      await field.fill(code)
      await field.press('Enter')
    }
    const feedback = page.locator('.dl-feedback')
    await scan('ZS-0004')
    await expect(feedback).toContainText('机构不符')
    await scan('ZS-0005')
    await expect(feedback).toContainText('退赛')
    // The first scan reaches SQLite, then its response is lost while a second scan waits.
    let release
    const held = new Promise(resolve => { release = resolve })
    const requests = []
    await page.route('**/api/data/delivery', async route => {
      requests.push(route.request().postDataJSON().certNumber)
      if (requests.length > 1) return route.continue()
      await route.fetch()
      await held
      await route.abort()
    })
    await scan('ZS-0001')
    await scan('ZS-0002')
    await scan('ZS-0004')
    release()
    await expect(page.locator('.dl-review')).toContainText('台账已符合，无需重复操作 · ZS-0001')
    await expect(page.locator('.dl-review')).toContainText('ZS-0004 · 收件机构不符')
    await button('仅重试未保存的 1 份').click()
    await expect(feedback).toContainText('李珊')
    await expect(page.locator('.dl-review')).toContainText('ZS-0004 · 收件机构不符')
    await expect(field).toBeDisabled()
    await button('已核对').click()
    await expect(field).toBeEnabled()
    expect(requests).toEqual(['ZS-0001', 'ZS-0002'])
    await page.unroute('**/api/data/delivery')
    await scan('ZS-0002')
    await expect(feedback).toContainText('请勿重复装入')
    await page.locator('.dl-table tr').filter({ hasText: '周林' }).getByText('撤回').click()
    await expect(feedback).toContainText('已撤回')
    await scan('ZS-0001')
    await expect(feedback).toContainText('周林')
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: info.outputPath('delivery.png'), fullPage: true, animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await button('登记交付 · 2 份').click()
    await expect(page.locator('.dl-table tbody tr')).toHaveCount(2)
    await page.getByLabel('快递公司').fill('邮政')
    await page.getByRole('link', { name: '返回证书管理' }).click()
    await expect(page.getByRole('dialog', { name: '交付信息尚未登记' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByLabel('快递公司')).toHaveValue('邮政')
    await page.getByLabel('运单号').fill('001987')
    await button('核对交付').click()
    await expect(page.getByText(/还有 1 份未打包/)).toBeVisible()
    await button('确认交付').click()
    await expect(page.locator('.dl-record')).toContainText('001987')
    const state = await backup()
    expect(state.deliveries[0].manifest).toHaveLength(2)
    expect(state.deliveries[0].manifest[0].groupName).toBe('少年组')
    state.certificates.find(c => c.certNumber === 'ZS-0001' && c.sessionId === 'winter').groupName = '青年组'
    await send('/api/data/import', { data: { certificates: state.certificates } })
    expect(state.certificates.filter(c => c.packed === '已打包')).toHaveLength(2)
    expect(state.certificates.find(c => c.sessionId === 'spring').packed).toBe('待核对')
    await page.goto('/#/')
    await page.getByRole('link', { name: /1 单待签收/ }).click()
    await expect(page.getByLabel('交付状态')).toHaveValue('sent')
    await button('登记签收').click()
    await button('确认签收').click()
    await expect(page.locator('.dl-empty')).toContainText('没有符合')
    await page.getByLabel('交付状态').selectOption('')
    await expect(page.locator('.dl-record')).toContainText('已签收')
    await button('查看明细').click()
    await expect(page.locator('.dl-table tbody tr')).toHaveCount(2)
    await expect(page.locator('.dl-table tbody tr').first()).toContainText('少年组 → 青年组')
    await button('作废此单').click()
    await button('确认作废').click()
    await expect(page.locator('.dl-record')).toContainText('已作废')
    await button('按机构打包').click()
    await button('登记交付 · 2 份').click()
    await page.getByLabel('交付方式').selectOption('pickup')
    await page.getByLabel('领取人').fill('王老师')
    await button('核对交付').click()
    await button('确认交付').click()
    await expect(page.locator('.dl-record').first()).toContainText('王老师')
    await page.getByLabel('搜索交付记录').fill('001987')
    await expect(page.locator('.dl-record')).toHaveCount(1)
    const downloading = page.waitForEvent('download')
    await button('导出本批清单').click()
    const file = XLSX.read(await readFile(await (await downloading).path()), { type: 'buffer' })
    expect(file.SheetNames).toEqual(['打包进度', '交付记录', '交付明细'])
    const ledger = XLSX.utils.sheet_to_json(file.Sheets['交付记录'], { header: 1 })
    expect(ledger[1][4]).toBe('已签收')
    expect(ledger[2][7]).toBe('001987')
    expect(ledger[2][4]).toBe('已作废')
    const manifest = XLSX.utils.sheet_to_json(file.Sheets['交付明细'], { header: 1 })
    expect(manifest[1][manifest[0].indexOf('组别')]).toBe('青年组')
    expect(manifest[3][manifest[0].indexOf('组别')]).toBe('少年组')
    await page.getByLabel('证书批次').selectOption('spring')
    await expect(page.locator('.dl-empty')).toContainText('暂无交付记录')
    await button('按机构打包').click()
    await expect(page.locator('.dl-table tbody')).toContainText('同号选手')
    await expect(page.locator('.dl-table tbody')).toContainText('待打包')
    expect(errors).toEqual([])
  } finally {
    await send('/api/data/import', { data: Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])) })
  }
})
