import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function withSample({ page, request }, data, run) {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const backup = (await (await request.get('/api/data/export', { headers })).json()).data
  const sample = { organizations: [], finances: [], certificates: [], certSettings: {}, eventRuns: [], eventEntries: [],
    deliveries: [], config: { stageMaterials: {} }, materialTypes: [], ...data }
  const save = async values => {
    const response = await request.post('/api/data/import', { headers, data: { data: values } })
    if (!response.ok()) throw new Error((await response.json()).message)
  }
  await page.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
  }, { user: auth, keys: STORAGE_KEYS })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  try {
    await save(sample)
    await run({ save, headers })
    expect(errors).toEqual([])
  } finally {
    await save(Object.fromEntries(Object.keys(sample).map(k => [k, backup[k]])))
  }
}

test('项目待办直达赛段、缺件和本项目交付，保留选择并阻止旧响应覆盖', async ({ page, request }, info) => {
  const projects = [{ id: 'spring', name: '春季艺术节', status: '筹备中' },
    { id: 'winter', name: '冬季青少年艺术展演', status: '进行中' }]
  const certificates = projects.map((p, i) => ({ projectId: p.id, certNumber: 'A' + i, playerName: '测试' + i,
    sessionId: 's', orgName: '青禾', workName: '晨光', award: '金奖' }))
  const sample = {
    projects, certificates, certSettings: { sessionMeta: { s: { name: '年终展演 · 首批' } } },
    players: Array.from({ length: 12 }, (_, i) => ({
      projectId: 'winter', id: 'winter' + i, name: '样例' + i, stage: i < 9 ? '初赛' : '决赛', orgId: i ? 'org' : ''
    })),
    organizations: [{ id: 'org', name: '青禾' }], materialTypes: [{ id: 'photo', name: '照片' }],
    config: { stageMaterials: { 初赛: ['照片'] } }
  }
  await withSample({ page, request }, sample, async () => {
    const desk = page.locator('.project-desk')
    const selector = desk.getByLabel('当前办赛项目')
    const button = name => desk.getByRole('button', { name, exact: true })
    const task = name => desk.locator('.task').filter({ hasText: name })
    const home = async () => {
      await page.goto('/#/')
      await expect(selector).toHaveValue('winter')
    }
    let scans = 0
    page.on('request', req => { if (req.url().includes('/material-check?')) scans++ })
    await home()
    await expect(desk).toContainText('资料未核对')
    expect(scans).toBe(0)
    await page.screenshot({ path: info.outputPath('desk.png'), animations: 'disabled' })
    await button('报名与成绩预检').click()
    await expect(desk.locator('.risk-check .summary')).toContainText('12 人报名')
    await expect(desk.locator('.risk-check .summary')).toContainText('已到场待记分 0 人次')
    expect(scans).toBe(0)
    await task('未分配机构').click()
    await expect(page.locator('.players-page .wb-count')).toHaveText('1')
    await page.locator('.player-name a').click()
    await page.getByRole('button', { name: '返回列表', exact: true }).click()
    await expect(page.locator('.players-page .wb-count')).toHaveText('1')
    await expect(page.locator('.task-nav')).toContainText('返回项目待办')
    await home()
    await button('赛段').click()
    await task('初赛').click()
    await expect(page).toHaveURL(/events.*project=winter.*tab=plan/)
    await expect(page.locator('select').filter({ hasText: '冬季青少年艺术展演' }).first()).toHaveValue('winter')
    await home()
    await button('交付').click()
    await task('待打包').click()
    await expect(page.locator('.dl-scope')).toContainText('仅当前项目 · 冬季青少年艺术展演')
    await expect(page.locator('.dl-stats b').first()).toHaveText('1')
    await page.getByText('查看完整批次').click()
    await expect(page.locator('.dl-stats b').first()).toHaveText('2')
    await home()
    await button('核对资料').click()
    await expect(task('缺少资料')).toContainText('9 人')
    await expect(task('未配置资料要求')).toContainText('3 人')
    await task('缺少资料').click()
    await expect(page.getByLabel('筛选催收项目')).toHaveValue('winter')
    await expect(page.getByLabel('筛选催收赛段')).toHaveValue('初赛')
    await home()
    let release
    const delay = new Promise(resolve => { release = resolve })
    await page.route('**/material-check?*', async route => {
      const response = await route.fetch()
      await delay
      await route.fulfill({ response })
    })
    const started = page.waitForRequest('**/material-check?*')
    await button('核对资料').click()
    await started
    await selector.selectOption('spring')
    await expect(selector).toHaveValue('spring')
    const finished = page.waitForResponse('**/material-check?*')
    release()
    await finished
    await expect(desk).not.toContainText('缺少资料')
    await page.locator('.daily').getByText('合并报名表').click()
    await expect(page.getByLabel('默认项目')).toHaveValue('spring')
    await page.goto('/#/')
    await expect(selector).toHaveValue('spring')
    await page.goto('/#/?project=gone')
    await expect(desk.getByRole('alert')).toContainText('不可用')
    await expect(desk.locator('.task')).toHaveCount(0)
    await selector.selectOption('winter')
    await expect(selector).toHaveValue('winter')
    await page.locator('.wb-theme').click()
    await page.setViewportSize({ width: 390, height: 840 })
    await page.screenshot({ path: info.outputPath('desk-mobile.png'), animations: 'disabled' })
    expect(await desk.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  })
})

test('重复报名逐组对比，查看选手后回到原项目，切换项目收起对比', async ({ page, request }) => {
  const projects = [{ id: 'art', name: '夏季展演', status: '进行中' }, { id: 'other', name: '秋季展演' }]
  const organizations = [{ id: 'org', name: '青禾' }]
  const players = ['方晨', '方辰', '叶茜', '叶茜', '林青', '林青', '其他项目'].map((name, i) => ({
    id: 'dup' + i, name, projectId: i === 6 ? 'other' : 'art', stage: '初赛', orgId: 'org',
    idCard: i < 2 || i === 6 ? 'PRIVATE-ONE' : i < 4 ? '' : 'PRIVATE-TWO'
  }))
  await withSample({ page, request }, { projects, players, organizations }, async () => {
    const button = name => page.getByRole('button', { name, exact: true })
    await page.goto('/#/')
    await button('报名与成绩预检').click()
    const details = page.waitForResponse(r => r.url().includes('project-risks?') && r.url().includes('view=duplicates'))
    await button('对比重复报名').click()
    expect(JSON.stringify(await (await details).json())).not.toMatch(/PRIVATE-|其他项目/)
    const groups = page.locator('.duplicate-review .duplicate-group')
    await expect(groups).toHaveCount(3)
    await expect(groups.locator('a')).toHaveCount(6)
    await groups.getByRole('link', { name: '方晨' }).click()
    await button('返回重复报名').click()
    await expect(groups).toHaveCount(3)
    await page.getByLabel('当前办赛项目').selectOption('other')
    await expect(groups).toHaveCount(0)
    await expect(page).not.toHaveURL(/duplicatePage/)
  })
})

test('待编排从新场次到追加选手，原出场号不变', async ({ page, request }) => {
  const projectId = 'show'
  const projects = [{ id: projectId, name: '春季器乐展演' }]
  const players = ['张宁', '季飞'].map((name, i) => ({ id: 's' + i, name, projectId, stage: '初赛' }))
  await withSample({ page, request }, { projects, players }, async ({ save }) => {
    const button = name => page.getByRole('button', { name, exact: true })
    const task = name => page.locator('.project-desk .task').filter({ hasText: name })
    await page.goto('/#/?project=show')
    await task('待编排').click()
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(2)
    await page.getByLabel('场地', { exact: true }).fill('音乐厅')
    await button('保存编排').click()
    await button('确认保存').click()
    await expect(task('待确认出勤')).toContainText('2 人次')
    await save({ players: [...players, { ...players[0], name: '程澄', id: 's2' }] })
    await page.locator('.project-desk').getByRole('button', { name: '刷新' }).click()
    await expect(task('待编排')).toContainText('1 人')
    await task('待编排').click()
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(1)
    await expect(page.locator('.ev-table tbody tr')).toContainText('程澄')
    await button('追加 1 人').click()
    await button('确认追加').click()
    await button('确认保存').click()
    await expect(task('待确认出勤')).toContainText('3 人次')
    await task('待确认出勤').click()
    const last = page.locator('.ev-table tbody tr').last()
    await expect(last).toContainText('003')
    await expect(last).toContainText('程澄')
  })
})

test('待签到切到待记分，保留未提交修改，最后一人保存后返回原分类', async ({ page, request }) => {
  const projectId = 'live', stage = '初赛'
  const projects = [{ id: projectId, name: '夏季展演' }, { id: 'other', name: '另一场' }]
  const players = ['方晨', '李珊', '林青', '黄心', '张晴', '其他项目'].map((name, i) => ({
    id: 'live' + i, name, stage, projectId: i === 5 ? 'other' : projectId
  }))
  await withSample({ page, request }, { projects, players }, async ({ headers }) => {
    const path = '/api/data/events'
    const state = async () => (await request.get(path, { headers, params: { projectId, stage } })).json()
    const send = async data => {
      const response = await request.post(path, { headers, data })
      expect(response.status()).toBe(200)
      return response.json()
    }
    const plan = await send({ action: 'plan', projectId, stage, rosterRevision: (await state()).rosterRevision,
      order: players.slice(0, 5).map(p => p.id), startsAt: '2027-01-01T09:30', venue: '剧场',
      groupMode: 'all', slotMinutes: 3, breakEvery: 0, breakMinutes: 0 })
    const ids = (await state()).entries.map(e => e.id)
    const { revision } = await send({ ...plan, action: 'attendance', attendance: 'present', ids: ids.slice(0, 3) })
    await send({ runId: plan.runId, revision, action: 'scores', changes: [{ id: ids[0], score: 0 }] })
    const button = name => page.getByRole('button', { name, exact: true })
    const task = name => page.locator('.project-desk .task').filter({ hasText: name })
    await page.goto('/#/?project=live')
    await button('赛段').click()
    await task('待确认出勤').click()
    await expect(page.getByLabel('筛选签到状态')).toHaveValue('pending')
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(2)
    await button('签到').first().click()
    await expect(page.locator('.ev-task')).toContainText('剩余 1 人')
    await page.route('**/project-tasks?*', route => route.fulfill({
      json: { success: true, projectId: 'other', report: { certificates: { batches: [] } } }
    }), { times: 1 })
    await button('处理下一项').click()
    await expect(page.getByText(/暂时无法核对项目进度/)).toBeVisible()
    await expect(page.getByLabel('筛选签到状态')).toHaveValue('pending')
    await button('处理下一项').click()
    await expect(page.locator('.ev-task')).toContainText('剩余 3 人')
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(3)
    const score = n => page.getByLabel('00' + n + ' 号成绩')
    await expect(score(1)).toHaveCount(0)
    await score(2).fill('99.5')
    await button('处理下一项').click()
    await expect(page.locator('.confirm-dialog')).toContainText('成绩尚未保存')
    await page.keyboard.press('Escape')
    await expect(score(2)).toHaveValue('99.5')
    await button('保存成绩（1）').click()
    await expect(page.locator('.ev-task')).toContainText('剩余 2 人')
    await score(3).fill('0')
    await score(4).fill('98.25')
    await button('保存成绩（2）').click()
    await expect(button('赛段')).toHaveAttribute('aria-pressed', 'true')
    await expect(task('待确认出勤')).toContainText('1 人次')
    await expect(task('已到场待记分')).toHaveCount(0)
    expect((await state()).entries.map(e => e.score)).toEqual([0, 9950, 0, 9825, null])
  })
})

test('同批次不同项目只处理本项目待交付机构，登记清零后回看板', async ({ page, request }) => {
  const projects = [{ id: 'stage', name: '夏季展演' }, { id: 'other', name: '秋季展演' }]
  const certificates = ['青禾', '青禾', '艺星', '飞鸟', '青禾'].map((orgName, i) => ({
    projectId: i === 4 ? 'other' : 'stage', certNumber: 'ART-' + i, orgName,
    sessionId: 'shared', playerName: '测试' + i, workName: '飞鸟', award: '金奖',
    packed: i === 1 || i === 3 ? '未打包' : '已打包'
  }))
  await withSample({ page, request }, { projects, players: [], certificates }, async () => {
    const button = name => page.getByRole('button', { name, exact: true })
    const table = page.locator('.dl-table tbody')
    const summary = page.locator('.dl-task')
    await page.goto('/#/reports?project=stage')
    await page.locator('.tasks').getByRole('link', { name: '打包', exact: true }).click()
    await expect(page.getByLabel('打包筛选')).toHaveValue('waiting')
    await expect(table).toContainText(/ART-(1|3)/)
    await button('处理下一项').click()
    await expect(page.getByLabel('打包筛选')).toHaveValue('ready')
    await expect(summary).toContainText('剩余 2 份，涉及 2 家机构')
    await expect(page.locator('.dl-groups button')).toHaveCount(2)
    await expect(table.locator('tr')).toHaveCount(1)
    await expect(table).toContainText(/ART-(0|2)/)
    const first = await table.locator('a').innerText()
    await button('下一个机构').click()
    await expect(table).not.toContainText(first)
    for (let i = 2; i > 0; i--) {
      await expect(summary).toContainText('剩余 ' + i + ' 份')
      await expect(table).toContainText(/ART-(0|2)/)
      await button('登记交付 · 1 份').click()
      await page.getByLabel('快递公司').fill('邮政')
      await page.getByLabel('运单号').fill('TEST' + i)
      await button('核对交付').click()
      await button('确认交付').click()
    }
    await expect(page.locator('.tasks')).toContainText('待签收')
    await expect(page.locator('.tasks')).not.toContainText('已打包待交付')
    await expect(page.locator('.tasks')).toContainText('待打包')
    await expect(page.getByLabel('选择项目', { exact: true })).toHaveValue('stage')
    await page.locator('.tasks').getByRole('link', { name: '签收记录' }).click()
    for (let i = 2; i > 0; i--) {
      await expect(page.locator('.dl-record')).toHaveCount(i)
      await button('登记签收').first().click()
      await button('确认签收').click()
    }
    await expect(page.locator('.tasks')).toContainText('待打包')
    await expect(page.locator('.tasks')).not.toContainText('待签收')
  })
})

test('补录证书待办后回到项目，批次失效时不会显示其他批次的记录', async ({ page, request }) => {
  const projects = [{ id: 'art', name: '迎新画展' }]
  const certificates = ['one', 'two'].map((sessionId, i) => ({
    sessionId, certNumber: 'W' + i, playerName: '选手' + i, projectId: 'art', orgName: '青禾',
    workName: '', missingWorkName: 1, award: '金奖'
  }))
  await withSample({ page, request }, { projects, players: [], certificates }, async () => {
    await page.goto('/#/?project=art')
    await page.locator('.project-desk .task[href*="sessionId=one"]').filter({ hasText: '缺作品名' }).click()
    await page.getByRole('button', { name: '填写选手0的作品名称' }).click()
    const input = page.getByLabel('选手0的作品名称', { exact: true })
    await input.fill('沐光')
    await input.press('Enter')
    await expect(page.locator('.project-desk .task').filter({ hasText: '缺作品名' })).toHaveCount(1)
    await page.goto('/#/certificates?projectId=art&sessionId=missing&reportIssue=work&origin=desk')
    await expect(page.locator('.certificates-page .empty-state')).toContainText('未能打开待办指定的证书批次')
    await expect(page.locator('.quick-value')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '证书交付', exact: true })).toBeDisabled()
  })
})

