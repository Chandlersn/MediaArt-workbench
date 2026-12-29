import { test, expect } from '@playwright/test'
import { STORAGE_KEYS } from '../../src/utils/auth-constants.js'

test('新建时可按活动套用阶段和选填项，导入报名沿用第一阶段，切换保留手动修改', async ({
  page,
  request
}, info) => {
  const user = await (
    await request.post('/api/auth/login', {
      data: { username: 'browser-admin', password: 'Browser-test-only-2026!' }
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + user.access_token }
  const snapshot = async () =>
    (await (await request.get('/api/data/export', { headers })).json()).data
  const original = await snapshot()
  const save = async data => {
    const res = await request.post('/api/data/import', { headers, data: { data } })
    expect(res.status(), await res.text()).toBe(200)
  }
  await page.addInitScript(
    ({ user, keys }) => {
      localStorage.setItem(keys.ACCESS_TOKEN, user.access_token)
      localStorage.setItem(keys.REFRESH_TOKEN, user.refresh_token)
      localStorage.setItem(keys.USER_INFO, JSON.stringify(user.user))
      localStorage.setItem(keys.TOKEN_EXPIRES, String(Date.now() + user.expires_in * 1000))
    },
    { user, keys: STORAGE_KEYS }
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const button = name => page.getByRole('button', { name, exact: true })
  const input = name => page.getByLabel(name, { exact: true })
  const type = page.getByRole('combobox', { name: '类型', exact: true })
  const stages = page.getByRole('region', { name: '赛事阶段' })
  const picker = page.getByRole('region', { name: '按场景新建' })
  const defaults = { fields: [{ name: '授课老师', type: 'select', options: ['周老师'] }] }
  const faults = []
  page.on('pageerror', error => faults.push(error.message))
  try {
    await save({ projectFieldDefaults: defaults })
    await page.route(
      '**/api/data/load?sections=*projectFieldDefaults*',
      route => route.abort('failed'),
      { times: 1 }
    )
    await page.goto('/#/projects/new?next=intake')
    await button('开展培训').click()
    await input('项目名称 *').fill('春季少儿舞蹈班')
    await button('重新加载').click()
    await expect(button('开展培训')).toHaveAttribute('aria-pressed', 'true')
    await expect(type).toContainText('培训活动')
    await expect(picker).toContainText('授课老师、培训地点、总课时')
    await page.screenshot({ path: info.outputPath('project-scenes.png'), animations: 'disabled' })
    await button('填写选填项').click()
    await expect(input('授课老师')).toBeFocused()
    await input('授课老师').click()
    await page.getByRole('option', { name: '周老师' }).click()
    await input('总课时').fill('16')
    await button('创建并导入报名').click()
    await expect(input('默认赛段')).toHaveValue('入班')
    const saved = await snapshot()
    const training = saved.projects.find(row => row.name === '春季少儿舞蹈班')
    expect(training.type).toBe('培训活动')
    expect(training.stageNames).toEqual(['入班', '授课', '结业'])
    expect(training.extraFields.map(row => row.value)).toEqual(['周老师', '', '16'])
    expect(saved.projectFieldDefaults).toEqual(defaults)
    expect(saved.config.stages).toEqual(original.config.stages)
    await page.goto('/#/projects/' + training.id + '/edit')
    await expect(input('总课时')).toHaveValue('16')
    await expect(picker).toHaveCount(0)
    await type.click()
    await page.getByRole('option', { name: '比赛活动' }).click()
    await expect(stages).toContainText('结业')
    await expect(input('总课时')).toHaveValue('16')

    await page.goto('/#/projects/new')
    await button('组织演出').click()
    await button('填写选填项').click()
    await input('演出场地').fill('小剧场')
    await button('配置阶段').click()
    await button('清空草稿').click()
    await input('新阶段名称').fill('校内选拔')
    await button('应用到项目').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await button('举办展览').click()
    await expect(stages).toContainText('校内选拔')
    await expect(input('演出场地')).toHaveValue('小剧场')
    await expect(input('彩排日期')).toHaveCount(0)
    await expect(input('策展人')).toBeVisible()
    await button('取消套用').click()
    await expect(type).toContainText('展览活动')
    await expect(stages).toContainText('校内选拔')
    await expect(input('策展人')).toHaveCount(0)
    await expect(input('演出场地')).toHaveValue('小剧场')
    await expect(input('授课老师')).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    await button('举办比赛').click()
    await expect(picker).toContainText('保留手动设置的阶段')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(faults).toEqual([])
  } finally {
    await save({ projects: original.projects, projectFieldDefaults: original.projectFieldDefaults })
  }
})
