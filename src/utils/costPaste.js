import { amount, blank, cents, chargeUnitName, today } from './costs.js'
import { chargeUnits } from './costCatalog.js'

const order = {
  测算: ['category', 'title', 'unit', 'qty', 'times', 'person', 'memo', 'chargeUnit'],
  报销: ['person', 'category', 'title', 'unit', 'vendor', 'occurred', 'receipt', 'memo'],
  工资: [
    'person',
    'unit',
    'extra',
    'times',
    'qty',
    'title',
    'category',
    'receipt',
    'memo',
    'chargeUnit'
  ]
}
const aliases = {
  person: '人员 姓名 报销人 申请人 领取人 收款人 员工 员工姓名 岗位 人员/岗位',
  category: '分类 费用分类 报销分类 类别 费用类别 费用类型 科目',
  title: '摘要 费用摘要 事项 用途 费用名称 明细 费用明细 事由 费用项目 报销事由 商品及费用明细',
  unit: '单价 日薪 时薪 日工资 基本工资 基础工资 工资标准 实报金额 报销金额',
  chargeUnit: '计费单位 计价单位 计薪单位 单价单位',
  qty: '数量 人数 计薪人数 件数',
  times: '次数 天数 工作天数 计薪天数 出勤天数 日数 工日 工时 小时数 晚数 场数 天/晚/次',
  extra: '加班费 加班 加班费总额',
  vendor: '商户 平台 商户名称 商户/平台 供应商',
  occurred: '消费日期 发生日期 费用日期 日期',
  receipt: '凭证 凭证编号 凭证号 发票号 发票号码 凭证索引 凭证编号/存放位置',
  stage: '阶段 赛事阶段 赛段 项目阶段',
  memo: '备注 说明 附注',
  value: '金额 工资',
  total: '小计 合计 总计 总金额 总额 应发工资 实发工资'
}
const headings = new Map(
  Object.entries(aliases).flatMap(([field, words]) => words.split(' ').map(word => [word, field]))
)
const label = field => aliases[field].split(' ')[0]
const impliedUnits = new Map([
  ...'日薪 日工资 天数 工作天数 计薪天数 出勤天数 日数 工日'.split(' ').map(key => [key, '天']),
  ...'时薪 工时 小时数'.split(' ').map(key => [key, '小时']),
  ['晚数', '晚'],
  ['场数', '场']
])
export const pasteOrder = kind =>
  order[kind].map(field => (kind === '报销' && field === 'unit' ? '金额' : label(field)))