test('万人名单真实页面检索并记录冷加载与热查询延迟', async ({ page, request }) => {
  const projects = [{ id: 'large', name: '万人展演' }]
  const name = i => '测试选手' + String(i).padStart(5, '0')
  const players = Array.from({ length: 10000 }, (_, i) => ({
    id: 'p' + i, name: name(i), projectId: 'large', stage: '初赛'
  }))
  await withSample({ page, request }, { projects, players }, async () => {
    await page.goto('/#/players')
    await page.waitForFunction(() => document.querySelector('.players-page .wb-count')?.textContent === '10000')
    const cold = await page.evaluate(() => Math.round(performance.now()))
    const durations = []
    for (let i = 0; i < 30; i++) {
      const query = name((i * 353 + 19) % 10000)
      const ms = await page.evaluate(async query => {
        const input = document.querySelector('.players-page .search-input')
        const start = performance.now()
        input.value = query
        input.dispatchEvent(new Event('input', { bubbles: true }))
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        while (document.querySelector('.player-name a')?.textContent !== query) {
          if (performance.now() - start > 5000) throw new Error('检索超时')
          await frame()
        }
        await frame()
        return performance.now() - start
      }, query)
      durations.push(Math.round(ms))
      await expect(page.locator('.players-page .wb-count')).toHaveText('1')
    }
    durations.sort((a, b) => a - b)
    console.log('10k Edge / Chromium (ms)', { cold, count: durations.length, median: (durations[14] + durations[15]) / 2,
      p95: durations[28], max: durations[29] })
  })
})

