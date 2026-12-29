// The old onboarding flag matters only for installations upgraded from 2.24 or earlier.
export function overviewMode(storage, key, summary, canCreate) {
  const saved = storage.getItem(key)
  if (saved === 'guided' || saved === 'full') return saved
  if (!canCreate || storage.getItem('workbench_onboarding_done') === '1') return 'full'
  return [
    summary.projectCount,
    summary.playerCount,
    summary.organizationCount,
    summary.knowledgeCount
  ].every(n => n === 0)
    ? 'guided'
    : 'full'
}

export const finishedProject = status => ['已结束', '已归档', '已完成'].includes(status)

// Keep the original task target, including the project's stage, batch or issue filters.
const guidance = new Map([
  ['报名信息有变化', '核对名单变化，避免沿用旧的出场安排。'],
  ['补充当前赛段', '先给这些选手选好赛段，才能安排出场。'],
  ['待编排', '确认参赛名单和出场顺序，保存后就能签到。'],
  ['待确认出勤', '按出场顺序记录到场或缺席。'],
  ['已到场待记分', '给已到场的选手录入成绩，再核对排名。'],
  ['缺作品名', '补齐作品名，再核对证书内容。'],
  ['缺收件机构', '先确认这些证书由谁接收。'],
  ['待打包', '按收件机构整理证书，再登记寄送或自取。'],
  ['已打包待交付', '确认寄送或自取方式，登记交付信息。'],
  ['待签收', '核实收件情况后，再登记签收。']
])

// Preselect a stage only if the roster has exactly one current stage.
export function singleStage(participation) {
  const current = participation?.stages.filter(stage => stage.registered > 0)
  return current?.length === 1 ? current[0].name : ''
}

const activities = new Map([
  ['比赛活动', { roster: '参赛名单', venue: '签到与记分', certificate: '获奖证书' }],
  [
    '培训活动',
    {
      roster: '学员名单',
      person: '学员',
      venue: '课堂考勤',
      certificate: '结业证书',
      plan: '准备签到表',
      pending: '待安排签到',
      planHint: '核对学员名单、上课时间和地点，保存编排后就能签到。',
      checkHint: '按姓名或编号查找学员，记录到课或缺席。'
    }
  ],
  [
    '艺术展演',
    {
      roster: '演出名单',
      venue: '排演与签到',
      certificate: '展演证书',
      plan: '安排出场',
      pending: '待安排出场',
      planHint: '按节目顺序调整演员出场时间，保存后可导出出场表。',
      checkHint: '按演出顺序确认演员是否到场，留意缺席的节目。'
    }
  ],
  [
    '展览活动',
    {
      roster: '参展名单',
      person: '参展人',
      venue: '参展签到',
      certificate: '参展证书',
      checkHint: '确认参展人员是否到场。'
    }
  ]
])
export const activityFor = type => activities.get(type)
export const usesScores = type => !activities.has(type) || type === '比赛活动'

export function suggestedTask(tasks, status, type) {
  const finished = finishedProject(status)
  const activity = activityFor(type)
  const available = tasks.filter(
    item =>
      guidance.has(item.name) &&
      (!finished || item.type === '证书' || item.type === '交付') &&
      (item.name !== '已到场待记分' || usesScores(type)) &&
      (item.name !== '待编排' || type !== '展览活动')
  )
  // Fix changed rosters before scheduling. Organizations are optional.
  const item =
    available.find(row => row.type === '赛段' && row.attention) ||
    available.find(row => row.type === '报名') ||
    available.find(row => row.type === '赛段') ||
    available[0]
  if (!item) return null
  if (item.name === '待编排' && activity?.plan)
    return { ...item, name: activity.pending, label: activity.plan, hint: activity.planHint }
  if (item.name === '待确认出勤' && activity?.checkHint)
    return { ...item, label: activity.venue, hint: activity.checkHint }
  if (item.name === '补充当前赛段' && !usesScores(type))
    return { ...item, hint: '在名单中补好每个人当前所在的阶段。' }
  return { ...item, hint: guidance.get(item.name) }
}