// Excel and WPS quote cells containing tabs, line breaks or escaped double quotes.
function readRows(text) {
  if (text.length > 250000) throw new Error('粘贴内容过长，请分批处理')
  const rows = []
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  let cells = [],
    value = '',
    quoted = false,
    closed = false
  for (let i = 0; i <= source.length; i++) {
    const ch = source[i] ?? '\n'
    if (quoted) {
      if (ch !== '"') value += ch
      else if (source[i + 1] === '"') {
        value += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (ch === '\t' || ch === '\n') {
      cells.push(value.trim())
      value = ''
      closed = false
      if (ch === '\n') {
        if (cells.some(Boolean)) rows.push({ index: rows.length + 1, cells })
        else rows.push(null)
        cells = []
      }
    } else if (closed && ch.trim()) throw new Error('引号结束后仍有文字，请检查单元格')
    else if (!value && ch === '"') quoted = true
    else value += ch
  }
  if (quoted) throw new Error('引号未闭合，请重新复制完整单元格')
  return rows.filter(Boolean)
}

function layout(first, kind) {
  const labels = first.map(s => s.normalize('NFKC').replace(/\s+|\(元\)|[¥]/g, ''))
  const keys = labels.map(s => {
    if (kind === '报销' && ['实报金额', '报销金额'].includes(s)) return 'total'
    return headings.get(s)
  })
  const header =
    (keys.filter(Boolean).length > 1 || (kind === '工资' && keys.includes('person'))) &&
    !first.some(value => /^[¥￥\d]/.test(value))
  if (!header) return { fields: order[kind], header, ignored: [] }
  const hasUnit = keys.includes('unit')
  const namedPost = kind !== '报销' && keys.filter(k => k === 'person').length > 1
  const fields = keys.map((key, i) => {
    if (namedPost && labels[i] === '岗位') return 'title'
    if (key === 'value') return hasUnit ? 'total' : 'unit'
    if (['total', 'stage', 'qty', 'times', 'extra'].includes(key) || order[kind].includes(key))
      return key
  })
  const known = fields.filter(Boolean)
  if (new Set(known).size !== known.length) throw new Error('多个表头对应同一字段，请只保留一列')
  if (
    kind === '报销' &&
    hasUnit &&
    !fields.includes('total') &&
    keys.some(key => ['qty', 'times', 'extra'].includes(key))
  ) {
    throw new Error('报销按实报金额登记。含数量、次数或加班费时，请粘贴合计金额列')
  }
  const ignored = first.flatMap((s, i) => (!fields[i] ? [s || `第 ${i + 1} 列`] : []))
  const units = new Set(labels.map(key => impliedUnits.get(key)).filter(Boolean))
  if (kind !== '报销' && units.size > 1) throw new Error('表头中的单价与次数计费单位不一致')
  const basis = kind === '报销' ? undefined : units.values().next().value
  return { fields, header, ignored, basis, baseAmount: keys.includes('value') && !hasUnit }
}

function currency(s) {
  const value = s.normalize('NFKC').replace(/^¥\s*/, '').replace(/元$/, '').trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) return NaN
  return cents(value.replaceAll(',', '')) / 100
}

function dateValue(s) {
  const parts = s.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/)
  if (!parts) return ''
  const iso = parts
    .slice(1)
    .map(n => n.padStart(2, '0'))
    .join('-')
  const date = new Date(iso)
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === iso && iso <= today()
    ? iso
    : ''
}