test('精简名单避免误删隐藏选手，未展示的备注有变化时整组退出', async ({ page, request }) => {
  const players = [{ id: 'p1', name: '李珊', note: '仅在详情显示' }, { id: 'p2', name: '周林' }]
  await withSample({ page, request }, { projects: [], players }, async ({ save }) => {
    const roster = page.waitForResponse(response => response.url().endsWith('&view=roster'))
    await page.goto('/#/players')
    const result = await (await roster).json()
    expect(JSON.stringify(result)).not.toContain('仅在详情显示')
    await page.getByRole('checkbox', { name: '选择 李珊' }).check()
    const search = page.getByRole('textbox', { name: '搜索选手' })
    await search.fill('周')
    const remove = page.getByRole('button', { name: '批量删除', exact: true })
    await expect(remove).toBeDisabled()
    await expect(page.locator('.batch-actions')).toContainText('1 项在筛选范围外')
    await search.clear()
    await page.getByRole('checkbox', { name: '选择 周林' }).check()
    await save({ players: [{ ...players[0], note: '更新备注' }, players[1]] })
    const removeAndWait = async status => {
      const saved = page.waitForResponse(response => response.url().endsWith('/api/data/save'))
      await remove.click()
      await page.locator('.confirm-dialog .btn-danger').click()
      const response = await saved
      expect(response.status()).toBe(status)
      expect(Object.keys(response.request().postDataJSON())).toEqual(['_playerDelete'])
    }
    await removeAndWait(409)
    await expect(remove).not.toBeVisible()
    await expect(page.locator('.players-page .wb-count')).toHaveText('2')
    await page.getByRole('checkbox', { name: '选择 周林' }).check()
    await removeAndWait(200)
    await expect(page.locator('.players-page .wb-count')).toHaveText('1')
    await expect(page.locator('.player-name')).toHaveText('李珊')
  })
})

