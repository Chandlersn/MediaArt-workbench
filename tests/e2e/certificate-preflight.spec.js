import { test, expect } from '@playwright/test'
import { certificateColumns } from '../../src/utils/certificateFields.js'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

const SESSION = 'browser-preflight-session'
const NUMBER = 'PREFLIGHT-001'
let original
async function setupCertificates(request, secondCertificate = {}) {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const { data } = await (await request.get('/api/data/export', { headers })).json()
  original = { headers, data: { certificates: data.certificates, certSettings: data.certSettings } }
  const sections = {
    certificates: [
      {
        certNumber: NUMBER,
        sessionId: SESSION,
        playerName: '检查选手',
        workName: '',
        missingWorkName: 1,
        certRound: '省级展演'
      },
      {
        certNumber: 'PREFLIGHT-002',
        sessionId: SESSION,
        playerName: '未选中的选手',
        workName: '明月',
        certRound: '省级展演',
        ...secondCertificate
      },
      {
        certNumber: NUMBER,
        sessionId: 'browser-other-session',
        playerName: '另一批同号选手',
        workName: '另一批作品',
        certRound: '省级展演'
      }
    ],
    certSettings: {
      activeSessionId: SESSION,
      sessionMeta: {
        [SESSION]: { name: '交接验收', createdAt: '2026-10-05' },
        'browser-other-session': { name: '另一批次', createdAt: '2026-10-04' }
      }
    }
  }
  expect((await request.post('/api/data/import', { headers, data: { data: sections } })).ok()).toBe(
    true
  )
  return { auth, headers }
}
test.afterEach(async ({ request }) => {
  if (!original) return
  const { headers, data } = original
  original = null
  expect((await request.post('/api/data/import', { headers, data: { data } })).ok()).toBe(true)
})

async function openCertificates(page, context, auth) {
  await context.addInitScript(
    ({ auth, keys, session }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_onboarding_done', '1')
      sessionStorage.setItem('workbench_certificate_session', session)
      window.transfers = []
      window.electronAPI = {
        printPressStatus: async () => ({ available: true }),
        printPressHandoff: async payload => {
          window.transfers.push(payload)
          return { state: 'cancelled' }
        }
      }
    },
    { auth, keys: STORAGE_KEYS, session: SESSION }
  )
  await page.goto('/#/certificates')
}

test('核对名单、定向补录、失败重试及回到原范围，跳过跨批次同号证书', async ({
  page,
  context,
  request
}, info) => {
  const { auth, headers } = await setupCertificates(request)
  await openCertificates(page, context, auth)
  const button = name => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: '批印坊名单' })
  await page.getByLabel('选择证书 ' + NUMBER, { exact: true }).check()
  await button('仅缺作品名').click()
  await button('交给批印坊').click()
  await expect(dialog).toContainText('本次 1 份')
  await expect(dialog).toContainText('检查选手')
  await expect(dialog).not.toContainText('另一批同号选手')
  await button('补录 ' + NUMBER + ' 的指导老师').click()
  const teacher = page.getByLabel('指导老师', { exact: true })
  await expect(teacher).toBeFocused()
  await teacher.fill('取消的老师')
  await teacher.press('Escape')
  await expect(dialog).toContainText('本次 1 份')
  await expect(dialog).not.toContainText('取消的老师')
  await button('补录 ' + NUMBER + ' 的作品名称').click()
  const title = page.getByLabel('作品名称', { exact: true })
  await expect(title).toBeFocused()
  await title.fill('新作品')
  await page.route(
    '**/api/data/save',
    route => route.fulfill({ status: 500, json: { success: false, message: '模拟补录保存失败' } }),
    { times: 1 }
  )
  await button('保存并返回名单').click()
  await expect(page.getByText(/模拟补录保存失败/)).toBeVisible()
  await expect(title).toHaveValue('新作品')
  const recheck = page.waitForRequest('**/api/print/handoff')
  await button('保存并返回名单').click()
  expect((await recheck).postDataJSON()).toEqual({ sessionId: SESSION, certNumbers: [NUMBER] })
  await expect(dialog).toContainText('新作品')
  await expect(dialog).toContainText('本次 1 份')
  expect(await page.evaluate(() => window.transfers)).toEqual([])
  await page.screenshot({
    path: info.outputPath('certificate-handoff.png'),
    animations: 'disabled'
  })
  await button('交接并打开批印坊').click()
  await expect(dialog).toContainText('已取消交接')
  const transfers = await page.evaluate(() => window.transfers)
  expect(transfers).toHaveLength(1)
  expect(transfers[0].rows).toEqual([
    [NUMBER, '检查选手', '', '', '省级展演', '新作品', '', '', '', '', '']
  ])
  const { data } = await (await request.get('/api/data/load', { headers })).json()
  expect(data.certificates.find(row => row.sessionId !== SESSION).workName).toBe('另一批作品')
  await button('关闭批印坊名单').click()
  await expect(
    page.getByText('当前筛选下暂无证书，可调整筛选条件继续查看。', { exact: true })
  ).toBeVisible()
})

