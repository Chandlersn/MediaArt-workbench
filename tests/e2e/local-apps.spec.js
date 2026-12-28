import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

async function signIn(page, request) {
  const auth = await (await request.post('/api/auth/login', {
    data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
  })).json()
  await page.addInitScript(({ user, keys }) => {
    localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
    localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
    localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
    localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    localStorage.setItem('workbench_onboarding_done', '1')
  }, { user: auth, keys: STORAGE_KEYS })
  return { Authorization: 'Bearer ' + auth.access_token }
}

test('首页本机应用指示、复检、指定程序、测试与停用恢复', async ({ page, request }, info) => {
  await signIn(page, request)
  await page.addInitScript(() => {
    let state = { mode: 'auto', available: false, reason: 'absent' }
    window.actions = []
    window.electronAPI = {
      platform: 'win32',
      printPressStatus: async () => state,
      printPressManage: async action => {
        window.actions.push(action)
        if (action === 'test') return { status: state, tested: true }
        if (action === 'choose' && state.mode === 'manual') return { error: 'invalid', status: state }
        if (action === 'disabled') state = { mode: 'disabled', reason: 'disabled', available: false }
        else state = { available: true, version: '1.3.0', exe: 'E:\\设计软件\\批印坊.exe',
          source: action === 'choose' ? 'manual' : 'start', mode: action === 'choose' ? 'manual' : 'auto' }
        return { status: state }
      }
    }
  })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/#/')
  const button = page.locator('.app-indicator')
  await expect(button).toContainText('未找到')
  await button.click()
  const panel = page.getByRole('dialog', { name: /批印坊/ })
  const press = name => panel.getByRole('button', { name, exact: true }).click()
  await press('重新检测')
  await expect(panel).toContainText('开始菜单')
  await press('选择程序')
  await expect(panel).toContainText('手动选择')
  await press('选择程序')
  await expect(panel).toContainText('已保留原配置')
  await press('测试连接')
  await expect(panel).toContainText('连接测试通过')
  await page.screenshot({ path: info.outputPath('indicator.png') })
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(button).toBeFocused()
  await expect(button).toContainText('已检测')
  await page.setViewportSize({ width: 360, height: 720 })
  await page.screenshot({ path: info.outputPath('mobile.png'), animations: 'disabled' })
  await button.click()
  await expect(panel).toBeVisible()
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await press('停用联动')
  await expect(panel).toContainText('已停用')
  await expect(panel.getByRole('button', { name: '测试连接' })).toHaveCount(0)
  await press('恢复自动检测')
  await expect(panel).toContainText('开始菜单')
  await press('关闭')
  expect(await page.evaluate(() => window.actions)).toEqual(['rescan', 'choose', 'choose', 'test', 'disabled', 'auto'])
  expect(errors).toEqual([])
})

test('浏览器提供交接说明，资源中心分页、检索、预览和刷新独立工作', async ({ page, request }, info) => {
  const headers = await signIn(page, request)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/#/')
  await page.locator('.app-indicator').click()
  const dialog = page.getByRole('dialog', { name: /批印坊/ })
  await expect(dialog).toContainText('Windows 桌面版')
  await expect(dialog.getByText('选择程序')).toHaveCount(0)
  await page.keyboard.press('Escape')
  const uploaded = []
  async function upload(i) {
    const res = await request.post('/api/upload', { headers, multipart: {
      scope: 'library', targetPath: 'documents/local-test',
      file: { name: 'sample-' + i + '.txt', mimeType: 'text/plain', buffer: Buffer.from('preview number ' + i) }
    } })
    const body = await res.json()
    expect(body.success).toBe(true)
    uploaded.push('documents/local-test/' + body.path)
  }
  const cards = page.locator('.resource-card')
  const urls = []
  page.on('request', req => { if (req.url().includes('api/list-files')) urls.push(req.url()) })
  try {
    for (let i = 0; i < 23; i++) await upload(i)
    await page.goto('/#/resources')
    await expect(cards).toHaveCount(20)
    expect(urls).toHaveLength(1)
    await page.getByRole('searchbox', { name: '搜索资源' }).fill('local-test')
    await expect(page.locator('.library-summary')).toContainText('匹配 23 个文件')
    await page.locator('.pagination-controls').getByText('2', { exact: true }).click()
    await expect(cards).toHaveCount(3)
    await page.getByRole('tab', { name: /文档资料/ }).click()
    await expect(cards).toHaveCount(20)
    await page.screenshot({ path: info.outputPath('library.png') })
    await page.getByRole('searchbox', { name: '搜索资源' }).fill('sample-12.txt')
    await expect(cards).toHaveCount(1)
    await cards.first().getByText('预览').click()
    await expect(page.locator('.preview-text')).toContainText('preview number 12')
    await page.keyboard.press('Escape')
    await expect(page.locator('.preview-text')).toHaveCount(0)
    await page.getByRole('button', { name: '刷新', exact: true }).click()
    await expect.poll(() => urls.at(-1)).toContain('refresh=1')
    const file = await request.get('/api/get-file?scope=library&path=' + encodeURIComponent(uploaded[12]), { headers })
    expect(await file.text()).toBe('preview number 12')
    expect(errors).toEqual([])
  } finally {
    for (const path of uploaded) {
      await request.delete('/api/delete-file?scope=library&path=' + encodeURIComponent(path), { headers })
    }
  }
})

