import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import * as XLSX from 'xlsx'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('节目单与现场共用出场表，缺席、后补和分组筛选不改变原号与时间', async ({
  page,
  request
}, info) => {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const load = async path => (await request.get(path, { headers })).json()
  const post = async (path, data) => {
    const response = await request.post(path, { headers, data })
    expect(response.status(), await response.text()).toBe(200)
    return response.json()
  }
  const original = (await load('/api/data/export')).data
  const projectId = 'sheet-program'
  const stage = '专场展演'
  const scope = { projectId, stage }
  const program = [
    ['opening', '苏星遥', '舞蹈', '星河序曲', '黎悦', '暖光渐亮'],
    ['solo', '陈舒', '声乐', '风与麦田', '钟璟', '手持麦'],
    ['piano', '林音', '器乐', '月光前奏曲', '乔岚', '钢琴居中'],
    ['voice', '何知秋', '声乐', '风的来信', '钟璟', '立麦一支'],
    ['dance', '许向晨', '舞蹈', '山海之间', '黎悦', '左侧上场'],
    ['poem', '周南', '朗诵', '一城花开', '沈月白', '追光跟随'],
    ['strings', '林音', '器乐', '雨夜弦歌', '顾青云', '谱架两副']
  ]
  const players = program.map(([id, name, category, workName, instructor, cue], i) => ({
    ...scope,
    id,
    name,
    category,
    level: '青年组',
    orgId: i % 3 === 0 ? 'cloud' : 'arts',
    customFields: {
      registrationScope: scope,
      instructor,
      workName: id === 'strings' ? '' : workName
    },
    extraFields: [
      { name: '参赛组别', type: 'text', value: '公开组' },
      { name: id === 'strings' ? '舞台备注' : '舞台提示', type: 'text', value: cue },
      ...(id === 'strings' ? [{ name: '曲目', type: 'text', value: workName }] : []),
      { name: '节目时长', type: 'text', value: '3:30' },
      { name: '内部地址', type: 'text', value: '不可公开的地址' }
    ],
    phone: '13800000000',
    note: '内部信息'
  }))
  const sample = {
    organizations: [
      { id: 'arts', name: '云山艺术团' },
      { id: 'cloud', name: '星海艺术中心' }
    ],
    projects: [
      { id: projectId, name: '冬日艺术节 · 青春之夜', stageNames: ['预选', stage] },
      { id: 'elsewhere', name: '另一场次' }
    ],
    players: [
      ...players,
      {
        projectId,
        id: 'other-stage',
        stage: '预选',
        name: '跨赛段',
        customFields: { registrationScope: scope, workName: '不能串用' }
      },
      { stage, id: 'other-project', projectId: 'elsewhere', name: '其他项目姓名' }
    ],
    eventRuns: [],
    eventEntries: [],
    finances: []
  }
  const path = '/api/data/events'
  const state = () => load(path + '?' + new URLSearchParams(scope))
  const checkIn = async (attendance, playerIds) => {
    const { run, entries } = await state()
    await post(path, {
      action: 'attendance',
      ...scope,
      runId: run.id,
      revision: run.revision,
      ids: entries.filter(entry => playerIds.includes(entry.playerId)).map(entry => entry.id),
      attendance
    })
  }
  const errors = []
  const writes = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', r => {
    if (r.method() !== 'GET' && /\/api\/data\/(events|save|import)\b/.test(r.url()))
      writes.push(r.url())
  })
  const sheet = page.getByRole('region', { name: '现场节目单' })
  const lines = sheet.locator('tbody tr')
  const button = name => sheet.getByRole('button', { name, exact: true })
  const input = name => sheet.getByLabel(name, { exact: true })
  const tab = name => page.getByRole('button', { name, exact: true })
  const exportRows = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), button('导出 Excel').click()])
    const workbook = XLSX.read(await readFile(await file.path()), { type: 'buffer' })
    return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
      header: 1,
      defval: ''
    })
  }
  try {
    await post('/api/data/import', { data: sample })
    await post(path, {
      action: 'plan',
      ...scope,
      rosterRevision: (await state()).rosterRevision,
      order: players.map(p => p.id),
      startsAt: '2026-12-28T18:00',
      venue: '星海音乐厅',
      groupMode: 'categoryLevel',
      slotMinutes: 4,
      breakEvery: 2,
      breakMinutes: 5
    })
    await checkIn('present', ['opening', 'piano', 'voice'])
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
      { user: auth, keys: STORAGE_KEYS }
    )
    const query = new URLSearchParams({ project: projectId, stage, tab: 'program' })
    await page.setViewportSize({ width: 1540, height: 1080 })
    await page.goto('/#/events?' + query)
    await expect(tab('节目单')).toHaveAttribute('aria-pressed', 'true')
    await expect(lines).toHaveCount(7)
    await expect(lines.last()).toContainText('雨夜弦歌')
    await expect(sheet.getByRole('columnheader')).toHaveText([
      '出场号',
      '预计开始',
      '节目名称',
      '表演者',
      '艺术类别',
      '专业等级',
      '组别',
      '选送机构',
      '指导老师',
      '舞台提示'
    ])
    await expect(sheet.locator('tbody input, tbody textarea, [contenteditable=true]')).toHaveCount(
      0
    )
    await expect(sheet.getByLabel(/节目开场时间|默认节目时长|节目场地/)).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: /添加节目|上移|下移|加入未编排/ })).toHaveCount(
      0
    )
    await expect(input('输出用途').locator('option')).toHaveText([
      '完整节目单',
      '主持人提示单',
      '舞台执行单',
      '观众节目单'
    ])
    await page.evaluate(() => document.fonts.ready.then(() => true))
    await page.screenshot({
      path: info.outputPath('program-sheet.png'),
      fullPage: true,
      animations: 'disabled'
    })

    await checkIn('absent', ['solo'])
    const late = await post('/api/import-players', {
      players: [
        {
          name: '何星',
          project_id: projectId,
          stage,
          category: '器乐',
          level: '青年组',
          workName: '晨光'
        }
      ]
    })
    expect(late.imported).toBe(1)
    const snapshot = await state()
    await page.reload()
    await expect(lines).toHaveCount(6)
    await expect(sheet.locator('tbody')).not.toContainText(/风与麦田|晨光|何星|跨赛段/)
    const [columns, ...rows] = await exportRows()
    expect(columns).toEqual([
      '出场号',
      '节目名称',
      '表演者',
      '艺术类别',
      '专业等级',
      '组别',
      '预计开始',
      '每位时长（分钟）',
      '选送机构',
      '指导老师',
      '舞台提示',
      '项目名称',
      '赛段',
      '场地'
    ])
    expect(rows.map(row => row[0])).toEqual(['001', '003', '004', '005', '006', '007'])
    expect(rows.map(row => row[columns.indexOf('预计开始')])).toEqual(
      ['18:00', '18:13', '18:17', '18:26', '18:30', '18:39'].map(t => '2026-12-28 ' + t)
    )
    expect(rows[1]).toEqual([
      '003',
      '月光前奏曲',
      '林音',
      '器乐',
      '青年组',
      '公开组',
      '2026-12-28 18:13',
      4,
      '云山艺术团',
      '乔岚',
      '钢琴居中',
      sample.projects[0].name,
      stage,
      '星海音乐厅'
    ])
    expect(rows[5].slice(8, 11)).toEqual(['星海艺术中心', '顾青云', '谱架两副'])
    expect(JSON.stringify(rows)).not.toMatch(
      /13800000000|内部信息|不可公开的地址|不能串用|其他项目姓名|风与麦田|晨光/
    )

    await input('节目分组').selectOption({ label: '器乐 · 青年组' })
    await expect(lines).toHaveCount(2)
    await expect(lines.first()).toContainText(/003.*18:13.*月光前奏曲.*林音/s)
    await expect(lines.last()).toContainText(/007.*18:39.*雨夜弦歌.*林音/s)
    await input('输出用途').selectOption({ label: '主持人提示单' })
    const host = await exportRows()
    expect(host).toEqual([
      ['出场号', '预计开始', '节目名称', '表演者', '选送机构', '指导老师', '每位时长（分钟）'],
      ['003', '2026-12-28 18:13', '月光前奏曲', '林音', '云山艺术团', '乔岚', 4],
      ['007', '2026-12-28 18:39', '雨夜弦歌', '林音', '星海艺术中心', '顾青云', 4]
    ])
    await input('输出用途').selectOption({ label: '舞台执行单' })
    const [stageHeaders, ...stageRows] = await exportRows()
    expect(stageHeaders).toEqual([
      '出场号',
      '预计开始',
      '每位时长（分钟）',
      '节目名称',
      '表演者',
      '舞台提示',
      '场地'
    ])
    expect(stageRows.map(row => row[stageHeaders.indexOf('舞台提示')])).toEqual([
      '钢琴居中',
      '谱架两副'
    ])
    await input('输出用途').selectOption({ label: '观众节目单' })
    const audience = await exportRows()
    expect(audience).toEqual([
      ['出场号', '节目名称', '表演者', '选送机构'],
      ['003', '月光前奏曲', '林音', '云山艺术团'],
      ['007', '雨夜弦歌', '林音', '星海艺术中心']
    ])
    await button('交给批印坊').click()
    await expect
      .poll(() => page.evaluate(() => window.sheetReview))
      .toMatchObject({
        kind: 'program',
        columns: audience[0],
        rows: audience.slice(1)
      })

    // An unscheduled round must use the actual planning screen, never a second schedule.
    await page.goto(
      '/#/events?' + new URLSearchParams({ project: projectId, stage: '预选', tab: 'program' })
    )
    await expect(tab('保存编排')).toBeVisible()
    await expect(page.locator('.ev-table')).toContainText('跨赛段')
    await expect(tab('节目单')).toHaveCount(0)
    await expect(sheet).toHaveCount(0)
    await page.goto('/#/sheets?' + query)
    await expect(page).toHaveURL(/#\/events\?/)
    await expect(lines).toHaveCount(6)
    await expect(tab('节目单')).toHaveAttribute('aria-pressed', 'true')
    await tab('出场编排').click()
    await expect(page.locator('.ev-table tbody tr')).toHaveCount(7)
    await expect(page.locator('.ev-table tbody tr').nth(2)).toContainText(/003.*18:13/s)
    await tab('节目单').click()
    await expect(lines).toHaveCount(6)
    expect(await state()).toEqual(snapshot)
    expect(writes).toEqual([])
    await page.setViewportSize({ width: 390, height: 844 })
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBeTruthy()
    await page.setViewportSize({ width: 1540, height: 1080 })
    await page.getByRole('link', { name: '物料清单', exact: true }).click()
    await expect(page.getByLabel('活动项目')).toHaveValue(projectId)
    await page.getByRole('link', { name: '现场节目单', exact: true }).click()
    await expect(lines).toHaveCount(6)

    await page.route('**/api/data/events?*', route =>
      route.fulfill({ status: 403, json: { success: false, message: '无权执行此赛事操作' } })
    )
    await page.reload()
    await expect(
      page.getByRole('alert').filter({ hasText: '无权执行此赛事操作' }).first()
    ).toBeVisible()
    await expect(button('导出 Excel')).toHaveCount(0)
    await expect(lines).toHaveCount(0)
    expect(errors).toEqual([])
  } finally {
    await post('/api/data/import', {
      data: Object.fromEntries(Object.keys(sample).map(k => [k, original[k]]))
    })
  }
})
