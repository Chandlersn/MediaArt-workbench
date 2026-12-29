import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function setup(page, request) {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const original = await snapshot()
  const reset = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
  await page.addInitScript(
    ({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
    },
    { user: auth, keys: STORAGE_KEYS }
  )
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const input = (name, value) => page.getByLabel(name, { exact: true }).last().fill(value)
  const dialog = page.getByRole('dialog')
  const save = async name => {
    await click(name)
    await expect(dialog).toHaveCount(0)
  }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  return { snapshot, original, reset, button, click, input, dialog, save, errors }
}

test('在领取人框粘贴 200 个姓名，统一单价跨页生效且只保存一次', async ({ page, request }) => {
  const { snapshot, original, reset, click, input, dialog, save, errors } = await setup(
    page,
    request
  )
  try {
    await reset({ projects: [...original.projects, { id: 'run', name: '汇演' }], finances: [] })
    await page.goto('/#/finance/costs?project=run')
    await click('＋ 工资')
    await dialog.getByLabel('领取人').evaluate(el => {
      const clipboardData = new DataTransfer()
      clipboardData.setData(
        'text/plain',
        Array.from({ length: 200 }, (_, i) => '测试人员' + (i + 1)).join('\n')
      )
      el.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
      )
    })
    await click('加入草稿（200 项）')
    await expect(dialog.locator('.line')).toHaveCount(8)
    await input('统一单价（元）', '150')
    await expect(dialog.locator('.sum')).toContainText('200 项 · ¥30,000.00')
    await dialog.getByRole('button', { name: '下一页' }).click()
    await dialog.getByLabel('单价（元）', { exact: true }).first().fill('200')
    await expect(dialog.locator('.sum')).toContainText('¥30,050.00')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await dialog.locator('#cost-entry').evaluate(el => el.scrollWidth <= el.clientWidth + 1)
    ).toBeTruthy()
    await save('保存待核对')
    const { finances } = await snapshot()
    expect(finances).toHaveLength(200)
    expect(finances.find(f => f.costDetail.person === '测试人员9').amount).toBe(200)
    expect(finances.filter(f => f.amount === 150 && f.costDetail.status === '待核对')).toHaveLength(
      199
    )
    expect(errors).toEqual([])
  } finally {
    await reset({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog
    })
  }
})