test('连续记分跨页保存后聚焦下一人，末行保存后回到遗漏的第一人', async ({ page, request }) => {
  const scope = { projectId: 'keys', stage: '决赛' }
  const projects = [{ id: scope.projectId, name: '新年音乐会' }]
  const players = Array.from({ length: 32 }, (_, i) => ({ ...scope, id: 'k' + i, name: '演奏者' + i }))
  await withSample({ page, request }, { projects, players }, async ({ headers }) => {
    const path = '/api/data/events'
    const state = async () => (await request.get(path, { headers, params: scope })).json()
    const plan = await (await request.post(path, { headers, data: {
      action: 'plan', ...scope, rosterRevision: (await state()).rosterRevision, order: players.map(p => p.id),
      venue: '音乐厅', startsAt: '2027-01-01T10:00', groupMode: 'all', slotMinutes: 3, breakEvery: 0, breakMinutes: 0
    }})).json()
    const ids = (await state()).entries.map(e => e.id)
    const here = await request.post(path, { headers, data: { ...plan, action: 'attendance', attendance: 'present', ids } })
    expect(here.status()).toBe(200)
    await page.goto('/#/reports?project=keys')
    await page.locator('.tasks').getByRole('link', { name: '成绩录入' }).click()
    const score = number => page.getByLabel(number + ' 号成绩')
    await score('030').fill('88')
    await score('030').press('Enter')
    await expect(score('031')).toBeFocused()
    await score('031').fill('89')
    await score('031').press('Control+Enter')
    await expect(page.locator('.ev-task')).toContainText('剩余 30 人')
    await expect(score('032')).toBeFocused()
    await score('032').fill('90')
    await score('032').press('Control+Enter')
    await expect(score('001')).toBeFocused()
    expect((await state()).entries.slice(-3).map(e => e.score)).toEqual([8800, 8900, 9000])
  })
})

