import { projectDays } from './costInputs.js'
import { amount, cents } from './costs.js'

// A saved automatic quantity is the comparison baseline, never a fallback for a
// missing source. Carry forward only the values the operator entered manually.
export function mealDraft(previous) {
  const detail = previous?.costDetail
  const old = detail?.estimate?.kind === 'meal' ? detail.estimate : null
  const manualStaff = old?.staffBasis === 'manual'
  const manualDays = old?.daysBasis === 'manual'
  return {
    staffBasis: manualStaff ? 'manual' : 'payroll',
    staff: manualStaff ? old.staff : '',
    daysBasis: manualDays ? 'manual' : 'project',
    days: manualDays ? old.days : '',
    meals: old?.meals ?? 2,
    unit: old ? detail.unit : ''
  }
}

function payrollStaff(records, projectId) {
  const people = new Set()
  let count = 0
  let missing = 0
  let multiple = 0
  for (const row of records) {
    if (!projectId || row.projectId !== projectId) continue
    const d = row.costDetail
    if (d?.kind !== '工资' || !['待核对', '待付款', '已付款'].includes(d.status)) continue
    count++
    if (typeof d.personId !== 'string' || !d.personId.trim()) missing++
    else people.add(d.personId)
    if (d.qty !== 1) multiple++
  }
  const issues = []
  if (!count) issues.push('本项目暂无工资明细')
  if (missing) issues.push(missing + ' 笔工资缺少人员编号')
  if (multiple) issues.push(multiple + ' 笔工资数量不等于 1')
  if (issues.length) return { staff: '', error: issues.join('，') + '，请核对后手填工作人数。' }
  return { staff: people.size, hint: count + ' 笔工资按人员编号去重，共 ' + people.size + ' 人。' }
}

export function resolveMeal(draft, records, project) {
  const payroll = draft.staffBasis === 'payroll' ? payrollStaff(records, project?.id) : null
  const staff = payroll ? payroll.staff : draft.staff
  const days = draft.daysBasis === 'project' ? (projectDays(project) ?? '') : draft.days
  const { meals, unit } = draft
  let error = ''
  if (
    !['payroll', 'manual'].includes(draft.staffBasis) ||
    !['project', 'manual'].includes(draft.daysBasis)
  )
    error = '请选择工作人数和用餐天数的来源。'
  else if (payroll?.error) error = payroll.error
  else if (!Number.isInteger(staff) || staff < 1 || staff > 100000)
    error = '工作人数须为 1 至 100000 的整数。'
  else if (draft.daysBasis === 'project' && !days) error = '请核对项目起止日期，或手填用餐天数。'
  else if (!Number.isInteger(days) || days < 1) error = '用餐天数须为正整数。'
  else if (!Number.isInteger(meals) || meals < 1) error = '每日餐次须为正整数。'
  else if (days * meals > 100000) error = '每人用餐总次数不能超过 100000。'
  else if (typeof unit !== 'number' || !(cents(unit) > 0))
    error = '请填写大于零的每餐单价，最多两位小数。'
  else if (!amount({ qty: staff, times: days * meals, unit, extra: 0 }))
    error = '工作餐金额超出单笔测算上限，请核对人数和餐标。'
  return { staff, days, meals, unit, error, hint: payroll?.hint || '' }
}