test('关闭预览中断文件请求，隐藏工作台暂停后台通知，返回后按需恢复', async ({ page, request }) => {
  await signIn(page, request)
  await page.addInitScript(() => {
    window.reads = []
    const original = window.fetch
    window.fetch = (url, options) => {
      if (String(url).includes('/api/notifications/unread-count') || String(url).includes('/api/get-file?')) {
        const index = window.reads.push({ url, aborted: false }) - 1
        return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => {
          window.reads[index].aborted = true
          reject(new DOMException('Aborted', 'AbortError'))
        }, { once: true }))
      }
      return original(url, options)
    }
  })
  await page.route('**/api/list-files?*', route => route.fulfill({ json: {
    success: true, counts: { image: 1 }, total: 1, fileCount: 1, totalBytes: 7, page: 1,
    files: [{ name: 'test.png', size: 7, path: 'images/test.png', type: 'file' }]
  } }))
  await page.goto('/#/resources')
  await page.locator('.resource-card').first().getByText('预览').click()
  const reads = () => page.evaluate(() => window.reads.map(row => row.aborted))
  await expect.poll(reads).toEqual([false, false])
  await page.keyboard.press('Escape')
  await expect.poll(reads).toEqual([false, true])
  const hide = hidden => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
  await hide(true)
  await expect.poll(reads).toEqual([true, true])
  await hide(false)
  await expect.poll(reads).toEqual([true, true, false])
})

async function withLedger(page, request, certificates, run) {
  const headers = await signIn(page, request)
  const { data } = await (await request.get('/api/data/export', { headers })).json()
  const restore = async certificates => {
    const res = await request.post('/api/data/import', { headers, data: { data: { certificates } } })
    expect(res.ok()).toBe(true)
  }
  try {
    await restore(certificates)
    await run()
  } finally { await restore(data.certificates || []) }
}

test('证书管理与交付在动画帧暂停时仍切换正文，空台账不下载统计图', async ({ page, request }) => {
  await withLedger(page, request, [], async () => {
    const charts = []
    page.on('request', req => { if (/\/js\/chart-[^/]+\.js/.test(req.url())) charts.push(req.url()) })
    await page.goto('/?build=upgrade-test#/')
    await expect(page.locator('main h2')).toHaveText('工作概览')
    await page.evaluate(() => { window.requestAnimationFrame = () => 0 })
    for (const name of ['证书管理', '证书交付', '证书管理']) {
      await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name, exact: true }).evaluate(link => link.click())
      await expect(page.locator('main h2')).toHaveText(name)
      await expect(page.locator('.wb-nav-link.active')).toHaveAttribute('title', name)
      expect(new URL(page.url()).searchParams.get('build')).toBe('upgrade-test')
    }
    await expect(page.locator('main')).toContainText('暂无证书')
    expect(charts).toEqual([])
  })
})

