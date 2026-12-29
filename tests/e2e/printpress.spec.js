import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('批印坊只取本批的有效证书，复核变化并支持占用时单表交接', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const backup = async () => (await (await request.get('/api/data/export', { headers })).json()).data
  const saved = await backup()
  const save = async data => {
    const answer = await request.post('/api/data/import', { headers, data: { data } })
    expect(answer.status()).toBe(200)
  }
  const cert = (certNumber, playerName, workName, award) => ({
    certNumber, sessionId: 'winter', playerName, workName, award, orgName: '青禾艺术',
    groupName: '少年组', category: '钢琴', level: '八级', projectName: '冬季展演', certRound: '省级展演', instructor: '陈老师'
  })
  const sample = {
    certSettings: { sessionMeta: { winter: { name: '冬季展演 · 省赛' }, spring: { name: '春季展演' } } },
    certificates: [
      cert('0001', '周林', '晨光', '金奖'), cert('0002', '李珊', '小溪', '银奖'),
      cert('0003', '许远', '', '铜奖'), cert('0004', '高婉', '黎明', '退赛'),
      { ...cert('0001', '同号选手', '飞鸟', '金奖'), sessionId: 'spring' }
    ]
  }
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: '批印坊名单' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const prints = []
  page.on('request', r => { if (r.url().includes('/api/print/generate')) prints.push(r.url()) })
  try {
    await save(sample)
    await page.addInitScript(({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
      localStorage.setItem('workbench_nav_mode', 'common')
      window.transfers = []
      if (!sessionStorage.getItem('browserOnly')) {
        window.electronAPI = {
          printPressStatus: async () => ({ available: true }),
          printPressHistory: async () => ({ state: 'busy' }),
          printPressHandoff: async data => {
            window.transfers.push(data)
            return window.transfers.length === 1 ? { state: 'busy' }
              : { state: 'reused', name: '冬季展演', opened: true,
                  templateCheck: { state: 'matched', name: '省级模板', bound: true },
                  history: { state: 'history', total: 7, unknown: 1, recent: [],
                    counts: { fullPrints: 2, partialPrints: 1, exports: 1, trials: 2, canceled: 1, failed: 0 } } }
          }
        }
      }
    }, { user: auth, keys: STORAGE_KEYS })
    await page.goto('/#/certificates?sessionId=winter&handoff=1')
    await expect(dialog).toContainText('本次 3 份')
    await expect(dialog).toContainText('排除退赛 1 份')
    await expect(dialog).toContainText('1 份缺作品名')
    await expect(dialog).not.toContainText('同号选手')
    await expect(page).not.toHaveURL(/handoff/)
    await page.screenshot({ path: info.outputPath('handoff.png') })
    await dialog.getByLabel(/仅查看/).check()
    await expect(dialog.locator('tbody tr')).toHaveCount(1)
    await expect(dialog).toContainText('许远')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.setViewportSize({ width: 1440, height: 1000 })
    sample.certificates[0].workName = '=新作品'
    await save(sample)
    await button('交接并打开批印坊').click()
    await expect(dialog).toContainText('台账有变化')
    await expect(dialog).toContainText('=新作品')
    expect(await page.evaluate(() => window.transfers)).toEqual([])
    await button('交接并打开批印坊').click()
    await expect(dialog).toContainText('正被占用')
    const file = page.waitForEvent('download')
    await button('下载 Excel 单表').click()
    const book = XLSX.read(await readFile(await (await file).path()), { type: 'buffer' })
    expect(book.SheetNames).toEqual(['证书名单'])
    const sheet = book.Sheets['证书名单']
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' })
    expect(rows[0]).toEqual(['证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构', '艺术类别', '专业等级', '项目名称'])
    expect(rows.slice(1)).toEqual(await page.evaluate(() => window.transfers[0].rows))
    const i = rows.findIndex(row => row[0] === '0001')
    expect(i).toBeGreaterThan(0)
    expect(rows[i].slice(8)).toEqual(['钢琴', '八级', '冬季展演'])
    expect(rows[i][2]).toBe('少年组')
    expect(sheet['F' + (i + 1)]).toMatchObject({ t: 's', v: '=新作品' })
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()

    await page.locator('tr').filter({ hasText: '李珊' }).locator('.sel-col input').check()
    await page.getByPlaceholder('搜索姓名 / 机构 / 作品 / 证书号').fill('周林')
    await button('交给批印坊').click()
    await expect(dialog).toContainText('1 份在当前筛选范围外')
    await expect(dialog.locator('tbody')).toContainText('周林')
    await dialog.getByLabel('已勾选 1 份').check()
    await expect(dialog.locator('tbody')).toContainText('李珊')
    await button('交接并打开批印坊').click()
    await expect(dialog).toContainText('已复用相同名单')
    await expect(dialog).toContainText('省级模板')
    await expect(dialog).toContainText('范围可能重叠')
    await expect(dialog.getByLabel('全部可识别任务')).toContainText('整批提交2 次')
    await expect(dialog).toContainText('另有 1 条')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button('核对批印坊进度').click()
    await expect(dialog).toContainText('正被占用')
    await expect(dialog).not.toContainText('范围可能重叠')
    await page.setViewportSize({ width: 1440, height: 1000 })
    const payload = await page.evaluate(() => window.transfers[1])
    expect(payload.sessionId).toBe('winter')
    expect(payload.rows.map(row => row[0])).toEqual(['0002'])
    await button('关闭批印坊名单').click()
    await page.evaluate(() => sessionStorage.setItem('browserOnly', '1'))
    for (let i = 5; i <= 11; i++) sample.certificates.push(cert(String(i).padStart(4, '0'), '测试' + i, '春雨', '银奖'))
    await save(sample)
    await page.reload()
    await expect(button('交给批印坊')).toBeVisible()
    await expect(button('批量打印')).toHaveCount(0)
    const exportMenu = page.locator('summary').filter({ hasText: '导出台账' })
    await expect(exportMenu).toHaveAttribute('aria-disabled', 'false')
    await exportMenu.click()
    await page.getByRole('button', { name: /批印坊名单/ }).click()
    await expect(button('下载 Excel 单表')).toBeEnabled()
    await expect(button('交接并打开批印坊')).toHaveCount(0)
    await expect(dialog.locator('tbody tr')).toHaveCount(8)
    await dialog.getByRole('button', { name: '下一页' }).click()
    await expect(dialog.locator('tbody tr')).toHaveCount(2)
    await dialog.getByLabel(/仅查看/).check()
    await expect(dialog.locator('tbody tr')).toHaveCount(1)
    await expect(dialog).toContainText('本次 10 份')
    expect(prints).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await save(Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])))
  }
})