test('按项目数据算费用、继承报销人与阶段、只填一次工资单价', async ({ page, request }, info) => {
  const { snapshot, original, reset, click, input, dialog, save, errors } = await setup(
    page,
    request
  )
  const projectId = 'smart'
  const startDate = '2026-10-30'
  const listed = Array.from({ length: 5 }, (_, i) => ({
    projectId,
    id: 'smart-' + i,
    name: '演示选手' + i,
    stage: i < 3 ? '演出' : '复赛'
  }))
  const paste = async (text, n) => {
    await dialog.getByText('从表格粘贴', { exact: true }).click()
    await input('粘贴明细', text)
    await click('加入草稿（' + n + ' 项）')
  }
  try {
    await reset({
      projects: [
        {
          id: projectId,
          name: '音乐展演',
          startDate,
          endDate: '2026-11-01',
          stageNames: ['复赛', '演出']
        },
        { id: 'next', name: '另一场', startDate, endDate: startDate, stageNames: ['演出'] }
      ],
      players: [...listed, { id: 'next1', name: '示例', projectId: 'next', stage: '演出' }],
      finances: [],
      eventRuns: [],
      eventEntries: [],
      deliveries: [],
      certificates: []
    })
    await page.goto('/#/finance/costs?project=smart')
    await click('＋ 测算')
    await input('费用分类', '餐饮费')
    await input('单价（元）', '15.5')
    await click('报名人数 5')
    await click('项目周期 3 天')
    await expect(dialog.locator('.sum')).toContainText('¥232.50')
    await input('赛事阶段（选填）', '演出')
    await expect(dialog.locator('.sum')).toContainText('¥139.50')
    await page.screenshot({ path: info.outputPath('autofill.png') })
    await save('保存测算')
    const plan = (await snapshot()).finances[0]
    expect(plan).toMatchObject({
      title: '餐饮费',
      amount: 139.5,
      costDetail: {
        qty: 3,
        qtyBasis: '报名人数',
        times: 3,
        timesBasis: '项目周期',
        stage: '演出'
      }
    })
    expect(plan.costDetail).not.toHaveProperty('fromFilter')
    await click('＋ 测算')
    await dialog.getByLabel('关联项目').selectOption('next')
    await dialog.getByLabel('复用项目测算').selectOption(projectId)
    await click('带入测算')
    await expect(dialog.locator('.sum')).toContainText('¥15.50')
    await input('人数 / 数量', '2')
    await save('保存测算')
    const other = (await snapshot()).finances.find(row => row.projectId === 'next')
    expect(other.amount).toBe(31)
    expect(other.costDetail).not.toHaveProperty('qtyBasis')
    await page.getByLabel('核算项目').selectOption(projectId)
    await click('转报销')
    await input('报销人', '示例甲')
    await input('实报金额', '100')
    await click('＋ 继续添加')
    await expect(dialog.getByLabel('实报金额').last()).toHaveValue('39.5')
    await save('保存待核对')
    await page.getByText(/按人结算 ·/).click()
    await click('选中 音乐展演 示例甲 报销 待核对 ¥139.50')
    await expect(page.locator('.batch')).toContainText('2 项 · ¥139.50')
    await click('＋ 报销')
    await expect(dialog.getByLabel('报销人')).toHaveValue('示例甲')
    await dialog.getByLabel('关联项目').selectOption('next')
    await expect(dialog.getByLabel('报销人')).toHaveValue('')
    await click('取消')
    await click('放弃编辑')
    await click('清除筛选')
    await click('＋ 工资')
    await paste(
      '姓名\t天数\t单价\t阶段\n演示甲\t0.5\t\t复赛\n演示乙\t1\t\t演出\n演示丙\t1\t80\t',
      3
    )
    await input('赛事阶段（选填）', '补录')
    await input('统一单价（元）', '150')
    await expect(dialog.locator('.sum')).toContainText('¥305.00')
    await page.screenshot({ path: info.outputPath('wages.png') })
    await save('保存待核对')
    const wages = (await snapshot()).finances.filter(r => r.costDetail?.kind === '工资')
    expect(
      Object.fromEntries(wages.map(w => [w.costDetail.person, [w.costDetail.stage, w.amount]]))
    ).toEqual({ 演示甲: ['复赛', 75], 演示乙: ['演出', 150], 演示丙: ['补录', 80] })
    await click('＋ 工资')
    await paste('演示甲\n演示乙', 2)
    await click('沿用本项目单价（2 人）')
    await expect(dialog.locator('.sum')).toContainText('¥300.00')
    await input('领取人', '临时替换')
    await expect(dialog.locator('.sum')).toContainText('1 项待填金额')
    await input('领取人', '演示乙')
    await click('沿用本项目单价（1 人）')
    await save('保存待核对')
    await click('＋ 工资')
    await input('费用分类', '主持费')
    await input('单价（元）', '320')
    await paste('主持甲\n主持乙', 2)
    await expect(dialog.locator('.sum')).toContainText('2 项 · ¥640.00')
    await dialog.getByText('批量修改', { exact: true }).click()
    await dialog.getByLabel('批量填写字段').selectOption('unit')
    await expect(dialog.getByText('只填空白')).toHaveCount(0)
    await save('保存待核对')
    const hosts = (await snapshot()).finances.filter(r => r.category === '主持费')
    expect(hosts.map(r => r.amount)).toEqual([320, 320])
    await click('更多筛选')
    await page.getByLabel('全部人员').selectOption('示例甲')
    await click('＋ 报销')
    await expect(dialog.getByLabel('报销人')).toHaveValue('示例甲')
    await input('报销人', '示例乙')
    await paste('事项\t金额\n餐饮费\t10\n临时配送\t5', 2)
    await expect(dialog.locator('.sum')).toContainText('2 项 · ¥15.00')
    await save('保存待核对')
    const claims = (await snapshot()).finances.filter(r => r.costDetail?.person === '示例乙')
    expect(claims.map(c => c.category).sort()).toEqual(['其他', '餐饮费'])
    expect(errors).toEqual([])
  } finally {
    await reset(original)
  }
})

