import { taskLinks } from '../../src/utils/taskSearch.js'

const all = () => true
const first = (text, project, current) => taskLinks(text, all, project, current)[0]
const parse = item => new URL(item.route, 'https://example.test')

describe('按工作任务查找入口', () => {
  it('接受常用叫法，保留原有记录关键词，不根据任意子串生成入口', () => {
    for (const [phrase, path] of [
      ['我要报销', '/finance/costs'],
      ['工资', '/finance/costs'],
      ['成本核算', '/finance/costs'],
      ['怎么导入 ＥＸＣＥＬ ？', '/intake?tab=registration'],
      ['核对资料', '/intake?tab=reminders'],
      ['整理资料', '/intake?tab=files'],
      ['打分', '/events'],
      ['现场节目单', '/events?tab=program'],
      ['主持人提示单', '/events?tab=program'],
      ['活动表格', '/sheets'],
      ['备货核对表', '/sheets'],
      ['签到在哪儿？', '/events'],
      ['发证', '/delivery'],
      ['打印证书', '/certificates'],
      ['证书编号', '/certificates?numbering=1'],
      ['找文件', '/archive'],
      ['记账', '/finance']
    ])
      assert.equal(first(phrase).route, path)
    for (const term of ['同号', '林签到', '选手工资表导出记录', '报名表.xlsx', '  ', '项目看板'])
      assert.deepEqual(taskLinks(term, all), [])
  })
  it('按模块和操作限定任务，复盘入口解释结项条件', () => {
    const viewer = (module, action) => module !== 'finances' && action === 'view'
    for (const term of ['导入名单', '整理资料', '工资', '报销', '记录复盘', '编号规则'])
      assert.deepEqual(taskLinks(term, viewer), [])
    assert.deepEqual(
      taskLinks('签到', m => m !== 'organizations'),
      []
    )
    assert.deepEqual(
      taskLinks('成本核算', m => m !== 'projects'),
      []
    )
    assert.deepEqual(
      taskLinks('复盘', viewer).map(r => r.route),
      ['/libraries']
    )
    assert.deepEqual(
      taskLinks('复盘', all).map(r => r.route),
      ['/reports', '/libraries']
    )
    assert.match(first('复盘').sub, /结项后/)
  })
  it('在选定项目内办事，避免将财务或证书操作参数传给新页面', () => {
    const project = 'p1+ 赛&1'
    for (const term of ['导入名单', '报销', '复盘', '打分', '记账']) {
      const { searchParams } = parse(first(term, project))
      assert.equal(searchParams.get('project'), project)
      assert.equal(searchParams.has('create'), false)
    }
    assert.equal(parse(first('发证', project)).searchParams.get('projectId'), project)
    assert.equal(first('找文件', project).route, '/archive')
    assert.equal(first('导入名单').route, '/intake?tab=registration')
  })
  it('仅接收明示的项目和赛段，并按实际场次打开签到、成绩和晋级页签', () => {
    const current = { path: '/intake', query: { project: 'p', stage: '总决赛 A', tab: 'files' } }
    for (const [term, tab] of [
      ['节目单', 'program'],
      ['签到', 'attendance'],
      ['打分', 'scores'],
      ['晋级', 'results'],
      ['评奖', 'awards']
    ]) {
      const { searchParams } = parse(first(term, '', current))
      assert.deepEqual(Object.fromEntries(searchParams), { project: 'p', stage: '总决赛 A', tab })
    }
    assert.equal(first('签到', 'other', current).route, '/events?project=other')
    assert.equal(
      first('打分', '', { path: '/events', query: { stage: '总决赛 A' } }).route,
      '/events'
    )
    assert.equal(first('打分', '', { ...current, path: '/unrelated' }).route, '/events')
    assert.match(first('签到', 'p').sub, /选择赛段/)
  })
})