test('证书页面文件丢失时保留当前页并提示，重载后直达证书管理', async ({ page, request }) => {
  await signIn(page, request)
  await page.goto('/?build=upgrade-test#/')
  await expect(page.locator('main h2')).toHaveText('工作概览')
  await page.route('**/js/CertificatesView-*.js', route => route.fulfill({ status: 404, body: 'missing' }), { times: 1 })
  await page.getByRole('link', { name: '证书管理', exact: true }).click()
  const notice = page.locator('.wb-route-notice[role="alert"]')
  await expect(notice).toContainText('未能打开「证书管理」')
  await expect(page.locator('main h2')).toHaveText('工作概览')
  await expect(page).toHaveTitle('首页')
  await notice.getByRole('button', { name: '重新加载并打开' }).click()
  await expect(page.locator('main h2')).toHaveText('证书管理')
  await expect(page).toHaveTitle('证书管理')
  await expect(notice).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('#/certificates')
})

test('路由等待有反馈，改点其他入口后迟到的失败不会覆盖新页面', async ({ page, request }) => {
  await signIn(page, request)
  await page.goto('/#/')
  let release
  const gate = new Promise(resolve => { release = resolve })
  await page.route('**/js/CertificatesView-*.js', async route => {
    await gate
    await route.abort()
  })
  try {
    await page.getByRole('link', { name: '证书管理', exact: true }).click()
    await expect(page.locator('.wb-route-pending')).toContainText('正在打开「证书管理」')
    await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '证书交付', exact: true }).click()
    await expect(page.locator('main h2')).toHaveText('证书交付')
    const failure = page.waitForEvent('requestfailed', req => req.url().includes('/js/CertificatesView-'))
    release()
    await failure
    await expect(page.locator('.wb-route-notice')).toHaveCount(0)
    await expect(page.locator('main h2')).toHaveText('证书交付')
  } finally { release() }
})

test('统计图单独加载失败时，可继续打开有数据的证书明细', async ({ page, request }) => {
  const record = { certNumber: 'test-001', playerName: '测试姓名', award: '金奖', sessionId: 'demo' }
  await withLedger(page, request, [record], async () => {
    await page.route('**/js/chart-*.js', route => route.abort())
    await page.goto('/#/certificates')
    await expect(page.getByText('统计图加载失败', { exact: false })).toBeVisible()
    await expect(page.locator('.certificates-page tbody')).toContainText('测试姓名')
    await expect(page.locator('.wb-route-notice')).toHaveCount(0)
  })
})

test('证书页切换主题后图表重绘，折叠统计和重置筛选不修改台账', async ({ page, request }) => {
  const certificates = [
    { sessionId: 'sample', playerName: '甲选手', certNumber: 'STYLE-1', award: '金奖', workName: '春日' },
    { sessionId: 'sample', playerName: '乙选手', certNumber: 'STYLE-2', award: '银奖', missingWorkName: 1 }
  ]
  await withLedger(page, request, certificates, async () => {
    await page.goto('/#/certificates')
    const chart = page.locator('.charts canvas').first()
    await expect(chart).toBeVisible()
    const painted = () => chart.evaluate(canvas => {
      const color = getComputedStyle(canvas).getPropertyValue('--accent').trim()
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
      const [red, green, blue] = color.match(/[a-f0-9]{2}/gi).map(v => parseInt(v, 16))
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === red && data[i + 1] === green && data[i + 2] === blue && data[i + 3] === 255) return true
      }
      return false
    })
    await expect.poll(painted).toBe(true)
    await page.locator('.wb-theme').click()
    await expect.poll(painted).toBe(true)
    await page.getByRole('button', { name: '收起统计图' }).click()
    await expect(chart).not.toBeVisible()
    await page.getByRole('button', { name: '仅缺作品名' }).click()
    await expect(page.locator('.cert-table tbody tr')).toHaveCount(1)
    await page.getByRole('button', { name: '重置筛选' }).click()
    await expect(page.locator('.cert-table tbody tr')).toHaveCount(2)
    await page.getByRole('button', { name: '展开统计图' }).click()
    await expect.poll(painted).toBe(true)
  })
})