test('项目测算转报销，工资批量结算，撤销付款后核对流水和导出', async ({ page, request }, info) => {
  const { snapshot, original, reset, button, click, input, dialog, save, errors } = await setup(
    page,
    request
  )
  try {
    await reset({
      projects: [
        ...original.projects,
        { id: 'costs', name: '城市艺术季', budget: 1500, stageNames: ['联合展演'] }
      ],
      finances: [
        {
          id: 'direct',
          type: '支出',
          title: '场地',
          category: '场地费',
          amount: 500,
          projectId: 'costs',
          date: '2026-01-01'
        }
      ]
    })
    await page.goto('/#/reports?project=costs&sheet=finance')
    await page.getByRole('link', { name: /成本与结算/ }).click()
    await expect(page.getByLabel('核算项目')).toHaveValue('costs')
    await click('＋ 测算')
    await input('赛事阶段（选填）', '联合展演')
    await input('费用分类', '交通费')
    await input('费用摘要', '往返车费')
    await input('人数 / 数量', '2')
    await input('天 / 晚 / 次', '2')
    await input('单价（元）', '80')
    await save('保存测算')
    await click('转报销')
    await input('报销人', '林老师')
    await input('实报金额', '310.20')
    await input('凭证编号 / 存放位置', 'A-032')
    await save('保存待核对')
    await page.reload()
    await expect(page.getByText('已转单', { exact: true })).toBeVisible()
    await expect(button('转报销')).toHaveCount(0)
    await click('＋ 工资')
    await input('领取人', '演示甲')
    await input('单价（元）', '300')
    await input('加班费总额', '10.80')
    await click('＋ 继续添加')
    await input('领取人', '演示乙')
    await input('单价（元）', '400')
    await save('保存待核对')
    await expect(page.getByText(/超出.*21.00/)).toBeVisible()
    const checkAll = async () => {
      const boxes = page
        .locator('tbody tr')
        .filter({ hasText: /待核对|待付款/ })
        .locator('input[type=checkbox]')
      await expect(boxes).toHaveCount(3)
      for (const box of await boxes.all()) await box.check()
    }
    await checkAll()
    await click('批量核对')
    await save('核对无误')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await expect(button('登记付款')).toHaveCount(3)
    await page.locator('details summary').first().click()
    await page.screenshot({ path: info.outputPath('costs.png'), fullPage: true })
    await checkAll()
    await page.locator('.batch').getByText('登记付款').click()
    await save('确认已付款')
    await expect(button('撤销登记')).toHaveCount(3)
    const downloaded = page.waitForEvent('download')
    await click('导出核算表')
    expect((await downloaded).suggestedFilename()).toMatch(/\.xlsx$/)
    await page.getByRole('link', { name: '收支流水' }).click()
    await expect(page.locator('.finance-item')).toHaveCount(4)
    await click('报销 · 查看结算')
    await click('撤销登记')
    await save('撤销付款登记')
    await expect(button('登记付款')).toBeVisible()
    const data = await snapshot()
    expect(data.finances.filter(r => r.type === '支出')).toHaveLength(3)
    expect(data.finances.find(r => r.costDetail?.kind === '报销').costDetail.stage).toBe('联合展演')
    await click('清除筛选')
    await click('＋ 工资')
    await page.getByText('从表格粘贴', { exact: true }).click()
    await input(
      '粘贴明细',
      '姓名\t天数\t单价\t加班费\n示例小青\t0.5\t120.01\t12\n示例小白\t2\t100\t0\n示例小白\t2\t100\t0\n合计\t\t272.01'
    )
    await expect(button('保存待核对')).toBeDisabled()
    await expect(button('加入草稿（2 项）')).toBeVisible()
    await page.screenshot({ path: info.outputPath('paste.png') })
    await click('加入草稿（2 项）')
    await expect(dialog.locator('.line')).toHaveCount(2)
    await page.keyboard.press('Escape')
    await click('继续填写')
    await save('保存待核对')
    await expect(page.locator('td.num').getByText('¥72.01')).toHaveCount(1)
    await click('＋ 报销')
    await input('费用分类', '器材租赁')
    await input('报销人', '示例小青')
    await input('费用摘要', '展演器材')
    await input('实报金额', '100')
    await click('拆分')
    await input('拆分份数', '3')
    await click('等额拆分')
    await expect(dialog.locator('.line')).toHaveCount(3)
    await input('费用分类', '器材配送')
    await save('保存待核对')
    await page.getByLabel('查找结算明细').fill('展演器材')
    await click('全选筛选结果')
    await expect(page.locator('.batch')).toContainText('3 项 · ¥100.00')
    const take = page.waitForEvent('download')
    await click('导出所选明细')
    const file = XLSX.read(await readFile(await (await take).path()), { type: 'buffer' })
    expect(file.SheetNames).toEqual(['报销明细', '按人结算'])
    const claims = XLSX.utils.sheet_to_json(file.Sheets['报销明细'])
    expect(claims.map(r => r['金额']).sort()).toEqual([33.33, 33.33, 33.34])
    await click('取消选择')
    await click('清除筛选')
    await click('追加报销')
    await expect(page.getByLabel('实报金额')).toHaveValue('9.8')
    await input('报销人', '示例小白')
    await save('保存待核对')
    const parts = (await snapshot()).finances.filter(r => r.costDetail?.planId)
    expect(parts.map(r => r.costDetail.part).sort()).toEqual([1, 2])
    await page.getByRole('button', { name: /待核对 \d/ }).click()
    await click('更多筛选')
    await page.getByLabel('全部人员').selectOption('示例小青')
    await expect(page.locator('.queue-info')).toContainText('4 项')
    await click('全选筛选结果')
    await expect(page.locator('.batch')).toContainText('4 项 · ¥172.01')
    await page.screenshot({ path: info.outputPath('queue.png'), fullPage: true })
    await click('取消选择')
    await page.getByRole('link', { name: '收支流水' }).click()
    await expect(page).toHaveURL(/#\/finance\?project=costs$/)
    await page.getByRole('link', { name: '＋ 测算' }).click()
    await expect(dialog.getByLabel('关联项目')).toHaveValue('costs')
    await page.getByText('从表格粘贴', { exact: true }).click()
    await input(
      '粘贴明细',
      '费用分类\t费用摘要\t单价\n' +
        Array.from({ length: 9 }, (_, i) => '物料\t物料' + i + '\t15').join('\n')
    )
    await click('加入草稿（9 项）')
    await expect(dialog.locator('.line')).toHaveCount(8)
    await dialog.getByRole('button', { name: '下一页' }).click()
    await expect(dialog.locator('.line')).toHaveCount(1)
    await save('保存测算')
    await page.getByRole('button', { name: /未转测算 \d/ }).click()
    await click('全选筛选结果')
    await click('批量转报销')
    await input('统一报销人', '演示丙')
    await save('保存待核对')
    const newClaims = (await snapshot()).finances.filter(r => r.costDetail?.person === '演示丙')
    expect(new Set(newClaims.map(r => r.costDetail.planId)).size).toBe(9)
    await click('清除筛选')
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
    ).toBeTruthy()
    expect(errors).toEqual([])
  } finally {
    await reset({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog
    })
  }
})

