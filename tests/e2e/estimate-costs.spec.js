import { expect, test } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { prepareSupplySave } from '../../src/utils/supplySheet.js'

const project = {
  id: 'estimate-show',
  name: '春季艺术展演',
  startDate: '2027-03-12',
  endDate: '2027-03-14'
}
const other = { id: 'estimate-other', name: '另一场展演' }

async function withProject({ page, request }, data, run) {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const original = await snapshot()
  const sample = {
    projects: [...original.projects, project, other],
    finances: [],
    costCatalog: { items: [] },
    certificates: [],
    deliveries: [],
    ...data
  }
  const replace = async values => {
    const response = await request.post('/api/data/import', { headers, data: { data: values } })
    expect(response.status(), await response.text()).toBe(200)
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
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const dialog = page.getByRole('dialog', { name: '项目自动测算' })
  const open = () => page.getByRole('button', { name: '自动测算', exact: true }).click()
  const button = name => dialog.getByRole('button', { name, exact: true })
  const field = name => dialog.getByLabel(name, { exact: true })
  const save = async () => {
    await button('确认保存测算').click()
    await expect(dialog).toHaveCount(0)
  }
  try {
    await replace(sample)
    await page.goto('/#/finance/costs?project=' + project.id)
    await open()
    await run({ open, dialog, button, field, save, replace, snapshot })
    expect(errors).toEqual([])
  } finally {
    await replace(Object.fromEntries(Object.keys(sample).map(key => [key, original[key]])))
  }
}

test('工作餐按编号去重，调整人数先核对差额，沿用原测算且不动已付工资', async ({
  page,
  request
}, info) => {
  const finances = Array.from({ length: 22 }, (_, i) => ({
    id: 'w' + i,
    projectId: i === 21 ? other.id : project.id,
    date: '2026-12-30',
    category: '劳务费',
    title: i === 20 ? '现场执行' : '摄影',
    type: i ? '待结算' : '支出',
    amount: 300,
    costDetail: {
      kind: '工资',
      status: i ? '待核对' : '已付款',
      person: '工作人员' + (i % 10),
      personId: 'staff' + (i === 20 ? 0 : i),
      qty: 1,
      times: 1,
      unit: 300,
      extra: 0
    }
  }))
  await withProject(
    { page, request },
    { finances },
    async ({ dialog, field, button, open, save, snapshot }) => {
      const plans = async () => (await snapshot()).finances.filter(row => row.type === '测算')
      await expect(field('工作人数')).toHaveValue('20')
      await expect(field('用餐天数')).toHaveValue('3')
      await field('每餐单价').fill('35')
      await expect(dialog.locator('.estimate-totals')).toContainText('¥4,200.00')
      await button('核对差额').click()
      await save()
      const [first] = await plans()
      expect(first).toMatchObject({
        amount: 4200,
        costDetail: { estimate: { staffBasis: 'payroll', staff: 20 } }
      })
      await open()
      await field('工作人数来源').selectOption('manual')
      await field('工作人数').fill('25')
      await button('核对差额').click()
      await expect(dialog.locator('.estimate-preview')).toBeVisible()
      await expect(dialog).toContainText('+¥1,050.00')
      await expect(page.getByText('已保存项目测算，收支流水未变动')).toHaveCount(0)
      await page.screenshot({ path: info.outputPath('cost-estimate.png'), animations: 'disabled' })
      await button('返回调整').click()
      expect(await plans()).toEqual([first])
      await button('核对差额').click()
      await save()
      const rows = (await snapshot()).finances
      expect(rows).toHaveLength(23)
      expect(rows.find(row => row.id === first.id)).toMatchObject({
        amount: 5250,
        costDetail: { estimate: { staffBasis: 'manual', staff: 25, initialCents: 420000 } }
      })
      expect(rows.find(row => row.id === 'w0')).toMatchObject(finances[0])
      await open()
      await expect(field('工作人数')).toHaveValue('25')
      await expect(button('核对差额')).toBeDisabled()
    }
  )
})

test('证书排除退赛与同批次其他项目，来源过期阻止保存，重新取数后复核', async ({
  page,
  request
}) => {
  const cert = (n, projectId = project.id, award = '金奖') => ({
    projectId,
    award,
    sessionId: 'same',
    playerName: '测试' + n,
    certNumber: 'C' + n,
    workName: '晨曦'
  })
  const certificates = [cert(1), cert(2, project.id, '退赛'), cert(3, other.id)]
  await withProject(
    { page, request },
    { certificates },
    async ({ field, button, replace, save, snapshot, dialog }) => {
      await button('证书费').click()
      await field('证书单价').fill('6.5')
      await field('补印份数').fill('2')
      await expect(dialog.locator('.estimate-totals')).toContainText('¥19.50')
      await button('核对差额').click()
      await replace({ certificates: [...certificates, cert(4)] })
      const response = page.waitForResponse(r => r.url().endsWith('/api/data/save'))
      await button('确认保存测算').click()
      expect((await response).status()).toBe(409)
      expect((await snapshot()).finances).toHaveLength(0)
      await button('重新取数').click()
      await expect(field('证书单价')).toHaveValue('6.5')
      await expect(dialog.locator('.estimate-totals')).toContainText('¥26.00')
      await button('核对差额').click()
      await save()
      const { finances } = await snapshot()
      expect(finances).toHaveLength(1)
      expect(finances[0]).toMatchObject({
        amount: 26,
        costDetail: { estimate: { kind: 'certificate', active: 2, withdrawn: 1, reprints: 2 } }
      })
    }
  )
})

test('活动物料合并同规格同单位小数数量，清单备注留在资料库', async ({ page, request }) => {
  const lines = ['1.05', '0.20'].map(qty => ({
    name: '彩带',
    model: '红色',
    unit: '米',
    qty,
    note: '内部借用记录'
  }))
  const { next: knowledge } = prepareSupplySave(
    {},
    { project, title: '舞台物料', lines, author: '测试' }
  )
  await withProject(
    { page, request },
    { knowledge },
    async ({ field, button, save, snapshot, dialog }) => {
      await button('活动物料').click()
      await expect(field('彩带单价')).toHaveCount(1)
      await expect(dialog).toContainText('合并 2 行')
      await field('彩带单价').fill('2.10')
      await expect(dialog.locator('.estimate-totals')).toContainText('¥2.63')
      await button('核对差额').click()
      await save()
      const result = await snapshot()
      expect(result.finances).toHaveLength(1)
      expect(result.finances[0]).toMatchObject({
        amount: 2.63,
        costDetail: { estimate: { kind: 'supply', name: '彩带', measure: '米', quantity: 1.25 } }
      })
      expect(JSON.stringify(result.finances)).not.toContain('内部借用记录')
      expect(result.knowledge.lib_supply_lists[0].fields.items).toContain('内部借用记录')
      await page.getByRole('button', { name: '转报销', exact: true }).click()
      await page.getByLabel('报销人', { exact: true }).last().fill('林老师')
      await page.getByRole('button', { name: '保存待核对', exact: true }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      const converted = (await snapshot()).finances
      expect(converted).toHaveLength(2)
      expect(converted).toContainEqual(result.finances[0])
      expect(converted.find(r => r.type === '待结算').costDetail.planId).toBe(result.finances[0].id)
      await page.goto('/#/sheets?project=' + project.id)
      await page.getByLabel('已有清单').selectOption(knowledge.lib_supply_lists[0].id)
      await page.getByRole('link', { name: '测算物料成本' }).click()
      await expect(field('彩带单价')).toBeDisabled()
      await expect(dialog).toContainText('已转单')
      await expect(button('核对差额')).toBeDisabled()
      await page.setViewportSize({ width: 390, height: 844 })
      expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      expect(
        await dialog.locator('.estimate-panel').evaluate(el => el.scrollWidth <= el.clientWidth)
      ).toBe(true)
    }
  )
})

test('手工测算同名时提示，跨窗口更新的物料单价在重新取数后保留', async ({ page, request }) => {
  const lines = [{ name: '灯架', model: '', unit: '个', qty: '2', note: '' }]
  const { next: knowledge } = prepareSupplySave(
    {},
    { project, title: '器材', lines, author: '测试' }
  )
  const manual = {
    id: 'manual',
    projectId: project.id,
    type: '测算',
    date: '2026-12-30',
    category: '活动物料',
    title: '灯架',
    amount: 40,
    costDetail: { kind: '测算', status: '测算', qty: 1, times: 1, unit: 40, extra: 0 }
  }
  await withProject(
    { page, request },
    { knowledge, finances: [manual] },
    async ({ field, button, open, save, snapshot, dialog, replace }) => {
      await button('活动物料').click()
      await field('灯架单价').fill('25')
      await button('核对差额').click()
      await expect(dialog).toContainText('已有 1 笔同名测算')
      await expect(dialog).toContainText('手工测算')
      await save()
      const { finances } = await snapshot()
      expect(finances).toHaveLength(2)
      expect(finances.find(row => row.id === 'manual')).toMatchObject(manual)
      await open()
      await button('活动物料').click()
      await field('测算灯架').check()
      const updated = finances.find(row => row.id !== 'manual')
      updated.amount = 60
      updated.costDetail.unit = 30
      await replace({ finances })
      await button('重新取数').click()
      await expect(field('灯架单价')).toHaveValue('30')
      await expect(field('测算灯架')).toBeChecked()
      await expect(button('核对差额')).toBeDisabled()
    }
  )
})
