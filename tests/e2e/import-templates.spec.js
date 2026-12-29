import { test as base, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { parseCsv } from '../../src/utils/importCsv.js'

const test = base.extend({
  workbench: async ({ page, request }, use) => {
    const user = await (
      await request.post('/api/auth/login', {
        data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
      })
    ).json()
    const headers = { Authorization: 'Bearer ' + user.access_token }
    const snapshot = async () =>
      (await (await request.get('/api/data/export', { headers })).json()).data
    const original = await snapshot()
    const restore = new Set()
    const update = async data => {
      for (const key of Object.keys(data)) restore.add(key)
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
      { user, keys: STORAGE_KEYS }
    )
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const button = name => page.getByRole('button', { name, exact: true })
    const download = async (action, extension) => {
      const [file] = await Promise.all([page.waitForEvent('download'), action.click()])
      expect(file.suggestedFilename().endsWith('.' + extension)).toBe(true)
      return readFile(await file.path())
    }
    const workbook = async name =>
      XLSX.read(await download(button(name), 'xlsx'), { type: 'buffer', cellNF: true })
    try {
      await use({ button, download, workbook, update, snapshot, restore })
    } finally {
      if (restore.size)
        await update(Object.fromEntries([...restore].map(key => [key, original[key]])))
    }
  }
})

function filledWorkbook(book, values) {
  const sheet = book.Sheets[book.SheetNames[0]]
  const [labels] = XLSX.utils.sheet_to_json(sheet, { header: 1, range: 0 })
  for (const [label, value] of Object.entries(values)) {
    const column = labels.indexOf(label)
    expect(column, label).toBeGreaterThanOrEqual(0)
    const key = XLSX.utils.encode_cell({ r: 1, c: column })
    sheet[key] = { t: 's', v: value, z: '@' }
  }
  return {
    name: '填写完成.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' })
  }
}

test('设置页和三个列表按下载时的常用字段生成相同 CSV，正确转义且不串列', async ({
  page,
  workbench
}) => {
  const { button, update, download } = workbench
  const entities = [
    ['选手', 'players', 'playerFieldDefaults', '服装,尺码'],
    ['机构', 'organizations', 'organizationFieldDefaults', '开票"抬头"'],
    ['项目', 'projects', 'projectFieldDefaults', '场馆&分区']
  ]
  const definitions = fn =>
    Object.fromEntries(
      entities.map(([, , section, label]) => [
        section,
        { fields: [{ name: fn(label), type: 'text' }] }
      ])
    )
  await update(definitions(() => '旧字段'))
  await page.goto('/#/settings')
  await expect(button('选手导入模板')).toBeVisible()
  await update(definitions(label => label))
  const templates = new Map()
  for (const [name, path, , label] of entities) {
    const csv = await download(button(name + '导入模板'), 'csv')
    const matrix = parseCsv(csv.toString('utf8'), { matrix: true }).filter(row => row.some(Boolean))
    expect(matrix).toHaveLength(1)
    expect(matrix[0].filter(h => h.startsWith('自定义·'))).toEqual(['自定义·' + label])
    templates.set(path, csv)
  }
  for (const [, path] of entities) {
    await page.goto('/#/' + path)
    await button('批量导入').click()
    const listButton = page.getByRole('button', { name: /^下载\s*CSV\s*模板$/ })
    expect(await download(listButton, 'csv')).toEqual(templates.get(path))
  }
})

test('按项目导入选手，名单变化拦截整批，复核后可保留同名选手并跳过跨项目行', async ({
  page,
  workbench
}, info) => {
  const { button, update, snapshot } = workbench
  const p = { id: 'import-current', name: '初冬展演', stageNames: ['报到', '联演'] }
  const q = { id: 'import-other', name: '春季比赛', stageNames: ['海选'] }
  const first = { id: 'import-a', name: '原有选手', projectId: p.id, stage: '报到' }
  const next = { id: 'import-b', name: '新增选手', projectId: p.id, stage: '报到' }
  const original = await snapshot()
  await update({
    projects: [...original.projects, p, q],
    players: [...original.players, first],
    playerFieldDefaults: { fields: [{ name: '分区', type: 'select', options: ['北区', '南区'] }] }
  })
  await page.goto('/#/players?project=' + p.id)
  await button('批量导入').click()
  await button('我已填好，去上传').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles({
    name: '名单复核.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      '姓名,所属项目,自定义·分区\n原有选手,,\n新增选手,,\n同名乙,,北区\n同名乙,,南区\n跨项目,春季比赛,'
    )
  })
  await button('预览').click()
  await expect(dialog).toContainText('已选 2 / 5 人')
  await expect(dialog).toContainText('空白项目已补为「初冬展演」')
  await expect(dialog.getByLabel('导入 原有选手')).not.toBeChecked()
  await expect(dialog.getByLabel('导入 新增选手')).toBeChecked()
  await expect(dialog.getByLabel('导入 跨项目')).not.toBeChecked()
  await expect(dialog.getByRole('row').filter({ hasText: '春季比赛' })).toContainText('海选')
  await update({ players: [...original.players, first, next] })
  await button('确认导入').click()
  await expect(dialog).toContainText('请重新预览')
  await expect(dialog).toContainText('名单复核.csv')
  expect((await snapshot()).players.filter(x => x.projectId === p.id)).toHaveLength(2)
  await button('预览').click()
  await expect(dialog).toContainText('已选 1 / 5 人')
  await expect(dialog.getByLabel('导入 新增选手')).not.toBeChecked()
  await page.screenshot({
    path: info.outputPath('player-import-review.png'),
    animations: 'disabled'
  })
  await dialog.getByLabel('筛选导入状态').selectOption('duplicate')
  await dialog.getByLabel('导入 同名乙').check()
  await expect(dialog).toContainText('已选 2 / 5 人')
  await button('确认导入').click()
  await expect(dialog).toContainText('成功导入：2 条')
  const result = (await snapshot()).players
  const selected = result.filter(x => x.name === '同名乙' && x.projectId === p.id)
  expect(selected).toHaveLength(2)
  expect(selected.map(x => x.extraFields[0].value).sort()).toEqual(['北区', '南区'].sort())
  expect(selected.every(x => x.stage === '报到')).toBe(true)
  expect(result.some(x => x.projectId === q.id)).toBe(false)
})

