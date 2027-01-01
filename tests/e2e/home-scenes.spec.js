import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('切换项目后建议、常用操作与实际阶段同步，非比赛项目无需打分', async ({
  page,
  request
}, info) => {
  const auth = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  await page.addInitScript(
    ({ auth, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, auth.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, auth.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(auth.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + auth.expires_in * 1000))
      localStorage.setItem('workbench_home_mode:' + (auth.user.id || auth.user.username), 'guided')
    },
    { auth, keys: STORAGE_KEYS }
  )
  const projects = [
    { id: 'class', name: '青少年艺术研习班', type: '培训活动' },
    { id: 'show', name: '新年音乐会', type: '艺术展演' },
    { id: 'gallery', name: '绘画作品展', type: '展览活动' },
    { id: 'match', name: '春季大赛', type: '比赛活动' },
    { id: 'ended', name: '往届培训', type: '培训活动', status: '已结束' }
  ]
  const stages = {
    class: { name: '周末班', scheduled: 8, pending: 2, present: 6, unscored: 6 },
    show: { name: '第二次联排', unscheduled: 8 },
    gallery: { name: '作品收集', unscheduled: 8 },
    match: { name: '自由组', scheduled: 8, present: 8, unscored: 8 },
    ended: { name: '周末班', scheduled: 8, present: 8, unscored: 8 }
  }
  await page.route('**/api/data/dashboard', route =>
    route.fulfill({
      json: { success: true, data: { projectCount: projects.length } }
    })
  )
  await page.route('**/api/data/project-tasks?*', route => {
    const projectId = new URL(route.request().url()).searchParams.get('projectId')
    const stage = { ...stages[projectId], registered: 8 }
    const report = {
      certificates: { active: 0, batches: [] },
      participation: { ...stage, stages: [stage] }
    }
    return route.fulfill({ json: { success: true, projects, projectId, report, canImport: true } })
  })
  await page.goto('/#/?project=class')
  const selector = page.getByLabel('当前办赛项目')
  const next = page.locator('.next-step')
  const shortcuts = page.locator('#quick-actions')
  const quick = name => shortcuts.getByRole('link', { name, exact: true })
  const target = (path, id, tab, task) =>
    '#/' + path + '?project=' + id + '&stage=' + encodeURIComponent(stages[id].name) + '&tab=' + tab +
    (task ? '&task=' + task + '&origin=desk' : '')
  await expect(next).toContainText('培训活动')
  await expect(next.locator('a')).toHaveAttribute('href', target('events', 'class', 'attendance', 'pending'))
  await expect(quick('学员名单')).toHaveAttribute('href', '#/players?project=class')
  await expect(quick('结业证书')).toHaveAttribute('href', '#/certificates?projectId=class')
  await expect(shortcuts).not.toContainText('记分')
  await page.screenshot({ path: info.outputPath('home-training.png'), animations: 'disabled' })
  await selector.selectOption('show')
  await expect(next).toContainText('安排出场')
  await expect(next.locator('a')).toHaveAttribute('href', target('events', 'show', 'plan', 'unscheduled'))
  await expect(quick('排演与签到')).toHaveAttribute(
    'href',
    '#/events?stage=' + encodeURIComponent(stages.show.name) + '&project=show'
  )
  await selector.selectOption('gallery')
  await expect(next).toContainText('核对参展资料')
  await expect(next.locator('a')).toHaveAttribute('href', target('intake', 'gallery', 'reminders'))
  await selector.selectOption('match')
  await expect(next).toContainText('成绩录入')
  await expect(next.locator('a')).toHaveAttribute('href', target('events', 'match', 'scores', 'unscored'))
  await selector.selectOption('ended')
  await expect(next).toContainText('项目已结束')
  await expect(shortcuts).not.toContainText('课堂考勤')
  await expect(shortcuts).not.toContainText('导入报名表')
  await expect(quick('核算成本与报销')).toHaveAttribute('href', '#/finance/costs?project=ended')
})
