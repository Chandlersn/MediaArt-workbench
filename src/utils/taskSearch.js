import { destinations } from './navigation.js'

const pages = new Map(destinations.map(page => [page.route, page]))
const costs = '/finance/costs'
const events = ['projects', 'players', 'organizations']
const finance = ['finances', 'projects']

// Keep every target read-only on arrival. Opening an entry never submits a form.
const tasks = [
  [
    '报销 报账 费用报销 报销单 工资 工资单 工资表 发工资 薪资 劳务费',
    costs,
    finance,
    '报销单和工资单'
  ],
  [
    '成本 成本核算 核算 算成本 结算 预算 测算 成本测算 付款 待付款',
    costs,
    finance,
    '查看项目成本和付款进度'
  ],
  ['人才库 人才 费用库 商户库 报价 人才与费用库', costs, finance, '打开「人才与费用库」'],
  [
    '财务 财务管理 收支 收入 支出 流水 收支流水 记账 账本 对账',
    '/finance',
    ['finances'],
    '查看收支流水'
  ],
  [
    '导入名单 名单导入 导入报名 导入报名表 导入选手 批量导入选手 合并报名表 报名表 导入excel excel导入',
    '/intake?tab=registration',
    ['players', 'players:edit'],
    '合并报名表 · Excel / CSV'
  ],
  [
    '收资料 整理资料 整理文件 上传选手资料',
    '/intake?tab=files',
    ['players', 'players:edit', 'resources:edit'],
    '整理选手资料'
  ],
  [
    '催收 催交 机构催收 缺件 缺资料 核对资料 查缺件',
    '/intake?tab=reminders',
    ['players', 'organizations'],
    '机构催收 · 核对缺件'
  ],
  ['编排 出场 出场顺序 排场次 出场编排 排赛程', '/events', events, '出场编排', 'plan'],
  ['节目 节目单 现场节目单 节目编排 演出顺序 节目表 主持单 主持人提示单 观众节目单 舞台执行单', '/events?tab=program', events, '按已保存的现场编排生成节目单'],
  ['物料 物料表 物料清单 活动物料 物料导入 采购清单 备货核对表 领用核对表 活动表格', '/sheets', [], '复用清单、导入物料和汇总数量'],
  ['签到 签到表 检录 报到 现场签到', '/events', events, '现场签到', 'attendance'],
  ['打分 评分 记分 录分 成绩 成绩录入 录入成绩', '/events', events, '成绩录入', 'scores'],
  ['排名 晋级 排名与晋级', '/events', events, '排名与晋级', 'results'],
  ['评奖 评奖与制证 奖项 获奖名单', '/events', events, '评奖与制证', 'awards'],
  [
    '编号 编号规则 证书编号 证书编号规则 设置编号 流水号',
    '/certificates?numbering=1',
    ['projects', 'projects:edit'],
    '选样式、预览并设置证书编号'
  ],
  [
    '制证 做证书 生成证书 打印证书 证书打印 批印坊',
    '/certificates',
    ['projects'],
    '核对证书并交给批印坊'
  ],
  [
    '发证 发证书 领证 颁发证书 证书发放 邮寄 寄送 签收 自取',
    '/delivery',
    ['projects'],
    '按批次核对交付和签收'
  ],
  [
    '找文件 找附件 查文件 查附件 归档文件 查归档',
    '/archive',
    ['resources'],
    '按分类浏览和搜索文件'
  ],
  [
    '助手整理 助手归档 智能归档 批量收录 整理资料库',
    '/libraries',
    ['knowledge', 'knowledge:edit'],
    '复制助手指令，核对资料并归档'
  ],
  ['找素材 素材 素材库', '/resources', ['resources'], '查找可复用的素材'],
  [
    '复盘 项目复盘 记录复盘',
    '/reports',
    ['projects', 'knowledge', 'knowledge:edit'],
    '项目结项后可在页底记录复盘'
  ],
  ['复盘 项目复盘 查复盘 历史复盘', '/libraries', ['knowledge'], '搜索已保存的复盘记录']
].map(([words, route, permissions, sub, tab]) => ({
  words: new Set(words.split(' ')),
  route,
  permissions,
  sub,
  tab
}))

export function taskLinks(text, can, workspaceProject = '', current = {}) {
  const phrase = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[?？]+$/, '')
    .replace(/^(帮我|我想要|我想|我要|怎么|如何)/, '')
    .replace(/(在哪里|在哪儿|在哪|怎么做)$/, '')
  if (!phrase) return []
  const links = []
  // Only a stage explicitly chosen for this project can select an event tab.
  const scope = ['/events', '/intake'].includes(current.path) ? current.query || {} : {}
  const project = workspaceProject || (typeof scope.project === 'string' ? scope.project : '')
  const stage =
    project && scope.project === project && typeof scope.stage === 'string' ? scope.stage : ''
  for (const { words, route, permissions, sub, tab } of tasks) {
    if (
      !words.has(phrase) ||
      !permissions.every(key => {
        const [module, action = 'view'] = key.split(':')
        return can(module, action)
      })
    )
      continue
    const [path, query] = route.split('?')
    const page = path === costs ? { title: '成本与结算', icon: 'finance' } : pages.get(path)
    if (!page) continue
    const params = new URLSearchParams(query)
    if (project && ['/events', '/intake', '/reports', '/sheets', '/finance', costs].includes(path)) {
      params.set('project', project)
      if (stage && (path === '/events' || path === '/intake')) params.set('stage', stage)
      if (stage && tab) params.set('tab', tab)
    }
    if (project && ['/delivery', '/certificates'].includes(path)) params.set('projectId', project)
    links.push({
      ...page,
      route: params.size ? path + '?' + params : path,
      section: '功能入口',
      sub: tab && !stage ? '选择赛段 → ' + sub : sub
    })
  }
  return links
}
