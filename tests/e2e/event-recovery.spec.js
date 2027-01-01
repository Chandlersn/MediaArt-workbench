import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

const path = '/api/data/events'
const first = { projectId: 'autumn', stage: '国赛' }
const second = { projectId: 'spring', stage: '初赛' }

async function fixture(page, request, body) {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const read = async (url, params) => (await (await request.get(url, { headers, params })).json())
  const backup = (await read('/api/data/export')).data
  const send = async (url, data) => {
    const response = await request.post(url, { headers, data })
    expect(response.status()).toBe(200)
    return response.json()
  }
  const projects = [{ id: 'autumn', name: '秋季书画展演' }, { id: 'spring', name: '春季音乐节' }]
  const people = (scope, count) => Array.from({ length: count }, (_, i) => ({
    ...scope, id: scope.projectId + i, name: '示例选手' + (i + 1), gender: '女', category: '美术',
    level: '三级', orgId: 'star'
  }))
  const a = people(first, 12)
  const b = people(second, 12)
  Object.assign(a[10], { name: '林小满', customFields: {
    workName: '远山', instructor: '刘老师', registrationScope: first
  } })
  const seed = { projects, organizations: [{ id: 'star', name: '青禾艺术' }], players: a.concat(b),
    eventRuns: [], eventEntries: [], certificates: [], certSettings: {} }
  const put = data => send('/api/data/import', { data })
  const state = scope => read(path, scope)
  const plan = async (scope, players) => {
    await send(path, { action: 'plan', ...scope, rosterRevision: (await state(scope)).rosterRevision,
      order: players.map(p => p.id), startsAt: '2026-12-29T14:00', venue: '一号展厅',
      groupMode: 'categoryLevel', slotMinutes: 5, breakEvery: 0, breakMinutes: 0 })
    return state(scope)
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
    await put(seed)
    const { run, entries } = await plan(first, a)
    const ids = [entries[10].id, entries[11].id]
    const here = await send(path, { runId: run.id, revision: run.revision, action: 'attendance', attendance: 'present', ids })
    await send(path, { runId: run.id, revision: here.revision, action: 'scores',
      changes: [{ id: ids[0], score: 9650 }] })
    const link = '/#/events?project=autumn&stage=' + encodeURIComponent(first.stage)
    const linkBoth = async () => {
      Object.assign(a[10], second, { category: '音乐' })
      await put({ players: a.concat(b) })
      return plan(second, [...b, a[10]])
    }
    await body({ state, linkBoth, link, button: name => page.getByRole('button', { name, exact: true }),
      dialog: page.getByRole('dialog', { name: '核对报名' }) })
    expect(errors).toEqual([])
  } finally {
    await put(Object.fromEntries(Object.keys(seed).map(key => [key, backup[key]])))
  }
}