test('改选费用同步参考单价，保留手填单价，停用费用需手动勾选才加入组合', async ({
  page,
  request
}) => {
  const { snapshot, original, reset, button, click, input, dialog, errors } = await setup(
    page,
    request
  )
  const option = name =>
    page.getByRole('listbox', { name: '匹配建议' }).getByRole('option', { name })
  const meal = { id: 'meal', kind: '费用', name: '工作餐', category: '餐饮费', unit: 35 }
  const kit = {
    id: 'old-menu',
    kind: '组合',
    target: '测算',
    name: '往届餐饮',
    lines: [{ title: '茶歇', category: '餐饮费', qty: 20, times: 1, unit: 10 }]
  }
  try {
    await reset({
      projects: [...original.projects, { id: 'fees', name: '费用核对' }],
      finances: [],
      costCatalog: {
        items: [
          meal,
          { ...meal, id: 'water', name: '饮用水', unit: 2 },
          { ...meal, id: 'snack', name: '茶歇', unit: 10, archived: true },
          kit
        ]
      }
    })
    await page.goto('/#/finance/costs?project=fees')
    await click('＋ 测算')
    await input('人数 / 数量', '20')
    await input('费用分类', '工作餐')
    await option(/工作餐/).click()
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('35')
    await input('费用摘要', '饮用水')
    await option(/饮用水/).click()
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('2')
    await expect(dialog).toContainText('1 项 · ¥40.00')
    await click('快速录入')
    await dialog.getByLabel('第 1 行单价').fill('3')
    await dialog.getByLabel('第 1 行费用分类').fill('工作餐')
    await option(/工作餐/).click()
    await expect(dialog.getByLabel('第 1 行费用摘要')).toHaveValue('工作餐')
    await expect(dialog.getByLabel('第 1 行单价')).toHaveValue('3')
    await dialog.getByText('常用组合', { exact: true }).click()
    await dialog.getByLabel('选择常用组合').selectOption(kit.id)
    await expect(dialog).toContainText('费用已停用')
    const useRow = dialog.getByLabel('使用组合第 1 行')
    await expect(useRow).not.toBeChecked()
    await expect(button('加入草稿（0 条）')).toBeDisabled()
    await useRow.check()
    await expect(button('加入草稿（1 条）')).toBeEnabled()
    expect((await snapshot()).finances).toHaveLength(0)
    expect(errors).toEqual([])
  } finally {
    await reset({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog || { items: [] }
    })
  }
})