test('合并报名表在他人导入后保留原表并重新检查疑似重复，避免第二次写入', async ({
  page,
  workbench
}) => {
  const { button, update, snapshot } = workbench
  const original = await snapshot()
  const project = { id: 'concurrent-roster', name: '协作展演', stageNames: ['报到'] }
  const player = { id: 'first-import', name: '并发测试选手', projectId: project.id, stage: '报到' }
  await update({ projects: [...original.projects, project] })
  await page.goto('/#/intake?project=' + project.id)
  await page
    .locator('.intake-card input[type=file]')
    .first()
    .setInputFiles({
      name: '协作名单.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('姓名\n并发测试选手')
    })
  const entry = page.getByLabel('导入 ' + player.name)
  await expect(entry).toBeChecked()
  await update({ players: [...original.players, player] })
  await button('导入所选 1 人').click()
  await page.locator('.confirm-dialog .btn-primary').click()
  await expect(page.getByText(/已重新预览/)).toBeVisible()
  await expect(entry).not.toBeChecked()
  await expect(page.locator('.intake-card tbody')).toContainText('疑似重复')
  expect((await snapshot()).players.filter(r => r.projectId === project.id)).toHaveLength(1)
})

test('报名模板读取新选项，预览后配置变化会阻止写入并保留原名单', async ({ page, workbench }) => {
  const { button, update, snapshot, workbook, restore } = workbench
  restore.add('players')
  await update({ playerFieldDefaults: { fields: [{ name: '旧尺码', type: 'text' }] } })
  await page.goto('/#/intake')
  await expect(button('下载空白模板')).toBeVisible()
  const sizes = options => ({
    playerFieldDefaults: { fields: [{ name: '演出尺码', type: 'select', options }] }
  })
  await update(sizes(['S', 'M']))
  const book = await workbook('下载空白模板')
  const sheet = book.Sheets[book.SheetNames[0]]
  expect(sheet.H1.v).toBe('参赛组别')
  expect(sheet.N1.v).toBe('自定义·演出尺码')
  expect(sheet.N2.z).toBe('@')
  expect(sheet.O1).toBeUndefined()
  const person = '模板验收小禾'
  await page
    .locator('.intake-card input[type=file]')
    .first()
    .setInputFiles(filledWorkbook(book, { 姓名: person, '自定义·演出尺码': 'M' }))
  const entry = page.getByLabel('导入 ' + person, { exact: true })
  await expect(entry).toBeChecked()
  await update(sizes(['L', 'XL']))
  await button('导入所选 1 人').click()
  await page.locator('.confirm-dialog .btn-primary').click()
  await expect(page.getByText(/常用字段已更新/).first()).toBeVisible()
  expect((await snapshot()).players.some(row => row.name === person)).toBe(false)
  await expect(entry).toBeVisible()
  await expect(page.locator('.intake-card tbody')).toContainText('演出尺码 · M')
})

test('项目 Excel 模板按最新字段下载，回填后导入保留数字、日期、选项和前导零', async ({
  page,
  workbench
}, info) => {
  const { button, update, snapshot, workbook, restore } = workbench
  restore.add('projects')
  const fields = [
    { name: '座位数', type: 'number' },
    { name: '布展日', type: 'date' },
    { name: '展厅', type: 'select', options: ['A,区', 'B"区'] },
    { name: '场次代码', type: 'text' }
  ]
  await page.goto('/#/projects')
  await button('批量导入').click()
  await expect(button('下载 Excel 模板')).toBeVisible()
  await update({ projectFieldDefaults: { fields } })
  const book = await workbook('下载 Excel 模板')
  await page.screenshot({ path: info.outputPath('templates.png'), animations: 'disabled' })
  const values = ['120', '2028-03-01', 'A,区', '0007']
  const name = '模板验收艺术展'
  const file = filledWorkbook(book, {
    项目名称: name,
    项目类型: '展览活动',
    ...Object.fromEntries(fields.map((f, i) => ['自定义·' + f.name, values[i]]))
  })
  await button('我已填好，去上传').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('input[type=file]').first().setInputFiles(file)
  await button('预览').click()
  await expect(dialog).toContainText('0007')
  await button('确认导入 1 条').click()
  await expect(dialog).toContainText('成功导入')
  const project = (await snapshot()).projects.find(row => row.name === name)
  expect(project.extraFields).toEqual(fields.map((field, i) => ({ ...field, value: values[i] })))
})