test('跨项目误改后，保留两场的出场号和原成绩，能继续制证', async ({ page, request }, info) => {
  await fixture(page, request, async ({ linkBoth, link, state, button, dialog }) => {
    const other = await linkBoth()
    const original = (await state(first)).entries[10]
    await page.goto(link + '&tab=awards')
    await button('核对 011 号报名').click()
    await expect(dialog).toContainText('初赛 · 013 号')
    await expect(dialog).toContainText('96.50 分')
    await expect(dialog.locator('tr.different th')).toHaveText(['所属项目', '赛段', '艺术类别'])
    await expect(button('确认处理')).toBeDisabled()
    await dialog.getByText('保留两边的报名', { exact: true }).click()
    await page.screenshot({ path: info.outputPath('event-recovery.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 844 })
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button('取消').click()
    expect((await state(first)).entries[10]).toEqual(original)
    await page.setViewportSize({ width: 1440, height: 1000 })
    await button('核对报名（1）').click()
    await dialog.getByText('保留两边的报名', { exact: true }).click()
    await button('确认分开报名').click()
    await expect(dialog).toHaveCount(0)
    await expect(button('生成 1 份证书')).toBeEnabled()
    await button('证书字段').click()
    await expect(page.getByLabel('011 号作品名称')).toHaveValue('远山')
    await expect(page.getByLabel('011 号指导老师')).toHaveValue('刘老师')
    const active = (await state(first)).entries[10]
    expect(active).toEqual({ ...original, changed: false, playerId: active.playerId })
    expect(active.playerId).not.toEqual(original.playerId)
    expect(await state(second)).toEqual(other)
    await button('成绩录入').click()
    await expect(page.getByLabel('011 号成绩')).toHaveValue('96.50')
    await button('排名与晋级').click()
    await expect(page.getByLabel('选择 011 号晋级')).toBeEnabled()
  })
})

test('报名变化待办只列出变更选手，处理后返回看板并保留原成绩', async ({ page, request }) => {
  await fixture(page, request, async ({ state, linkBoth, button, dialog }) => {
    await linkBoth()
    await page.goto('/#/reports?project=autumn')
    await page.locator('.tasks').getByRole('link', { name: '核对名单' }).click()
    await expect(page.locator('.ev-task')).toContainText('剩余 1 人')
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(1)
    await button('核对下一位').click()
    await dialog.getByText('保留两边的报名', { exact: true }).click()
    await button('确认分开报名').click()
    await expect(page.locator('.tasks')).toContainText('已到场待记分')
    await expect(page.locator('.tasks')).not.toContainText('报名信息有变化')
    expect((await state(first)).entries[10].score).toBe(9650)
  })
})

test('撤回误排需要明确确认，不丢失其他记分草稿，另一场已变更时阻止过期操作', async ({ page, request }) => {
  await fixture(page, request, async ({ linkBoth, link, state, button, dialog }) => {
    await linkBoth()
    await page.goto(link + '&tab=scores')
    await page.getByLabel('012 号成绩').fill('85')
    await button('核对 011 号报名').click()
    await expect(dialog).toContainText('当前页面有未保存的内容')
    await dialog.getByText('另一场是误排，撤回误转').click()
    await expect(button('撤回误转并恢复原报名')).toBeDisabled()
    await button('取消').click()
    await expect(page.getByLabel('012 号成绩')).toHaveValue('85')
    await button('保存成绩（1）').click()
    await expect(button('保存成绩（0）')).toBeVisible()
    await button('核对 011 号报名').click()
    await dialog.getByText('另一场是误排，撤回误转').click()
    await expect(button('撤回误转并恢复原报名')).toBeDisabled()
    await dialog.getByRole('checkbox').check()
    await page.route('**/api/data/events', route => route.fulfill({
      status: 409, json: { success: false, message: '报名或关联场次已变化，未保存。请重新核对。' }
    }), { times: 1 })
    await button('撤回误转并恢复原报名').click()
    await expect(dialog).toContainText('关联场次已变化')
    expect((await state(second)).entries).toHaveLength(13)
    await button('重新核对').click()
    await dialog.getByText('另一场是误排，撤回误转').click()
    await expect(dialog.getByRole('checkbox')).not.toBeChecked()
    await dialog.getByRole('checkbox').check()
    await button('撤回误转并恢复原报名').click()
    await expect(page.getByLabel('011 号成绩')).toHaveValue('96.50')
    await expect(page.getByLabel('012 号成绩')).toHaveValue('85.00')
    expect((await state(second)).entries).toHaveLength(12)
  })
})

test('修改已排场选手先提示，可从保存进入原场次核对并采用正确信息', async ({ page, request }) => {
  await fixture(page, request, async ({ state, button, dialog }) => {
    await page.goto('/#/players/autumn10/edit')
    await expect(page.locator('.schedule-note')).toContainText('011 号')
    const grade = page.locator('.form-group').filter({ hasText: '专业等级' }).locator('input')
    await grade.fill('四级')
    await button('保存修改').click()
    await button('返回修改').click()
    expect((await state(first)).entries[10].changed).toBe(false)
    await button('保存修改').click()
    await button('保存并核对').click()
    await expect(dialog.locator('tr.different th')).toHaveText(['专业等级'])
    await dialog.getByText('当前报名正确，更新本场信息').click()
    await expect(dialog).toContainText('重新计算名次')
    await button('确认更新本场').click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.ev-table tbody tr').nth(10)).toContainText('四级')
    expect((await state(first)).entries[10]).toMatchObject({ score: 9650, changed: false, level: '四级' })
  })
})

test('现场各页和输入出场号回车均可核对，其他选手仍可签到，查看关联场次不写入', async ({ page, request }) => {
  await fixture(page, request, async ({ linkBoth, link, state, button, dialog }) => {
    const other = await linkBoth()
    const affected = (await state(first)).entries[10]
    await page.goto(link + '&tab=attendance')
    for (const tab of ['出场编排', '排名与晋级', '现场签到']) {
      await button(tab).click()
      await button('核对 011 号报名').click()
      await expect(dialog).toContainText('初赛 · 013 号')
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
    }
    const search = page.getByLabel('查找签到选手')
    await search.fill('001')
    await search.press('Enter')
    await expect.poll(async () => (await state(first)).entries[0].attendance).toBe('present')
    await search.fill('011')
    await search.press('Enter')
    await expect(dialog).toContainText('96.50 分')
    await dialog.getByRole('link', { name: '查看该场' }).click()
    await expect(page.locator('.ev-controls select').first()).toHaveValue('spring')
    await expect(page.locator('.ev-controls select').last()).toHaveValue('初赛')
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(13)
    await expect(dialog).toHaveCount(0)
    expect((await state(first)).entries[10]).toEqual(affected)
    expect(await state(second)).toEqual(other)
  })
})