const lengths = {
  category: 80,
  title: 300,
  person: 80,
  vendor: 120,
  receipt: 300,
  memo: 500,
  stage: 50
}
function readLine({ cells }, kind, { fields, header, baseAmount, basis }) {
  if (cells.slice(fields.length).some(Boolean))
    throw new Error('列数超出范围，请核对表头或默认列顺序')
  const line = blank(kind)
  if (basis) line.chargeUnit = basis
  let expected
  cells.forEach((s, i) => {
    const key = fields[i]
    if (!s || !key) return
    if (/^[=+@]|^-\D/.test(s.normalize('NFKC'))) throw new Error('请将公式转换为值后粘贴')
    if (key === 'total' || key === 'unit' || key === 'extra') {
      const n = currency(s)
      if (!Number.isFinite(n)) throw new Error(`${label(key)}须为非负金额，最多两位小数`)
      if (key === 'total') expected = n
      else line[key] = n
    } else if (key === 'chargeUnit') {
      const value = s.normalize('NFKC').replace(/^(?:按|每|元\/)/, '')
      if (!chargeUnits.includes(value)) throw new Error(`计费单位请填写${chargeUnits.join('、')}`)
      if (basis && value !== basis)
        throw new Error(`计费单位与表头不一致，请核对是否按${basis}计价`)
      line.chargeUnit = value
    } else if (key === 'times' || key === 'qty') {
      if (
        !/^\d+(?:\.\d{1,2})?$/.test(s) ||
        Number(s) <= 0 ||
        Number(s) > 100000 ||
        (key === 'qty' && !Number.isInteger(Number(s)))
      )
        throw new Error('请核对数量和次数')
      line[key] = Number(s)
    } else if (key === 'occurred') {
      line.occurred = dateValue(s)
      if (!line.occurred) throw new Error('消费日期无效或晚于今天')
    } else {
      if (s.length > lengths[key]) throw new Error(`${label(key)}超过 ${lengths[key]} 字`)
      line[key] = s
    }
  })
  const multiplied = line.qty !== 1 || line.times !== 1
  if (kind !== '工资' && line.extra) throw new Error('加班费请按工资登记，或先合并到实报金额')
  if (baseAmount && line.unit !== '' && multiplied) throw new Error('请将金额列明确为单价或合计')
  if (kind === '报销' && multiplied && expected == null)
    throw new Error('含数量或次数时请提供合计金额')

  // Only a labelled total can be used to recover a rate. Check the result
  // against the editor's per-line rounding before accepting it.
  let note = ''
  if (line.unit === '' && expected != null) {
    const base = cents(expected) - cents(line.extra)
    if (base < 0) throw new Error('合计小于加班费，请核对金额')
    line.unit = Math.round((base * 100) / (line.qty * cents(line.times))) / 100
    if (multiplied || line.extra) note = `已按合计反算单价 ${line.unit} 元`
  }
  if (
    line.unit === '' &&
    ((kind === '工资' && line.person) ||
      (kind === '测算' && header && (line.title || line.category)))
  )
    return { line, value: null }
  const value = amount(line)
  if (!value) throw new Error('请核对单价与金额，行合计须大于零')
  if (note && value !== cents(expected)) throw new Error('合计无法按分反算单价，请核对数量和金额')
  if (expected != null && value !== cents(expected)) throw new Error('计算结果与表中合计不一致')
  if (kind === '报销' && multiplied) {
    // Reimbursements are stored as a single paid amount. Keep the source
    // calculation visible in the memo even after the preview closes.
    const formula = `原表 ${line.qty} × ${line.times} × ${line.unit} = ${value / 100} 元`
    line.memo = [line.memo, formula].filter(Boolean).join(' · ')
    if (line.memo.length > lengths.memo) throw new Error('备注含原表计算式超过 500 字，请缩短')
    note = [note, `${formula}，已写入备注`].filter(Boolean).join(' · ')
    Object.assign(line, { qty: 1, times: 1, unit: value / 100 })
  }
  return { line, value, note }
}

export function previewCosts(text, kind) {
  const rows = readRows(text)
  if (!rows.length) throw new Error('请粘贴表格数据')
  const mapping = layout(rows[0].cells, kind)
  if (mapping.header) rows.shift()
  if (rows.length > 200) throw new Error('每次最多预览 200 行，请分批粘贴')
  const seen = new Map()
  const items = rows.map(row => {
    const index = row.index
    const summary = row.cells.some(
      (s, i) =>
        !['receipt', 'memo'].includes(mapping.fields[i]) &&
        /^(?:本页|本组|本次|[\u4e00-\u9fa5]+费)?(?:小计|合计|总计|汇总)[:：]?$/.test(s)
    )
    if (summary) {
      return { index, error: '汇总行，已跳过', summary: true }
    }
    try {
      const { line, value, note } = readLine(row, kind, mapping)
      const key = JSON.stringify({ ...line, chargeUnit: chargeUnitName(line, kind) })
      const duplicate = seen.get(key)
      if (!duplicate) seen.set(key, index)
      const missing = [
        !line.title && !line.category && '分类或摘要',
        kind !== '测算' && !line.person && (kind === '工资' ? '领取人' : '报销人'),
        value == null && '单价'
      ].filter(Boolean)
      const implicitCategory = kind === '工资' && !row.cells[mapping.fields.indexOf('category')]
      return {
        index,
        line,
        value,
        note,
        duplicate,
        implicitCategory,
        missing,
        incomplete: !!missing.length
      }
    } catch (e) {
      return { index, error: e.message }
    }
  })
  return { items, header: mapping.header, ignored: mapping.ignored, baseAmount: mapping.baseAmount }
}