test('扫码打包清零后停在当前机构，手动切换后继续并可撤回', async ({ page, request }) => {
  const projects = [{ id: 'scan', name: '新年音乐会' }]
  const certificates = ['青禾艺术', '艺星画室'].map((orgName, i) => ({
    projectId: 'scan', sessionId: 'shared', orgName, playerName: '演奏者' + i, certNumber: 'M-' + i,
    award: '金奖', workName: '初春', packed: '未打包'
  }))
  await withSample({ page, request }, { projects, players: [], certificates }, async () => {
    await page.goto('/#/?project=scan')
    await page.locator('.project-desk .task').filter({ hasText: '待打包' }).click()
    const button = name => page.getByRole('button', { name, exact: true })
    const field = page.getByLabel('证书号', { exact: true })
    const scan = async () => {
      await field.fill(await page.locator('.dl-table tbody a').innerText())
      await field.press('Enter')
    }
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.locator('.dl-task')).toContainText('剩余 2 份')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await scan()
    await expect(page.locator('.dl-task')).toContainText('剩余 1 份')
    await expect(page.locator('.dl-layout')).toContainText('请切换到下一个机构')
    await expect(field).toHaveCount(0)
    await button('下一个机构').click()
    await expect(field).toBeFocused()
    await scan()
    await expect(page.locator('.dl-task')).toContainText('本批次的待打包证书已处理完毕')
    await button('撤回上次打包').click()
    await expect(page.locator('.dl-task')).toContainText('剩余 1 份')
    await scan()
    await expect(page.locator('.dl-task')).toContainText('本批次的待打包证书已处理完毕')
    await button('处理下一项').click()
    await expect(page.locator('.dl-task')).toContainText('待交付 · 剩余 2 份')
    await expect(field).toHaveCount(0)
  })
})
