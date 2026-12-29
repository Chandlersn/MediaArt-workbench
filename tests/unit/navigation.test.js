import { destinations, initialNavigationMode, NAV_MODE_KEY, navigation, sidebarNavigation } from '../../src/utils/navigation.js'

describe('工作台导航', () => {
  it('starts in common mode on first use, preserving completed onboarding and explicit choices', () => {
    const storage = new Map()
    const read = () => initialNavigationMode({ getItem: key => storage.get(key) ?? null })
    assert.equal(read(), 'common')
    storage.set('workbench_onboarding_done', '1')
    assert.equal(read(), 'all')
    storage.set(NAV_MODE_KEY, 'common')
    assert.equal(read(), 'common')
    storage.delete('workbench_onboarding_done')
    storage.set(NAV_MODE_KEY, 'all')
    assert.equal(read(), 'all')
  })

  it('includes the business libraries alongside players and organizations', () => {
    const common = sidebarNavigation('common')
    const links = common.flatMap(group => group.items)
    assert.deepEqual(links.map(item => item.route), [
      '/', '/projects', '/reports', '/sheets', '/intake', '/events', '/certificates', '/delivery', '/organizations', '/players', '/libraries'
    ])
    assert.ok(links.every(item => destinations.includes(item)))
    assert.deepEqual(common.find(group => group.steps).items.map(item => item.title),
      ['报名与资料', '赛事现场', '证书管理', '证书交付'])
  })

  it('retains only the current extra link and never removes advanced destinations from global search', () => {
    assert.ok(!destinations.some(item => ['/templates', '/print'].includes(item.route)))
    for (const route of ['/archive', '/resources', '/settings']) {
      const active = destinations.find(item => item.route === route)
      assert.ok(active)
      const groups = sidebarNavigation('common', active)
      assert.deepEqual(groups.at(-1).items, [active])
      assert.equal(groups.flatMap(group => group.items).length, 12)
      assert.equal(sidebarNavigation('all', active), navigation)
    }
    assert.equal(sidebarNavigation('common', destinations[0]).flatMap(group => group.items).length, 11)
  })
})