test('表格连续补录保留失败输入，筛选行消失后仍跳到下一份', async ({ page, context, request }) => {
  const { auth, headers } = await setupCertificates(request)
  const snapshot = await (await request.get('/api/data/load', { headers })).json()
  const rows = snapshot.data.certificates.map(row =>
    row.sessionId === SESSION ? { ...row, workName: '', missingWorkName: 1 } : row
  )
  expect(
    (
      await request.post('/api/data/save', {
        headers,
        data: {
          certificates: rows,
          _snapshot: true,
          _revisions: { certificates: snapshot.data._revisions.certificates }
        }
      })
    ).ok()
  ).toBeTruthy()
  await openCertificates(page, context, auth)
  await expect(page.locator('.session-label')).toHaveText('证书批次')
  const actions = page.locator('.certificate-actions')
  await actions.getByRole('button', { name: '编号规则', exact: true }).click()
  const numbering = page.getByRole('dialog', { name: '证书编号规则' })
  await expect(numbering).toBeVisible()
  await numbering.getByRole('button', { name: '取消' }).click()
  await actions.locator('summary').filter({ hasText: '导出台账' }).click()
  await expect(actions.getByRole('button', { name: /当前整个批次/ })).toContainText('2 份')
  await page.getByRole('heading', { name: '证书管理', exact: true }).click()
  await expect(actions.locator('details[open]')).toHaveCount(0)

  await page.getByRole('button', { name: '填写检查选手的指导老师', exact: true }).click()
  const teacher = page.getByRole('textbox', { name: '检查选手的指导老师', exact: true })
  await expect(teacher).toBeFocused()
  await teacher.fill('取消的老师')
  await teacher.press('Escape')
  await expect(teacher).toHaveCount(0)
  await page.getByRole('button', { name: '仅缺作品名', exact: true }).click()
  await page.getByRole('button', { name: '填写检查选手的作品名称', exact: true }).click()
  const work = page.getByRole('textbox', { name: '检查选手的作品名称', exact: true })
  await expect(work).toBeFocused()
  await work.fill('第一份作品')
  await page.route(
    '**/api/data/save',
    route =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ success: false, message: '验收模拟写入失败' })
      }),
    { times: 1 }
  )
  await work.press('Enter')
  await expect(page.locator('.quick-error')).toContainText('验收模拟写入失败')
  await expect(work).toHaveValue('第一份作品')
  const rowWrite = page.waitForRequest('**/api/data/save')
  await work.press('Enter')
  const payload = (await rowWrite).postDataJSON()
  expect(Object.keys(payload)).toEqual(['_certificateEdit'])
  expect(payload._certificateEdit.before).toMatchObject({ certNumber: NUMBER, sessionId: SESSION })
  expect(payload._certificateEdit.changes).toEqual({ workName: '第一份作品' })
  const next = page.getByRole('textbox', { name: '未选中的选手的作品名称', exact: true })
  await expect(next).toBeFocused()
  await expect(work).toHaveCount(0)
  await next.fill('第二份作品')
  await next.press('Enter')
  await expect(page.locator('.quick-input')).toHaveCount(0)
  await expect(
    page.getByText('当前筛选下暂无证书，可调整筛选条件继续查看。', { exact: true })
  ).toBeVisible()
  const after = await (await request.get('/api/data/load', { headers })).json()
  expect(
    after.data.certificates.find(row => row.certNumber === NUMBER && row.sessionId === SESSION)
      .workName
  ).toBe('第一份作品')
  expect(
    after.data.certificates.find(row => row.certNumber === NUMBER && row.sessionId !== SESSION)
      .workName
  ).toBe('另一批作品')
  expect(
    after.data.certificates.find(row => row.certNumber === NUMBER && row.sessionId === SESSION)
      .instructor || ''
  ).toBe('')

  await page.getByRole('button', { name: '仅缺作品名', exact: true }).click()
})

test('明确点击且已核对的筛选名单直达本机确认，复核失败和重试不会自动提交', async ({
  page,
  context,
  request
}) => {
  const { auth } = await setupCertificates(request)
  const printCalls = []
  page.on('request', req => {
    if (req.url().includes('/api/print/') && !req.url().endsWith('/handoff'))
      printCalls.push(req.url())
  })
  await openCertificates(page, context, auth)
  const send = page.getByRole('button', { name: '交给批印坊', exact: true })
  const dialog = page.getByRole('dialog', { name: '批印坊名单' })
  await expect(send).toHaveAttribute('title', /本机确认/)
  await page.getByPlaceholder('搜索姓名 / 机构 / 作品 / 证书号').fill('明月')
  await expect(page.locator('.cert-table tbody tr')).toHaveCount(1)
  await send.click()
  await expect(dialog).toContainText('已取消交接')
  expect(await page.evaluate(() => window.transfers.map(p => p.rows.map(r => r[0])))).toEqual([
    ['PREFLIGHT-002']
  ])
  await page.keyboard.press('Escape')
  await page.route(
    '**/api/print/handoff',
    route => route.fulfill({ status: 409, json: { success: false, message: '台账已变更' } }),
    { times: 1 }
  )
  await send.click()
  await expect(dialog).toContainText('台账已变更')
  await dialog.getByRole('button', { name: '重新核对' }).click()
  await expect(dialog).toContainText('本次 1 份')
  await expect(dialog.getByRole('button', { name: '交接并打开批印坊' })).toBeEnabled()
  expect(await page.evaluate(() => window.transfers.length)).toBe(1)
  expect(printCalls).toEqual([])
})

