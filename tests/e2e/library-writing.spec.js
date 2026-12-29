import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'
import { normalizeLibraries } from '../../src/utils/businessLibraries.js'

test('项目复盘带入看板、撤回不覆盖修改、恢复长文草稿并保存，资料库可自定义写作提纲', async ({
  page,
  request
}, info) => {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + auth.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const before = await snapshot()
  const sample = {
    knowledge: normalizeLibraries({}),
    projects: [
      {
        id: 'winter',
        name: '冬季艺术展演',
        status: '已结束',
        startDate: '2026-12-15',
        endDate: '2026-12-17'
      },
      { id: 'other', name: '未结项活动', status: '进行中' }
    ],
    players: Array.from({ length: 48 }, (_, i) => ({
      id: 'p' + i,
      name: '模拟选手' + i,
      stage: '初赛',
      projectId: 'winter'
    })),
    certificates: Array.from({ length: 36 }, (_, i) => ({
      certNumber: 'S' + i,
      sessionId: 'season',
      projectId: 'winter',
      playerName: '模拟选手' + i
    }))
  }
  const put = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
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
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByLabel(name, { exact: true })
  const shot = file =>
    page.screenshot({ path: info.outputPath(file), animations: 'disabled', fullPage: true })
  const fit = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true)
  try {
    await put(sample)
    await page.goto('/#/reports?project=winter')
    await button('记录复盘').click()
    const summary = button('查看已带入的 3 项')
    await expect(summary).toBeVisible()
    await expect(field('资料标题')).toHaveValue('冬季艺术展演 - 项目复盘')
    await expect(field('执行过程')).toHaveValue(/报名 48 人/)
    await expect(field('实际结果')).toHaveValue(/有效证书 36 份/)
    await button('插入提纲').click()
    await expect(field('经验与改进')).toHaveValue(/下次行动/)
    const text =
      '值得保留的做法\n分时段报到，签到台按机构分组。\n\n下次行动\n提前两天请各机构核对证书信息。'
    await field('经验与改进').fill(text)
    await expect(page.locator('.draft-state')).toContainText('草稿已暂存')
    await shot('review-writing.png')
    await summary.click()
    await field('背景与目标').fill('已手动修正的目标')
    await button('撤回带入').click()
    await expect(field('背景与目标')).toHaveValue('已手动修正的目标')
    await expect(field('执行过程')).toHaveValue('')
    await button('补齐空白项').click()
    await expect(field('执行过程')).toHaveValue(/报名 48 人/)
    await expect(field('背景与目标')).toHaveValue('已手动修正的目标')
    await button('展开写作 经验与改进').click()
    await expect(field('展开编辑 经验与改进')).toHaveValue(text)
    await page.screenshot({ path: info.outputPath('review-focus.png'), animations: 'disabled' })
    const long = text + '\n' + '这是第二段内容。\n'.repeat(380)
    await field('展开编辑 经验与改进').fill(long)
    await button('完成编辑').click()
    await page.reload()
    await button('恢复草稿').click()
    await expect(field('经验与改进')).toHaveValue(long)
    await button('暂存返回').click()
    await button('记录复盘').click()
    await button('恢复草稿').click()
    await expect(field('经验与改进')).toHaveValue(long)
    await page.setViewportSize({ width: 390, height: 844 })
    await fit()
    await button('保存资料').click()
    await expect(page).toHaveURL(/libraries\/records\/r_/)
    const rows = (await snapshot()).knowledge.lib_reviews
    expect(rows).toHaveLength(1)
    expect(rows[0].fields).toMatchObject({ retrospect: long, background: '已手动修正的目标' })
    expect(JSON.stringify(rows)).not.toContain('模拟选手')
    await page.setViewportSize({ width: 1440, height: 1000 })
    await page.goto('/#/libraries/lib_reviews')
    await button('资料库设置').click()
    const last = page.locator('details.writing').last()
    await last.locator('summary').click()
    await field('常用提纲 4').fill('留给下一届的建议\n\n执行人和时间')
    await field('填写提示 4').fill('用一句话记录这次的收获')
    await button('保存设置').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.reload()
    await page.getByRole('link', { name: '新增资料', exact: true }).click()
    await expect(field('经验与改进')).toHaveAttribute('placeholder', '用一句话记录这次的收获')
    await expect(field('选择结项项目').locator('option')).toHaveCount(2)
    await field('选择结项项目').selectOption('winter')
    await expect(summary).toBeVisible()
    await button('插入提纲').click()
    await expect(field('经验与改进')).toHaveValue('留给下一届的建议\n\n执行人和时间')
    await button('移除关联 项目 · 冬季艺术展演').click()
    await expect(field('执行过程')).toHaveValue('')
    await expect(field('资料标题')).toHaveValue('')
    await expect(field('经验与改进')).toHaveValue(/下一届/)
    expect(errors).toEqual([])
  } finally {
    await put(Object.fromEntries(Object.keys(sample).map(key => [key, before[key]])))
  }
})
