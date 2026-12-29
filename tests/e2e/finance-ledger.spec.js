import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('流水筛选保留、近期摘要复用、连续记账和按筛选导出', async ({ page, request }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const original = (await (await request.get('/api/data/export', { headers })).json()).data
  const reset = async data => {
    const result = await request.post('/api/data/import', { headers, data: { data } })
    expect(result.status(), await result.text()).toBe(200)
  }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
  }, { user: auth, keys: STORAGE_KEYS })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const button = name => page.getByRole('button', { name, exact: true })
  const combo = name => page.getByRole('combobox', { name, exact: true })
  const choose = async (name, value) => {
    await combo(name).click()
    await page.getByRole('option', { name: value, exact: true }).click()
  }
  const category = page.getByLabel('类别', { exact: true })
  const project = { id: 'ledger-summer', name: '夏日艺术节' }
  const other = { id: 'ledger-other', name: '其他项目' }
  const org = { id: 'ledger-org', name: '演示舞台工作室' }
  const ledgerUrl = /#\/finance\?project=ledger-summer$/
  const list = page.locator('.finance-item')
  const metric = name => page.locator('.finance-stats .desk-metric').filter({ hasText: name }).locator('.stat-value')
  try {
    await reset({
      projects: [...original.projects, project, other],
      organizations: [...original.organizations, org],
      costCatalog: { items: [
        { id: 'ledger-light', kind: '费用', name: '灯光设备', alias: '灯控', category: '设备费', title: '演出灯具租用', unit: 300 }
      ] },
      finances: [
        { id: 'ticket', type: 'income', projectId: project.id, category: '联票', title: '预售', amount: 500, date: '2025-02-01' },
        { id: 'private', type: '支出', projectId: other.id, category: '场地搭建', title: '其他项目费用', amount: 200, date: '2025-02-02' },
        { id: 'settled', type: '支出', projectId: project.id, category: '交通费', title: '往返车费', amount: 10, date: '2025-02-03',
          costDetail: { kind: '报销', status: '已付款', person: '模拟报销人', receipt: '私人凭证', unit: 10, qty: 1, times: 1, extra: 0 } }
      ]
    })
    await page.goto('/#/finance?project=' + project.id)
    await expect(combo('筛选项目')).toContainText(project.name)
    await expect(list).toHaveCount(2)
    await expect(metric('收支结余')).toContainText('490.00')
    await choose('筛选类型', '支出')
    await button('添加记录').click()
    await expect(combo('所属项目')).toContainText(project.name)
    await expect(combo('类型')).toContainText('支出')
    await expect(page.locator('.recent button')).toHaveCount(0)
    await choose('所属机构', org.name)
    const title = page.getByLabel('摘要', { exact: true })
    const options = page.getByRole('listbox', { name: '匹配建议' }).getByRole('option')
    await category.fill('灯控')
    await options.filter({ hasText: '设备费' }).click()
    await expect(category).toHaveValue('设备费')
    await expect(title).toHaveValue('演出灯具租用')
    await expect(page.getByLabel('金额', { exact: true })).toHaveValue('')
    await category.clear()
    await title.fill('灯具')
    await title.press('ArrowDown')
    await title.press('Enter')
    await expect(title).toHaveValue('演出灯具租用')
    await expect(category).toHaveValue('设备费')
    await expect(page.getByLabel('金额', { exact: true })).toHaveValue('')
    await category.fill('舞台,装置')
    await page.getByLabel('金额', { exact: true }).fill('120.35')
    await page.getByLabel('日期', { exact: true }).fill('2025-02-04')
    await page.getByPlaceholder('请输入摘要').fill('装置租用')
    await page.getByPlaceholder('请输入备注').fill('临时,租用\n二号台')
    await button('保存记录').click()
    await expect(page).toHaveURL(ledgerUrl)
    await expect(combo('筛选类型')).toContainText('支出')
    await expect(list).toHaveCount(2)
    await expect(metric('收支结余')).toContainText('130.35')
    await list.filter({ hasText: '装置租用' }).getByRole('button', { name: '编辑' }).click()
    await expect(category).toHaveValue('舞台,装置')
    await category.fill('舞装')
    await expect(options.filter({ hasText: '舞台,装置' })).toHaveCount(1)
    await options.filter({ hasText: '舞台,装置' }).click()
    await expect(category).toHaveValue('舞台,装置')
    await category.fill('灯控')
    await options.filter({ hasText: '设备费' }).click()
    await expect(title).toHaveValue('装置租用')
    await expect(page.getByLabel('金额', { exact: true })).toHaveValue('120.35')
    await title.fill('往返')
    await options.filter({ hasText: '往返车费' }).click()
    await expect(category).toHaveValue('设备费')
    await expect(page.getByLabel('金额', { exact: true })).toHaveValue('120.35')
    await button('取消').click()
    await expect(page).toHaveURL(ledgerUrl)
    await expect(list).toHaveCount(2)
    await expect(page.locator('.chart-tab.active')).toHaveText('支出')
    await page.screenshot({ path: info.outputPath('ledger.png'), fullPage: true })
    await choose('筛选分类', '舞台,装置')
    await expect(list).toHaveCount(1)
    await expect(metric('总支出')).toContainText('120.35')
    await expect(metric('总收入')).toContainText('0.00')
    const pending = page.waitForEvent('download')
    await button('导出报表').click()
    const download = await pending
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
    const file = XLSX.read(await readFile(await download.path()), { type: 'buffer' })
    const rows = XLSX.utils.sheet_to_json(file.Sheets['收支流水'], { header: 1 })
    expect(rows).toHaveLength(2)
    expect(rows[1]).toEqual(['2025-02-04', '支出', '舞台,装置', 120.35, '装置租用', org.name, project.name, '临时,租用\n二号台'])
    await choose('筛选年份', '2025')
    await choose('筛选月份', '2月')
    const search = page.getByLabel('搜索摘要、备注或分类')
    await search.fill('装置')
    await button('添加记录').click()
    await expect(category).toHaveValue('舞台,装置')
    await expect(combo('所属项目')).toContainText(project.name)
    const recent = button('装置租用 · ' + org.name)
    await expect(recent).toBeVisible()
    await choose('所属项目', other.name)
    await expect(recent).toHaveCount(0)
    await choose('所属项目', project.name)
    const amount = page.getByLabel('金额', { exact: true })
    await amount.fill('0.1')
    await recent.click()
    await expect(amount).toHaveValue('0.1')
    await expect(combo('所属机构')).toContainText(org.name)
    await expect(page.getByPlaceholder('请输入备注')).toHaveValue('')
    await expect(page.getByLabel('摘要', { exact: true })).toHaveValue('装置租用')
    await page.getByLabel('日期', { exact: true }).fill('2025-02-05')
    await button('保存并继续').click()
    await expect(amount).toHaveValue('')
    await expect(amount).toBeFocused()
    await expect(category).toHaveValue('舞台,装置')
    await expect(combo('所属机构')).toContainText(org.name)
    await expect(page.getByLabel('摘要', { exact: true })).toHaveValue('')
    await expect(page.getByLabel('日期', { exact: true })).toHaveValue('2025-02-05')
    await amount.fill('3.25')
    await button('保存记录').click()
    await expect(page).toHaveURL(ledgerUrl)
    await expect(search).toHaveValue('装置')
    await expect(combo('筛选分类')).toContainText('舞台,装置')
    await expect(combo('筛选年份')).toContainText('2025')
    await expect(combo('筛选月份')).toContainText('2月')
    await expect(list).toHaveCount(3)
    await expect(metric('总支出')).toContainText('123.70')
    await expect(list.locator('.finance-title').filter({ hasText: /^舞台,装置$/ })).toHaveCount(1)
    await button('添加记录').click()
    await expect(combo('所属项目')).toContainText(project.name)
    await page.goBack()
    await expect(search).toHaveValue('装置')
    await expect(list).toHaveCount(3)
    await button('重置').click()
    await expect(list).toHaveCount(6)
    await choose('筛选项目', other.name)
    await expect(page).toHaveURL(/#\/finance\?project=ledger-other$/)
    await expect(list).toHaveCount(1)
    await expect(list).toContainText('其他项目费用')
    await page.goto('/#/finance?project=ledger-missing')
    await expect(page.getByRole('alert').filter({ hasText: '该项目已不可用' })).toBeVisible()
    await expect(list).toHaveCount(0)
    await expect(button('导出报表')).toBeDisabled()
    expect(errors).toEqual([])
  } finally {
    await reset({ projects: original.projects, organizations: original.organizations, finances: original.finances,
      costCatalog: original.costCatalog || { items: [] } })
  }
})