test('机构改选项时整批拦截，原文件可重审，用户改回后能完成导入', async ({
  page,
  workbench
}, info) => {
  const { button, update, restore, snapshot, workbook } = workbench
  restore.add('organizations')
  const choices = options => ({
    organizationFieldDefaults: { fields: [{ name: '服务片区', type: 'select', options }] }
  })
  await update(choices(['甲区', '乙区']))
  await page.goto('/#/settings')
  await page.locator('.template-downloads').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('template-settings.png'), animations: 'disabled' })
  const book = await workbook('机构 Excel 模板')
  const org = '模板测试机构'
  const file = filledWorkbook(book, { 机构名称: org, '自定义·服务片区': '甲区' })
  await page.goto('/#/organizations')
  await button('批量导入').click()
  await button('我已填好，去上传').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles(file)
  await button('预览').click()
  await expect(button('确认导入 1 条')).toBeEnabled()
  await update(choices(['丙区']))
  await button('确认导入 1 条').click()
  await expect(dialog).toContainText('常用字段已更新')
  await expect(dialog).toContainText('填写完成.xlsx')
  await button('预览').click()
  await expect(dialog.getByRole('alert')).toContainText('第 2 行「服务片区」')
  await expect(dialog.getByRole('alert')).toContainText('丙区')
  await expect(button('确认导入 1 条')).toBeDisabled()
  expect((await snapshot()).organizations.some(o => o.name === org)).toBe(false)
  await button('上一步').click()
  await update(choices(['甲区', '丙区']))
  await button('预览').click()
  await button('确认导入 1 条').click()
  await expect(dialog).toContainText('成功导入：1 条')
  expect((await snapshot()).organizations.find(o => o.name === org).extraFields).toEqual([
    { name: '服务片区', type: 'select', options: ['甲区', '丙区'], value: '甲区' }
  ])
})

test('从项目下载报名表后在选手列表上传，赛段和选项跟随最新配置，模板不带个人数据', async ({
  page,
  workbench
}) => {
  const { button, update, workbook, snapshot } = workbench
  const original = await snapshot()
  const project = {
    id: 'wb-template-training',
    name: '模板测试项目',
    type: '培训活动',
    stageNames: ['入班', '授课', '结业']
  }
  const existing = {
    id: 'wb-template-person',
    name: '不应导出的人名',
    category: '街头舞蹈',
    projectId: project.id
  }
  await update({
    projects: [...original.projects, project],
    players: [...original.players, existing],
    playerFieldDefaults: { fields: [{ name: '住宿', type: 'boolean' }] }
  })
  await page.goto('/#/intake?project=' + project.id)
  await expect(button('下载空白模板')).toBeVisible()
  const revised = ['登记', '授课', '结业']
  await update({ projects: [...original.projects, { ...project, stageNames: revised }] })
  const book = await workbook('下载空白模板')
  const options = XLSX.utils.sheet_to_json(book.Sheets._workbench_options, { header: 1 }).flat()
  expect(options).toContain('登记')
  expect(options).toContain('街头舞蹈')
  expect(options).toContain('是')
  expect(options).not.toContain('入班')
  expect(JSON.stringify(book.Sheets)).not.toContain(existing.name)
  expect(JSON.stringify(book.Sheets)).not.toContain(project.name)
  const file = filledWorkbook(book, {
    姓名: '报名转选手测试',
    所属项目: project.name,
    类别: '街头舞蹈',
    级别: '八级',
    参赛组别: '甲组',
    赛段: '授课',
    作品名称: '月色',
    指导老师: '张老师',
    '自定义·住宿': '否'
  })
  await page.goto('/#/players')
  await button('批量导入').click()
  await button('我已填好，去上传').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles(file)
  await button('预览').click()
  await button('确认导入').click()
  await expect(dialog).toContainText('成功导入：1 条')
  const player = (await snapshot()).players.find(r => r.name === '报名转选手测试')
  expect(player).toMatchObject({
    projectId: project.id,
    stage: '授课',
    category: '街头舞蹈',
    level: '八级',
    extraFields: expect.arrayContaining([
      { name: '参赛组别', type: 'text', value: '甲组' },
      { name: '住宿', type: 'boolean', value: '否' }
    ]),
    customFields: { workName: '月色', instructor: '张老师' }
  })
})
