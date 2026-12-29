import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { normalizeLibraries } from '../../src/utils/businessLibraries.js'

test('物料清单导入、选入设备、冲突重试、跨项目复用与导出回填', async ({ page, request }, info) => {
  const user = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: `Bearer ${user.access_token}` }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const original = await snapshot()
  const replace = async data => {
    const response = await request.post('/api/data/import', { headers, data: { data } })
    expect(response.status(), await response.text()).toBe(200)
  }
  await page.addInitScript(
    ({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
      window.electronAPI = {
        printPressHandoff: async payload => {
          window.sheetReview = payload
          return { state: 'imported', opened: true, name: payload.title }
        }
      }
    },
    { user, keys: STORAGE_KEYS }
  )
  const sheet = page.getByRole('region', { name: '编辑物料清单' })
  const field = name => page.getByLabel(name, { exact: true })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const upload = file => sheet.locator('input[type=file]').setInputFiles(file)
  const csv = text => upload({ name: '物料.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
  const exportTable = async (action = '导出 Excel') => {
    const [file] = await Promise.all([page.waitForEvent('download'), click(action)])
    const bytes = await readFile(await file.path())
    const book = XLSX.read(bytes, { type: 'buffer' })
    const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
      header: 1,
      defval: ''
    })
    return { bytes, rows }
  }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const knowledge = normalizeLibraries({})
  knowledge.lib_gear.push({
    id: 'spot',
    title: '聚光灯',
    fields: { model: 'LED 60W', quantity: '10', status: '可用' }
  })
  try {
    await replace({
      projects: [
        ...original.projects,
        { id: 'supply-a', name: '春季演出' },
        { id: 'supply-b', name: '秋季演出' }
      ],
      knowledge
    })
    await page.goto('/#/sheets?project=supply-a')
    await expect(field('活动项目')).toHaveValue('supply-a')
    await expect(field('从设备物料库选入')).toBeVisible()
    const basics = ['序号', '物料名称', '规格型号', '单位', '数量']
    const fullColumns = [...basics, '备注']
    await expect(sheet.getByRole('columnheader')).toHaveText([...fullColumns, '操作'])
    const template = await exportTable('下载模板')
    expect(template.rows[0]).toEqual(fullColumns.slice(1))
    await field('清单名称').fill('舞台布置')
    await csv('物料名称,型号,数量,单位,单价,金额,备注\n转接线,A,3,条,5.25,999,只给春季项目')
    await expect(field('第 1 行物料名称')).toHaveValue('转接线')
    await csv('物料名称,数量\n灯架,0')
    await expect(sheet.getByRole('alert')).toContainText('第 2 行')
    await expect(field('第 1 行数量')).toHaveValue('3')
    await field('从设备物料库选入').fill('聚光')
    await page.getByRole('option', { name: /聚光灯/ }).click()
    await expect(field('第 2 行规格型号')).toHaveValue('LED 60W')
    await expect(field('第 2 行数量')).toHaveValue('1')
    await field('第 2 行单位').fill('台')
    await field('第 2 行数量').fill('2')
    const quantities = sheet.getByRole('group', { name: '数量汇总' }).locator('strong')
    await expect(quantities).toHaveText(['3 条', '2 台'])
    await expect(sheet).not.toContainText(/单价|金额|报价|预算|¥/)
    knowledge.lib_gear[0].title = '其他用户的修改'
    await replace({ knowledge })
    await click('保存到项目')
    await expect(sheet.getByRole('alert')).toContainText('资料库已变化')
    await click('刷新资料')
    await click('保存到项目')
    await expect(sheet).toContainText('已保存到本项目')
    await click('存为常用')
    await expect(sheet).toContainText('已存为常用清单')
    const saved = (await snapshot()).knowledge
    expect(saved.lib_gear[0].title).toBe('其他用户的修改')
    expect(saved.lib_supply_lists).toHaveLength(2)
    for (const list of saved.lib_supply_lists)
      expect(list.fields.items).not.toMatch(/单价|金额|5\.25|999/)
    const shared = saved.lib_supply_lists.find(item => !item.links.length)
    expect(shared.fields.items).not.toContain('只给春季项目')
    await page.screenshot({ path: info.outputPath('supply-sheet.png'), animations: 'disabled' })
    await field('活动项目').selectOption('supply-b')
    await expect(field('第 1 行物料名称')).toHaveValue('')
    await expect(field('已有清单').locator('option')).toHaveCount(2)
    await field('已有清单').selectOption(shared.id)
    await expect(field('第 1 行备注')).toHaveValue('')
    await expect(field('第 2 行物料名称')).toHaveValue('聚光灯')
    await field('第 1 行数量').fill('5')
    await field('第 1 行备注').fill('秋季项目内部备注')
    await click('保存到项目')
    await expect(sheet).toContainText('已保存到本项目')
    const final = (await snapshot()).knowledge.lib_supply_lists
    expect(final).toHaveLength(3)
    expect(final.find(item => item.links[0]?.id === 'supply-a').fields.items).toContain(
      '只给春季项目'
    )
    expect(final.find(item => item.id === shared.id).fields.items).toBe(shared.fields.items)
    const purpose = field('输出用途')
    await expect(purpose.locator('option:checked')).toHaveText('完整物料表')
    const { bytes, rows } = await exportTable()
    expect(rows).toEqual([
      fullColumns,
      [1, '转接线', 'A', '条', 5, '秋季项目内部备注'],
      [2, '聚光灯', 'LED 60W', '台', 2, '']
    ])
    await click('交给批印坊')
    await expect(sheet).toContainText('已移交')
    const handoff = await page.evaluate(() => window.sheetReview)
    expect(handoff.kind).toBe('supplies')
    expect(handoff.columns).toEqual(rows[0])
    expect(handoff.rows).toEqual(rows.slice(1).map(row => row.map(String)))
    expect(JSON.stringify(handoff)).not.toContain('只给春季项目')
    const details = rows.slice(1).map(row => row.slice(0, 5))
    await purpose.selectOption({ label: '备货核对表' })
    const stock = await exportTable()
    expect(stock.rows).toEqual([
      [...basics, '已备数量', '待补数量', '核对人'],
      ...details.map(row => [...row, '', '', ''])
    ])
    await purpose.selectOption({ label: '领用核对表' })
    await click('交给批印坊')
    await expect(sheet).toContainText('已移交')
    const checkout = await page.evaluate(() => window.sheetReview)
    expect(checkout.columns).toEqual([...basics, '实领数量', '领用人', '归还数量', '核对人'])
    expect(checkout.rows).toEqual(details.map(row => [...row.map(String), '', '', '', '']))
    expect(JSON.stringify(checkout)).not.toContain('秋季项目内部备注')
    await purpose.selectOption({ label: '完整物料表' })
    await click('新建清单')
    await upload({
      name: '复用.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: bytes
    })
    await expect(quantities).toHaveText(['5 条', '2 台'])
    await expect(sheet.locator('tbody tr')).toHaveCount(2)
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBeTruthy()
    await field('活动项目').selectOption('supply-a')
    await click('继续编辑')
    await expect(field('活动项目')).toHaveValue('supply-b')
    await expect(field('第 1 行数量')).toHaveValue('5')
    let rights = ['view']
    await page.route('**/api/permissions/me', async route => {
      const response = await route.fetch()
      const data = await response.json()
      data.permissions.knowledge = rights
      await route.fulfill({ response, json: data })
    })
    await field('活动项目').selectOption('supply-a')
    await click('放弃修改并离开')
    await expect(sheet).toContainText('资料库只读')
    await expect(sheet.getByRole('button', { name: '保存到项目' })).toHaveCount(0)
    await field('已有清单').selectOption(shared.id)
    await expect(field('第 1 行数量')).toHaveValue('3')
    rights = []
    await field('活动项目').selectOption('')
    await expect(sheet).toContainText('当前账号可临时整理和导出')
    await expect(field('已有清单')).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: '存为常用' })).toHaveCount(0)
    await field('第 1 行物料名称').fill('临时用纸')
    await expect(sheet.getByRole('button', { name: '导出 Excel' })).toBeEnabled()
    expect((await snapshot()).knowledge.lib_supply_lists).toEqual(final)
    // A 2.30 record stays unchanged until explicitly saved. A copy keeps its source intact.
    const previous = (await snapshot()).knowledge
    const older = previous.lib_supply_lists.find(item => item.links[0]?.id === 'supply-a')
    older.fields.items = '物料名称,规格型号,单位,数量,单价（元）,备注\n灯架,A,个,3,135.79,后台'
    await replace({ knowledge: previous })
    rights = ['view', 'edit']
    await field('活动项目').selectOption('supply-a')
    await click('放弃修改并离开')
    await field('已有清单').selectOption(older.id)
    await expect(sheet).toContainText('旧版清单已按新格式打开')
    await expect(field('第 1 行数量')).toHaveValue('3')
    await expect(sheet).not.toContainText(/单价|金额|135.79/)
    await field('清单名称').fill('旧版清单副本')
    await click('另存为新清单')
    await expect(sheet).toContainText('已保存到本项目')
    await expect(sheet).not.toContainText('旧版清单已按新格式打开')
    const migrated = (await snapshot()).knowledge.lib_supply_lists
    expect(migrated.find(item => item.id === older.id).fields.items).toBe(older.fields.items)
    expect(migrated.find(item => item.title === '旧版清单副本').fields.items).toBe(
      '物料名称,规格型号,单位,数量,备注\n灯架,A,个,3,后台'
    )
    expect(errors).toEqual([])
  } finally {
    await replace({ knowledge: original.knowledge, projects: original.projects })
  }
})
