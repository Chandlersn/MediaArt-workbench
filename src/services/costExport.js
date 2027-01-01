import { utils, writeFile } from 'xlsx'
import { summarize, today, cash, byPerson } from '../utils/costs.js'
import { estimateCells, estimateColumns, exportFactors } from '../utils/costEstimates.js'

export function costWorkbook(records, projects, project, scope = '') {
  const book = utils.book_new()
  function sheet(title, data, widths) {
    const ws = utils.aoa_to_sheet(data)
    ws['!cols'] = widths.map(wch => ({ wch }))
    if (title !== '项目核算' && data.length > 1) ws['!autofilter'] = { ref: ws['!ref'] }
    utils.book_append_sheet(book, ws, title)
  }
  const { groups, total } = summarize(records)
  const balance = total.income - total.due - total.paid
  const budget = project?.budget
  if (!scope)
    sheet(
      '项目核算',
      [
        [project?.name || '全部项目', '金额单位（元）'],
        [
          '项目预算',
          budget ?? '—',
          '预算余量',
          budget == null ? '—' : (Math.round(budget * 100) - total.due - total.paid) / 100
        ],
        ['收支结余', (total.income - total.paid) / 100, '扣除未付后', balance / 100],
        ['未付包含待核对与待付款。测算不计入支出。'],
        ['费用分类', '收入', '测算', '未付', '已付', '测算减已付及未付'],
        ...[...groups, total].map(g => [
          g.name,
          g.income / 100,
          g.plan / 100,
          g.due / 100,
          g.paid / 100,
          (g.plan - g.paid - g.due) / 100
        ])
      ],
      [36, 18, 18, 18, 18, 24]
    )
  for (const kind of ['测算', '报销', '工资']) {
    const withSources = kind === '测算' && records.some(r => r.costDetail?.estimate)
    const data = [
      [
        '项目',
        '阶段',
        '登记日期',
        '分类',
        '摘要',
        '人员 / 岗位',
        '商户',
        '数量',
        '次数',
        '单价',
        '加班费',
        '金额',
        '状态',
        '付款日期',
        '凭证索引',
        '明细编号',
        '来源测算编号',
        '消费日期',
        '分摊序号',
        '备注',
        '数量来源',
        '次数来源',
        '人员识别标签',
        '计费单位',
        ...(withSources ? estimateColumns : [])
      ]
    ]
    for (const row of records) {
      const d = row.costDetail
      if (d?.kind !== kind) continue
      const name = projects.get(row.projectId) || ''
      const factors = exportFactors(d)
      data.push([
        name,
        d.stage,
        d.submitted || row.date,
        row.category,
        row.title,
        d.person,
        d.vendor,
        factors.qty,
        factors.times,
        d.unit,
        d.extra,
        row.amount,
        d.status,
        cash(row) ? row.date : '',
        d.receipt,
        row.id,
        d.planId,
        d.occurred || '',
        d.planId ? d.part || 1 : '',
        d.memo || '',
        d.qtyBasis || '',
        d.timesBasis || '',
        d.personLabel || '',
        factors.label,
        ...(withSources ? estimateCells(row) : [])
      ])
    }
    if (!scope || data.length > 1)
      sheet(
        kind + '明细',
        data,
        [
          24, 16, 15, 18, 30, 18, 20, 10, 10, 12, 12, 16, 12, 15, 28, 40, 40, 15, 12, 36, 18, 16,
          18, 12, ...(withSources ? [38, 44, 18, 22, 28] : [])
        ]
      )
  }
  const people = byPerson(records)
  if (!scope || people.length)
    sheet(
      '按人结算',
      [
        ['项目', '人员', '类型', '待核对', '待付款', '已付款'],
        ...people.map(g => [
          projects.get(g.project),
          g.person,
          g.kind,
          g.review / 100,
          g.due / 100,
          g.paid / 100
        ])
      ],
      [28, 20, 12, 16, 16, 16]
    )
  if (!scope)
    sheet(
      '收支流水',
      [
        ['项目', '日期', '类型', '分类', '摘要', '金额', '来源', '明细编号'],
        ...records
          .filter(cash)
          .map(r => [
            projects.get(r.projectId) || '',
            r.date,
            r.type,
            r.category,
            r.title,
            r.amount,
            r.costDetail?.kind || '直接记账',
            r.id
          ])
      ],
      [26, 16, 12, 20, 30, 16, 16, 40]
    )
  return book
}

export function exportCosts(records, projects, project, scope = '') {
  writeFile(
    costWorkbook(records, projects, project, scope),
    (scope || '项目核算') + '_' + today() + '.xlsx'
  )
}
