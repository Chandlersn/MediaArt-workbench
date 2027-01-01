import { test, expect } from '@playwright/test'
import { read, utils } from 'xlsx'
import { readFile } from 'node:fs/promises'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function choose(page, container, option) {
  await container.locator('.custom-select-trigger').click()
  await page.locator('.custom-select-option').filter({ hasText: new RegExp(`^${option}$`) }).click()
}

function group(page, name) {
  return page.locator('.form-group').filter({ has: page.locator('label', { hasText: name }) })
}

async function snapshot(page) {
  return page.evaluate(async tokenKey => {
    const response = await fetch('/api/data/load', {
      headers: { Authorization: `Bearer ${localStorage.getItem(tokenKey)}` },
    })
    if (!response.ok) throw new Error(`Data load failed: ${response.status}`)
    return (await response.json()).data
  }, STORAGE_KEYS.ACCESS_TOKEN)
}

async function saveAndWait(page, button) {
  const response = page.waitForResponse(r => r.url().endsWith('/api/data/save') && r.request().method() === 'POST')
  await button.click()
  expect((await response).status()).toBe(200)
}

test('创建项目与选手、收集资料、同步证书、交接名单并恢复备份', async ({ page, context }, testInfo) => {
  const pageErrors = []
  const failedRequests = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('response', response => {
    if (response.url().includes('/api/') && response.status() >= 400) {
      failedRequests.push(`${response.status()} ${response.url()}`)
    }
  })
  // Exercise preview windows without sending anything to an actual printer.
  await context.addInitScript(() => { window.print = () => { throw new Error('工作台不能自动打印') } })

  let projectId, playerId, certificateNumber, sessionId, backupName

  await test.step('真实登录与首次使用引导', async () => {
    await page.goto('/')
    await page.locator('.user-info').getByRole('button', { name: '登录', exact: true }).click()
    await page.getByPlaceholder('请输入用户名').fill('browser-admin')
    await page.getByPlaceholder('请输入密码', { exact: true }).fill('Browser-test-only-2026!')
    await page.locator('.login-modal').getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.locator('.user-info').getByRole('button', { name: '退出' })).toBeVisible()
    const guide = page.getByRole('region', { name: '上手指引' })
    await expect(guide).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await guide.getByRole('link', { name: /^新建项目/ }).click()
    await expect(page).toHaveURL(/#\/projects\/new\?next=guide$/)
  })

  await test.step('新建项目、机构、选手并验证关联持久化', async () => {
    await page.getByPlaceholder('请输入项目名称').fill('浏览器验收项目')
    await choose(page, group(page, '项目类型'), '艺术展演')
    await saveAndWait(page, page.getByRole('button', { name: '创建项目', exact: true }))
    await expect(page).toHaveURL(/#\/\?project=/)
    projectId = (await snapshot(page)).projects.find(row => row.name === '浏览器验收项目').id
    await expect(page.getByLabel('当前办赛项目')).toHaveValue(projectId)
    await expect(page.getByRole('link', { name: '手动添加选手' })).toHaveAttribute('href', '#/players/new?project=' + projectId)

    await page.goto('/#/organizations/new')
    await page.getByPlaceholder('请输入机构名称').fill('浏览器验收机构')
    await saveAndWait(page, page.getByRole('button', { name: '添加机构', exact: true }))
    await expect(page).toHaveURL(/#\/organizations$/)

    const formChoices = page.waitForResponse('**/api/data/load?sections=organizations,projects&view=playerChoices')
    await page.goto('/#/players/new')
    expect(Object.keys((await (await formChoices).json()).data).sort()).toEqual(['organizations', 'projects'])
    await page.getByPlaceholder('请输入姓名', { exact: true }).fill('验收选手')
    await choose(page, group(page, '艺术类别'), '美术')
    await choose(page, group(page, '所属项目'), '浏览器验收项目')
    await choose(page, group(page, '所属机构'), '浏览器验收机构')
    await choose(page, group(page, '当前阶段'), '初赛')
    const registration = page.waitForRequest('**/api/data/save')
    await saveAndWait(page, page.getByRole('button', { name: '添加选手', exact: true }))
    expect(Object.keys((await registration).postDataJSON())).toEqual(['_playerCreate'])
    await expect(page).toHaveURL(/#\/players$/)
    const players = (await snapshot(page)).players
    expect(players).toHaveLength(1)
    playerId = players[0].id
    expect(players[0].projectId).toBe(projectId)
    expect(players[0].orgId).toBeTruthy()
  })

  await test.step('资料按阶段检查，上传、刷新、删除后状态一致', async () => {
    await page.goto(`/#/players/${playerId}`)
    await expect(page.locator('.missing-materials-alert')).toContainText('报名表')
    const upload = page.locator('.material-upload-section')
    const uploadForStage = async (stage, materialType = '报名表') => {
      await choose(page, upload.locator('.custom-select').nth(0), materialType)
      await choose(page, upload.locator('.custom-select').nth(1), stage)
      await upload.locator('input[type=file]').setInputFiles({
        name: '扫描件.pdf', mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4\n${materialType}\n%%EOF`),
      })
      const uploaded = page.waitForResponse(r => r.url().endsWith('/api/upload'))
      await upload.getByRole('button', { name: '上传', exact: true }).click()
      expect((await uploaded).status()).toBe(200)
      await expect(upload.getByRole('button', { name: '上传', exact: true })).toBeDisabled()
    }
    await uploadForStage('省赛')
    await expect(page.locator('.material-item')).toHaveCount(1)
    await expect(page.locator('.missing-materials-alert')).toContainText('报名表')
    await uploadForStage('初赛')
    await expect(page.locator('.missing-materials-alert')).toHaveCount(0)
    await page.reload()
    const currentStage = page.locator('.stage-group').filter({ has: page.locator('.stage-group-name', { hasText: '初赛' }) })
    await expect(currentStage.locator('.material-item')).toHaveCount(1)
    await expect(currentStage.locator('.material-type')).toHaveText('报名表')
    await expect(page.locator('.missing-materials-alert')).toHaveCount(0)
    // Same basename in distinct classification folders must identify the exact file.
    await uploadForStage('初赛', '作品集')
    const portfolio = currentStage.locator('.material-item').filter({ has: page.locator('.material-type', { hasText: '作品集' }) })
    const downloadEvent = page.waitForEvent('download')
    await portfolio.getByRole('button', { name: '下载', exact: true }).click()
    const downloaded = await downloadEvent
    expect((await readFile(await downloaded.path())).toString()).toBe('%PDF-1.4\n作品集\n%%EOF')
    const deleteRow = async row => {
      await row.getByRole('button', { name: '删除', exact: true }).click()
      const deleted = page.waitForResponse(r => r.url().endsWith('/api/delete-player-material'))
      await page.locator('.confirm-dialog').getByRole('button', { name: '确定', exact: true }).click()
      expect((await deleted).status()).toBe(200)
      await expect(row).toHaveCount(0)
    }
    await deleteRow(portfolio)
    await expect(currentStage.locator('.material-type')).toHaveText('报名表')
    await expect(page.locator('.missing-materials-alert')).toHaveCount(0)
    await deleteRow(currentStage.locator('.material-item').filter({ has: page.locator('.material-type', { hasText: '报名表' }) }))
    await expect(page.locator('.missing-materials-alert')).toContainText('报名表')
    await uploadForStage('初赛')
    await expect(page.locator('.missing-materials-alert')).toHaveCount(0)
    await page.goto('/#/players')
    await expect(page.locator('.player-card')).toHaveCount(1)
    await expect(page.locator('.missing-badge')).toHaveCount(0)
  })

  await test.step('重复同步保留同一证书、批次及项目关联', async () => {
    await page.goto('/#/certificates')
    await page.getByRole('button', { name: '从选手同步', exact: true }).click()
    await saveAndWait(page, page.getByRole('button', { name: '开始同步', exact: true }))
    await expect(page.locator('.cert-table tbody tr')).toHaveCount(1)
    const [certificate] = (await snapshot(page)).certificates
    certificateNumber = certificate.certNumber
    sessionId = certificate.sessionId
    expect(certificate.projectId).toBe(projectId)
    await page.getByRole('button', { name: '从选手同步', exact: true }).click()
    await saveAndWait(page, page.getByRole('button', { name: '开始同步', exact: true }))
    await expect(page.locator('.cert-table tbody tr')).toHaveCount(1)
    await expect(page.locator('.session-chip')).toHaveCount(1)
    const [again] = (await snapshot(page)).certificates
    expect(again.certNumber).toBe(certificateNumber)
    expect(again.sessionId).toBe(sessionId)
  })

  await test.step('复核证书并导出批印坊备用单表，不发起打印任务', async () => {
    const review = page.getByRole('dialog', { name: '批印坊名单' })
    const checked = page.waitForRequest('**/api/print/handoff')
    await page.getByRole('button', { name: '交给批印坊', exact: true }).click()
    expect((await checked).postDataJSON()).toEqual({ sessionId, certNumbers: [certificateNumber] })
    await expect(review).toContainText('本次 1 份')
    await expect(review).toContainText('验收选手')
    await expect(review.getByRole('button', { name: '交接并打开批印坊' })).toHaveCount(0)
    const file = page.waitForEvent('download')
    await review.getByRole('button', { name: '下载 Excel 单表' }).click()
    const book = read(await readFile(await (await file).path()), { type: 'buffer' })
    expect(book.SheetNames).toEqual(['证书名单'])
    const rows = utils.sheet_to_json(book.Sheets['证书名单'], { header: 1 })
    expect(rows).toHaveLength(2)
    expect(rows[1].slice(0, 2)).toEqual([certificateNumber, '验收选手'])
    await review.getByRole('button', { name: '关闭批印坊名单' }).click()
  })

  await test.step('按需加载设置弹窗，导出 CSV 时只包含选中的业务段', async () => {
    await page.goto('/#/settings')
    const exportBox = page.getByRole('dialog', { name: '导出数据配置' })
    await expect(exportBox).toHaveCount(0)
    await page.getByRole('button', { name: '导出数据', exact: true }).click()
    await exportBox.getByLabel('项目数据', { exact: true }).uncheck()
    await exportBox.getByLabel('机构数据', { exact: true }).uncheck()
    await exportBox.getByLabel('身份证号', { exact: true }).uncheck()
    const file = page.waitForEvent('download')
    await exportBox.getByRole('button', { name: '确认导出' }).click()
    const csv = await readFile(await (await file).path(), 'utf8')
    expect(csv).toContain('验收选手')
    expect(csv).not.toMatch(/=== 项目数据|=== 机构数据|身份证号/)
    await expect(exportBox).toHaveCount(0)
    await page.getByRole('button', { name: '+ 添加分类' }).click()
    await page.getByRole('dialog', { name: '添加分类' }).getByRole('button', { name: '取消' }).click()
  })

  await test.step('真实备份、修改项目、从界面恢复并重新读取业务结果', async () => {
    await page.goto('/#/settings')
    await page.getByRole('button', { name: '备份管理', exact: true }).click()
    const backupResponse = page.waitForResponse(r => r.url().endsWith('/api/data/backup'))
    await page.getByRole('button', { name: '创建备份', exact: true }).click()
    backupName = (await (await backupResponse).json()).backup_name
    expect(backupName).toBeTruthy()
    await page.locator('.modal-content').filter({ has: page.getByRole('heading', { name: '备份管理' }) })
      .getByRole('button', { name: '关闭', exact: true }).click()
    await page.goto(`/#/projects/${projectId}/edit`)
    await expect(page.getByPlaceholder('请输入项目名称')).toHaveValue('浏览器验收项目')
    await page.getByPlaceholder('请输入项目名称').fill('备份后修改的名称')
    await saveAndWait(page, page.getByRole('button', { name: '保存修改', exact: true }))
    expect((await snapshot(page)).projects).toHaveLength(1)
    await page.goto('/#/settings')
    await page.getByRole('button', { name: '备份管理', exact: true }).click()
    await page.getByTitle(backupName, { exact: true }).getByRole('button', { name: '恢复', exact: true }).click()
    const preview = page.getByRole('dialog', { name: '核对恢复范围' })
    await expect(preview).toContainText(backupName)
    await expect(preview.getByRole('row', { name: '项目 0 1 0' })).toBeVisible()
    expect((await snapshot(page)).projects[0].name).toBe('备份后修改的名称')
    const restored = page.waitForResponse(r => r.url().endsWith('/api/data/restore'))
    const reloaded = page.waitForEvent('load')
    await preview.getByRole('button', { name: '确认恢复' }).click()
    const restoredResponse = await restored
    expect(restoredResponse.status()).toBe(200)
    expect(restoredResponse.request().postDataJSON().backup_name).toBe(backupName)
    expect(restoredResponse.request().postDataJSON().previewVersion).toBeTruthy()
    await reloaded
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible()
    await expect(page.locator('.restore-receipt')).toContainText('pre_restore_json_')
    await page.getByRole('button', { name: '查看恢复前备份' }).click()
    const recent = page.locator('.backup-item.recent')
    await expect(recent).toContainText('恢复前')
    await expect(page.locator('.restore-receipt')).toContainText(await recent.getAttribute('title'))
    await page.getByRole('dialog', { name: '备份管理' }).getByRole('button', { name: '关闭', exact: true }).click()
    const data = await snapshot(page)
    expect(data.projects[0].name).toBe('浏览器验收项目')
    expect(data.players[0].id).toBe(playerId)
    expect(data.certificates[0].certNumber).toBe(certificateNumber)
    expect(data.certificates[0].sessionId).toBe(sessionId)
    expect(data.certificates[0].projectId).toBe(projectId)
  })

  await test.step('导入部分 JSON 时先预览并保留未提供的数据，取消不会改写本机', async () => {
    const before = await snapshot(page)
    const projects = before.projects.map(p => ({ ...p, name: '导入预览项目' }))
    const chooseFile = async () => {
      const picker = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: '导入数据', exact: true }).click()
      await (await picker).setFiles({ name: '部分项目.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ projects })) })
    }
    const preview = page.getByRole('dialog', { name: '核对恢复范围' })
    await chooseFile()
    await expect(preview.getByRole('row', { name: '项目 0 1 0' })).toBeVisible()
    await preview.getByText('其他数据范围').click()
    await expect(preview.locator('details')).toContainText('证书')
    await preview.getByRole('button', { name: '取消' }).click()
    expect((await snapshot(page)).projects[0].name).toBe('浏览器验收项目')
    await chooseFile()
    const imported = page.waitForResponse(r => r.url().endsWith('/api/data/import'))
    const reloaded = page.waitForEvent('load')
    await preview.getByRole('button', { name: '确认恢复' }).click()
    expect((await imported).request().postDataJSON().previewVersion).toBeTruthy()
    await reloaded
    await expect(page.locator('.restore-receipt')).toContainText('pre_restore_json_')
    const after = await snapshot(page)
    expect(after.projects[0].name).toBe('导入预览项目')
    expect(after.certificates).toEqual(before.certificates)
    // Leave the shared E2E fixture in its original state, exercising the rollback shortcut.
    await page.getByRole('button', { name: '查看恢复前备份' }).click()
    await page.locator('.backup-item.recent').getByRole('button', { name: '恢复', exact: true }).click()
    const rolledBack = page.waitForEvent('load')
    await preview.getByRole('button', { name: '确认恢复' }).click()
    await rolledBack
    expect((await snapshot(page)).projects[0].name).toBe('浏览器验收项目')
  })

  await test.step('退出登录后首页清空业务展示且不再请求受保护数据', async () => {
    await page.locator('.user-info').getByRole('button', { name: '退出' }).click()
    await expect(page).toHaveURL(/#\/$/)
    await expect(page.getByText('登录后查看项目、选手和待办数据。请点击右上角“登录”。')).toBeVisible()
    await expect(page.locator('.user-info').getByRole('button', { name: '登录', exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByText('登录后查看项目、选手和待办数据。请点击右上角“登录”。')).toBeVisible()
    await expect(page.locator('.login-modal')).toHaveCount(0)
  })

  await testInfo.attach('browser-runtime-checks', {
    body: JSON.stringify({ pageErrors, failedRequests, projectId, playerId, certificateNumber, sessionId, backupName }, null, 2),
    contentType: 'application/json',
  })
  expect(pageErrors).toEqual([])
  expect(failedRequests).toEqual([])
})