test('人才与费用库跨项目复用、同名分开结算及停用保留历史', async ({ page, request }, info) => {
  const { snapshot, original, reset, button, click, input, dialog, save, errors } = await setup(
    page,
    request
  )
  const options = page.getByRole('listbox', { name: '匹配建议' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const option = text => options.getByRole('option').filter({ hasText: text })
  const form = dialog.locator('#library-edit')
  const addEntry = async (kind, values) => {
    await click('＋ 新增' + kind)
    for (const [name, value] of Object.entries(values)) await input(name, value)
    await click('保存资料')
    await expect(button('保存资料')).toBeDisabled()
    await expect(form.getByText('新增' + kind, { exact: true })).toHaveCount(0)
  }
  try {
    await reset({
      projects: [
        ...original.projects,
        { id: 'libA', name: '青少年展演' },
        { id: 'libB', name: '交流赛' }
      ],
      finances: [],
      costCatalog: { items: [] }
    })
    await page.goto('/#/finance/costs?project=libA')
    await click('＋ 工资')
    await input('领取人', '周小青')
    await input('费用摘要', '摄影')
    await input('单价（元）', '360')
    await input('加班费总额', '20')
    await save('保存待核对')
    const learned = (await snapshot()).costCatalog.items.find(i => i.name === '周小青')
    expect(learned).toMatchObject({ kind: '人才', unit: 360, title: '摄影', learned: true })
    await page.reload()
    await page.getByLabel('核算项目').selectOption('libB')
    await click('＋ 工资')
    await input('领取人', '周青')
    await expect(option('摄影')).toHaveCount(1)
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(dialog.getByLabel('领取人')).toHaveValue('周小青')
    await expect(dialog.getByLabel('费用摘要')).toHaveValue('摄影')
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('360')
    await expect(dialog.getByLabel('加班费总额')).toHaveValue('0')
    await input('领取人', '新姓名')
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('')
    await page.keyboard.press('Escape')
    await click('放弃编辑')
    await click('人才与费用库')
    await addEntry('人才', {
      姓名: '林悦',
      识别标签: 'A组',
      岗位: '主持人',
      费用分类: '主持费',
      '参考单价（元）': '500'
    })
    await addEntry('人才', {
      姓名: '林悦',
      识别标签: 'B组',
      岗位: '舞台执行',
      费用分类: '执行费',
      '参考单价（元）': '260'
    })
    await page.screenshot({ path: info.outputPath('library.png') })
    await click('费用')
    await addEntry('费用', {
      费用名称: '灯光设备',
      识别标签: '光控',
      费用摘要: '灯具租用',
      费用分类: '设备费',
      '参考单价（元）': '800',
      常用商户: '演示灯具行'
    })
    await click('完成')
    await click('＋ 工资')
    await input('领取人', '林')
    await expect(options.getByRole('option')).toHaveCount(2)
    await expect
      .poll(async () => {
        const field = await dialog.getByLabel('领取人').boundingBox()
        const list = await options.boundingBox()
        return !!(list && field && list.y >= field.y + field.height)
      })
      .toBeTruthy()
    await page.screenshot({ path: info.outputPath('lookup.png'), animations: 'disabled' })
    await option('A组').click()
    await expect(dialog.getByLabel('费用分类')).toHaveValue('主持费')
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('500')
    await click('＋ 继续添加')
    await input('领取人', '舞执')
    await expect(option('B组')).toHaveCount(1)
    await option('B组').click()
    await expect(dialog.getByLabel('费用分类', { exact: true }).last()).toHaveValue('执行费')
    await expect(dialog.locator('.sum')).toContainText('¥760.00')
    await save('保存待核对')
    const rows = (await snapshot()).finances.filter(r => r.projectId === 'libB')
    expect(new Set(rows.map(r => r.costDetail.personId)).size).toBe(2)
    expect(rows.map(r => r.costDetail.personLabel).sort()).toEqual(['A组', 'B组'])
    for (const row of rows) expect(row.costDetail).not.toHaveProperty('supplied')
    await page.getByText(/按人结算 ·/).click()
    await click('选中 交流赛 林悦 · A组 工资 待核对 ¥500.00')
    await expect(page.locator('.batch')).toContainText('1 项 · ¥500.00')
    const download = page.waitForEvent('download')
    await click('导出所选明细')
    const workbook = XLSX.read(await readFile(await (await download).path()), { type: 'buffer' })
    const details = XLSX.utils.sheet_to_json(workbook.Sheets['工资明细'])
    expect(details).toHaveLength(1)
    expect(details[0]['人员识别标签']).toBe('A组')
    await click('清除筛选')
    await click('＋ 测算')
    await input('费用分类', '光控')
    await option('灯光设备').click()
    await expect(dialog.getByLabel('费用摘要')).toHaveValue('灯具租用')
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('800')
    await save('保存测算')
    await click('＋ 报销')
    await input('报销人', '林悦')
    await option('B组').click()
    await input('费用摘要', '光控')
    await option('光控').click()
    await expect(dialog.getByLabel('费用分类')).toHaveValue('设备费')
    await expect(dialog.getByLabel('商户 / 平台')).toHaveValue('演示灯具行')
    await expect(dialog.getByLabel('实报金额')).toHaveValue('')
    await input('实报金额', '700')
    await save('保存待核对')
    await click('人才与费用库')
    await dialog.locator('.entry').filter({ hasText: 'A组' }).click()
    await click('停用')
    await expect(button('恢复')).toBeVisible()
    await click('完成')
    await page.reload()
    await click('＋ 工资')
    await input('领取人', '林')
    await expect(option('A组')).toHaveCount(0)
    await expect(option('B组')).toHaveCount(1)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(1)
    await expect(options).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await input('领取人', 'B组')
    await expect(option('B组')).toHaveCount(1)
    const bounds = await options.boundingBox()
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
    await option('B组').click()
    await expect(dialog.getByLabel('单价（元）')).toHaveValue('260')
    expect(
      (await snapshot()).finances.some(r => r.costDetail?.personLabel === 'A组' && r.amount === 500)
    ).toBeTruthy()
    expect(errors).toEqual([])
  } finally {
    await reset({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog || { items: [] }
    })
  }
})

test('多岗报价、快速录入、恢复和跨项目团队按同一口径计费', async ({ page, request }, info) => {
  const { snapshot, original, reset, button, click, input, dialog, save, errors } = await setup(
    page,
    request
  )
  const sheet = name => dialog.getByLabel(name, { exact: true })
  const candidates = page.getByRole('listbox', { name: '匹配建议' }).getByRole('option')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  try {
    await reset({
      projects: [
        ...original.projects,
        { id: 'crewA', name: '市艺术展演', startDate: '2026-11-11', endDate: '2026-11-12' },
        { id: 'crewB', name: '迎新晚会', startDate: '2026-12-03', endDate: '2026-12-05' }
      ],
      finances: [],
      costCatalog: { items: [] }
    })
    await page.goto('/#/finance/costs?project=crewA')
    await click('人才与费用库')
    await click('＋ 新增人才')
    await input('姓名', '许清禾')
    await input('岗位', '摄影')
    await input('费用分类', '影像制作')
    await input('参考单价（元）', '800')
    await click('＋ 添加岗位')
    await input('岗位 2', '短片剪辑')
    await input('单价 2（元）', '160')
    await sheet('计费单位 2').selectOption('条')
    await page.screenshot({ path: info.outputPath('roles.png') })
    await click('保存资料')
    await expect(button('保存资料')).toBeDisabled()
    await click('完成')
    await click('＋ 工资')
    await click('快速录入')
    await input('第 1 行领取人', '剪辑')
    await candidates.filter({ hasText: '短片剪辑' }).click()
    await expect(sheet('第 1 行领取人')).toHaveValue('许清禾')
    await expect(sheet('第 1 行单价')).toHaveValue('160')
    await expect(sheet('第 1 行计费单位')).toHaveValue('条')
    await sheet('第 1 行领取人').press('Enter')
    await expect(sheet('第 1 行岗位 / 摘要')).toBeFocused()
    await input('第 1 行次数', '4')
    await click('＋ 继续添加')
    await input('第 2 行领取人', '许清禾')
    await expect(candidates).toHaveCount(2)
    await candidates.filter({ hasText: '摄影' }).click()
    await expect(sheet('第 2 行单价')).toHaveValue('800')
    await sheet('第 2 行单价').press('Control+d')
    await expect(dialog.getByRole('alert')).toContainText('计费单位不同')
    await expect(sheet('第 2 行单价')).toHaveValue('800')
    await click('第 2 行详情')
    await dialog.getByText('项目周期 2 天', { exact: true }).click()
    await click('快速录入')
    await expect(dialog.locator('.sum')).toContainText('¥2,240.00')
    await click('复制第 2 行')
    await expect(dialog.locator('.sum')).toContainText('¥3,840.00')
    await click('撤销')
    await expect(sheet('第 3 行单价')).toHaveCount(0)
    await click('重做')
    await input('第 3 行单价', '300')
    await sheet('第 3 行单价').press('Control+d')
    await expect(sheet('第 3 行单价')).toHaveValue('800')
    await sheet('第 3 行单价').press('Control+z')
    await expect(sheet('第 3 行单价')).toHaveValue('300')
    const source = sheet('第 2 行单价')
    await source.hover()
    await source.locator('..').locator('.handle').dragTo(sheet('第 3 行单价'))
    await expect(sheet('第 3 行单价')).toHaveValue('800')
    await click('移除第 3 行')
    await page.reload()
    await expect(page.getByLabel('核算项目')).toHaveValue('crewA')
    await page.getByLabel('核算项目').selectOption('crewB')
    await click('＋ 工资')
    await expect(button('恢复草稿')).toHaveCount(0)
    await click('取消')
    await page.getByLabel('核算项目').selectOption('crewA')
    await click('＋ 工资')
    await click('恢复草稿')
    await click('快速录入')
    await expect(dialog.locator('.sum')).toContainText('2 项 · ¥2,240.00')
    await page.screenshot({ path: info.outputPath('quick-sheet.png') })
    expect(
      await dialog
        .locator('.sheet td input')
        .evaluateAll(items => items.every(el => el.offsetWidth <= el.closest('td').clientWidth + 1))
    ).toBe(true)
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await dialog.locator('#cost-entry').evaluate(el => el.scrollWidth <= el.clientWidth + 1)
    ).toBeTruthy()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await dialog.getByText('常用组合', { exact: true }).click()
    await input('组合名称', '影像制作组')
    await click('保存组合')
    await expect(dialog.getByRole('status')).toContainText('已保存')
    const data = await snapshot()
    const kit = data.costCatalog.items.find(item => item.kind === '组合')
    expect(data.finances).toHaveLength(0)
    expect(kit.lines[0].personId).toBe(kit.lines[1].personId)
    expect(kit.lines[1].timesBasis).toBe('项目周期')
    await save('保存待核对')
    await click('＋ 工资')
    await expect(button('恢复草稿')).toHaveCount(0)
    await click('取消')
    await page.getByLabel('核算项目').selectOption('crewB')
    await click('＋ 测算')
    await dialog.getByText('常用组合', { exact: true }).click()
    await sheet('选择常用组合').selectOption(kit.id)
    await page.screenshot({ path: info.outputPath('kits.png') })
    await click('加入草稿（2 条）')
    await expect(dialog.locator('.sum')).toContainText('2 项 · ¥3,040.00')
    await sheet('选择常用组合').selectOption(kit.id)
    await expect(button('加入草稿（0 条）')).toBeDisabled()
    await save('保存测算')
    const final = (await snapshot()).finances
    expect(final).toHaveLength(4)
    expect(
      final
        .filter(i => i.projectId === 'crewB')
        .map(i => i.amount)
        .sort((a, b) => a - b)
    ).toEqual([640, 2400])
    expect(
      final.filter(i => i.projectId === 'crewA').every(i => i.costDetail.status === '待核对')
    ).toBe(true)
    expect(errors).toEqual([])
  } finally {
    await reset({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog
    })
  }
})

test('二十人快速录入跨页核价、批量撤销与明确放弃草稿', async ({ page, request }) => {
  const { snapshot, original, reset, button, click, input, dialog, errors } = await setup(
    page,
    request
  )
  try {
    await reset({
      projects: [...original.projects, { id: 'draft20', name: '闭幕展演' }],
      finances: [],
      costCatalog: { items: [] }
    })
    await page.goto('/#/finance/costs?project=draft20')
    await click('＋ 工资')
    await click('快速录入')
    await dialog.getByText('从表格粘贴', { exact: true }).click()
    await input('粘贴明细', Array.from({ length: 20 }, (_, i) => '现场助理' + (i + 1)).join('\n'))
    await click('加入草稿（20 项）')
    await input('统一单价（元）', '100')
    await expect(dialog.locator('.sum')).toContainText('¥2,000.00')
    await dialog.getByLabel('第 8 行加班费', { exact: true }).press('Tab')
    await expect(dialog.getByLabel('第 9 行领取人', { exact: true })).toBeFocused()
    await input('第 9 行单价', '250')
    await expect(dialog.locator('.sum')).toContainText('¥2,150.00')
    await dialog.getByText('批量修改', { exact: true }).click()
    await dialog.getByLabel('批量填写字段').selectOption('times')
    await input('批量填写内容', '2')
    await dialog.getByRole('button', { name: '应用全部', exact: true }).click()
    await page.locator('.confirm-dialog-footer').getByRole('button', { name: '应用全部' }).click()
    await expect(dialog.locator('.sum')).toContainText('¥4,300.00')
    await click('撤销')
    await expect(dialog.locator('.sum')).toContainText('¥2,150.00')
    await click('重做')
    await expect(dialog.locator('.sum')).toContainText('¥4,300.00')
    await click('取消')
    await click('放弃编辑')
    await page.reload()
    await click('＋ 工资')
    await expect(button('恢复草稿')).toHaveCount(0)
    await input('领取人', '临时助理')
    await page.reload()
    await click('＋ 报销')
    await expect(button('恢复草稿')).toHaveCount(0)
    await click('取消')
    await click('＋ 工资')
    await click('丢弃草稿')
    await page.reload()
    await click('＋ 工资')
    await expect(button('恢复草稿')).toHaveCount(0)
    expect((await snapshot()).finances).toHaveLength(0)
    expect(errors).toEqual([])
  } finally {
    await reset({
      projects: original.projects,
      finances: original.finances,
      costCatalog: original.costCatalog
    })
  }
})
