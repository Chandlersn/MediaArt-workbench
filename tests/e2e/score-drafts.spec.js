import { test, expect } from '@playwright/test'
import { STORAGE_KEYS, SCORE_DRAFT_PREFIX } from '../../src/utils/auth-constants.js'

test('双窗口签到和记分、草稿恢复、同人冲突与制证影响复核', async ({ page, request, context }, info) => {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const send = async (url, data) => {
    const response = await request.post(url, { headers, data })
    expect(response.status()).toBe(200)
    return response.json()
  }
  const saved = (await (await request.get('/api/data/export', { headers })).json()).data
  const path = '/api/data/events'
  const scope = { projectId: 'drafts', stage: '决赛' }
  const state = async () => (await request.get(path, { headers, params: scope })).json()
  const link = '/#/events?project=drafts&stage=' + encodeURIComponent(scope.stage)
  const sample = {
    projects: [{ id: 'drafts', name: '记分测试' }],
    players: ['丁一', '李二', '陈三'].map((name, i) => ({ id: 'p' + i, ...scope, name })),
    eventEntries: [], eventRuns: [], certificates: [], certSettings: {}
  }
  await context.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
  }, { user: auth, keys: STORAGE_KEYS })
  const other = await context.newPage()
  const errors = []
  for (const tab of [page, other]) tab.on('pageerror', e => errors.push(e.message))
  page.on('dialog', dialog => dialog.accept())
  const button = (name, tab = page) => tab.getByRole('button', { name, exact: true })
  const first = page.getByLabel('001 号成绩')
  const second = page.getByLabel('002 号成绩')
  try {
    await send('/api/data/import', { data: sample })
    const plan = await send(path, { ...scope, action: 'plan', rosterRevision: (await state()).rosterRevision,
      order: sample.players.map(p => p.id), venue: '一号厅', startsAt: '2027-01-01T09:00',
      groupMode: 'all', slotMinutes: 2, breakEvery: 0, breakMinutes: 0 })
    const ids = (await state()).entries.map(e => e.id)
    await send(path, { ...plan, action: 'attendance', ids: ids.slice(0, 2), attendance: 'present' })
    await page.goto(link)
    await button('成绩录入').click()
    await first.fill('98')
    await second.fill('0')
    await page.reload()
    await expect(first).toBeDisabled()
    await button('恢复成绩草稿').click()
    await expect(first).toHaveValue('98')
    await expect(second).toHaveValue('0')
    expect((await state()).entries[0].score).toBeNull()
    await other.goto(link)
    await button('签到', other).click()
    await expect(button('撤销签到', other)).toHaveCount(3)
    await button('保存成绩（2）').click()
    await expect(page.getByLabel('003 号成绩')).toBeEnabled()
    await expect(first).toHaveValue('98.00')
    await expect(second).toHaveValue('0.00')

    await first.fill('95')
    await second.fill('92')
    await button('成绩录入', other).click()
    await other.getByLabel('001 号成绩').fill('91')
    await button('保存成绩（1）', other).click()
    await expect(button('保存成绩（0）', other)).toBeVisible()
    await button('保存成绩（2）').click()
    const conflict = page.getByRole('table', { name: '成绩冲突核对' })
    await expect(conflict).toContainText('91.00')
    await expect(conflict).toContainText('98.00')
    await expect(button('保存成绩（2）')).toBeDisabled()
    await expect(second).toHaveValue('92')
    expect((await state()).entries[1].score).toBe(0)
    await button('使用我的草稿').click()
    await button('保存成绩（2）').click()
    await expect(button('保存成绩（0）')).toBeVisible()
    expect((await state()).entries.map(r => r.score)).toEqual([9500, 9200, null])
    expect(await page.evaluate(prefix => Object.keys(sessionStorage).some(k => k.startsWith(prefix)), SCORE_DRAFT_PREFIX)).toBe(false)

    const { run } = await state()
    const args = { runId: run.id, revision: run.revision }
    const awards = '/api/data/event-awards'
    const { previewVersion } = await send(awards, { ...args, action: 'preview' })
    await send(awards, { ...args, action: 'issue', previewVersion })
    await second.fill('99')
    await button('保存成绩（1）').click()
    const dialog = page.getByRole('dialog', { name: '核对改分对证书的影响' })
    await expect(dialog.locator('tbody tr')).toHaveCount(2)
    await page.screenshot({ path: info.outputPath('score-impact.png'), animations: 'disabled' })
    await button('返回修改').click()
    expect((await state()).entries[1].score).toBe(9200)
    await button('保存成绩（1）').click()
    await button('确认影响并保存成绩').click()
    await expect(second).toHaveValue('99.00')
    expect((await state()).entries[1].score).toBe(9900)
    await page.goto('/#/audit-logs')
    await page.getByRole('combobox', { name: '筛选类型' }).click()
    await page.getByRole('option', { name: '更正成绩' }).click()
    await expect(page.locator('.audit-logs-view tbody')).toContainText('002 号 92.00 → 99.00')
    expect(errors).toEqual([])
  } finally {
    await other.close()
    await send('/api/data/import', { data: Object.fromEntries(Object.keys(sample).map(key => [key, saved[key]])) })
  }
})