test('旧证书缺少原场次时保留组别原文，人工核实后按 11 列独立交接', async ({ page, context, request }) => {
  const number = 'PREFLIGHT-002'
  const { auth, headers } = await setupCertificates(request, {
    importId: 'event:orphan',
    playerName: '核对选手',
    groupName: '钢琴 · 五级',
    instructor: '陈老师',
    award: '金奖',
    orgName: '青禾艺术'
  })
  await openCertificates(page, context, auth)
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByRole('textbox', { name, exact: true })
  const dialog = page.getByRole('dialog', { name: '批印坊名单' })
  await page.getByLabel(`选择证书 ${number}`, { exact: true }).check()
  await expect(button('交给批印坊')).toHaveAttribute('title', /本机确认/)
  await button('交给批印坊').click()
  await expect(dialog).toContainText('本次 1 份')
  await expect(dialog).toContainText('无法核实原分组')
  await expect(dialog.locator('tbody td').nth(2)).toContainText('钢琴 · 五级')
  expect(await page.evaluate(() => window.transfers)).toEqual([])
  await expect(button('交接并打开批印坊')).toBeDisabled()
  await expect(button('下载 Excel 单表')).toBeDisabled()
  const reviewed = dialog.getByLabel('已核对 1 份旧组别，本次沿用原文')
  await reviewed.check()
  await expect(button('交接并打开批印坊')).toBeEnabled()
  await reviewed.uncheck()
  await button(`核对 ${number} 的组别`).click()
  await expect(field('组别')).toBeFocused()
  await expect(field('组别')).toHaveValue('钢琴 · 五级')
  await expect(field('艺术类别')).toHaveValue('')
  await expect(field('专业等级')).toHaveValue('')
  await field('组别').fill('少年组')
  await field('艺术类别').fill('钢琴')
  await field('专业等级').fill('五级')
  await field('项目名称').fill('冬季艺术展演')
  const recheck = page.waitForRequest('**/api/print/handoff')
  await button('保存并返回名单').click()
  expect((await recheck).postDataJSON()).toEqual({ sessionId: SESSION, certNumbers: [number] })
  const columns = [
    '证书编号', '姓名', '组别', '奖项', '赛段', '作品名称', '指导老师', '选送机构', '艺术类别', '专业等级', '项目名称'
  ]
  const row = [
    number, '核对选手', '少年组', '金奖', '省级展演', '明月', '陈老师', '青禾艺术', '钢琴', '五级', '冬季艺术展演'
  ]
  await expect(dialog.locator('thead th')).toHaveText(columns)
  await expect(dialog.locator('tbody td')).toHaveText(row)
  await expect(dialog).not.toContainText('无法核实原分组')
  expect(await page.evaluate(() => window.transfers)).toEqual([])
  await button('交接并打开批印坊').click()
  await expect(dialog).toContainText('已取消交接')
  const transfers = await page.evaluate(() => window.transfers)
  expect(transfers).toHaveLength(1)
  // The desktop bridge uses fixed certificate headers. Only the rows travel with the batch.
  expect(transfers[0]).toMatchObject({ sessionId: SESSION, rows: [row] })
  expect(transfers[0]).not.toHaveProperty('columns')
  const { data } = await (await request.get('/api/data/load', { headers })).json()
  expect(data.certificates.find(c => c.certNumber === number)).toMatchObject({
    groupName: '少年组', category: '钢琴', level: '五级', projectName: '冬季艺术展演', importId: 'event:orphan'
  })
})

test('核对中缺姓名禁止交接和导出，无编辑权限不显示补录', async ({ page, context, request }) => {
  const { auth } = await setupCertificates(request)
  await page.route('**/api/permissions/me', route =>
    route.fulfill({ json: { success: true, permissions: { projects: ['view'] } } })
  )
  await page.route('**/api/print/handoff', route =>
    route.fulfill({
      json: {
        success: true,
        columns: certificateColumns,
        rows: [[NUMBER, '', '', '', '省级展演', '', '', '', '', '', '']],
        withdrawn: []
      }
    })
  )
  await openCertificates(page, context, auth)
  const dialog = page.getByRole('dialog', { name: '批印坊名单' })
  await page.getByLabel(`选择证书 ${NUMBER}`, { exact: true }).check()
  await page.getByRole('button', { name: '交给批印坊', exact: true }).click()
  await expect(dialog).toContainText('请先补齐 1 份姓名')
  await expect(dialog.getByRole('button', { name: /补录/ })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '交接并打开批印坊' })).toBeDisabled()
  await expect(dialog.getByRole('button', { name: '下载 Excel 单表' })).toBeDisabled()
  expect(await page.evaluate(() => window.transfers.length)).toBe(0)
})
