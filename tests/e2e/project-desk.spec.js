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
    await run({ save })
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
