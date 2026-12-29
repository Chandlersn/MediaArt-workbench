/**
 * 证书 xlsx 导入服务（浏览器端，依赖 SheetJS / xlsx）
 *
 * 源文件结构约定（已用实物逐层核对）：
 * - 工作簿 105 个 sheet：3 个汇总表（① 打包总览 / ② 各校区奖项统计 / ④ 作品名称待补清单）
 *   与 102 个收件机构分表（命名形如 "01-A剧团"、"84-刘诗昆-汇总"）。
 * - 每个机构分表内含：第 0 行标题（合并 A:L）、第 1 行统计副标题（合并 A:L）、
 *   「一、按选送校区小计」区块、「二、逐人明细清单」区块（旧版表头 12 列）。
 * - 明细表头：序号|赛事阶段|证书编号|选手姓名|组别|奖项|作品名称|指导老师|选送机构（校区）|语种|晋级情况|打包核对
 * - 新版另有艺术类别、专业等级、项目名称三列，按列名独立读取，未提供的列保持空白。
 *
 * 重要坑（曾导致数据丢失，勿回退）：
 * - 赛事阶段可自定义。历史台账中的两类常见编号示例为「【川】CNRCSOV2026xxxx」，
 *   以及「Q1780」「Q2368」。早期版本用“遇到不以【开头即停止”判断明细区结束，
 *   结果在每个分表遇到第一条国赛记录时就 break，1113 条国赛被静默丢弃。
 *   现改为：遍历到表尾，证书号单元格非空即采信，仅跳过空行与重复出现的表头行。
 * - 作品名称存在占位值「（国赛未收录）」，须与真空白一并计入缺作品名。
 * - 打包核对列取值只有两种：空值，或退赛行的「退赛·不出证书」。
 */
import * as XLSX from 'xlsx'
import { DETAIL_COLUMNS } from '../utils/certificateLedger.js'

const normalized = label => String(label ?? '').normalize('NFKC').replace(/\s/g, '')
const labels = new Map(DETAIL_COLUMNS.map(([key, label]) => [normalized(label), key]))
labels.set('选送机构', 'orgName')
labels.set('选送校区', 'orgName')
labels.set('参赛组别', 'groupName')

function detailHeader(row, sheetName) {
  const columns = new Map()
  let duplicate
  row.forEach((value, i) => {
    const key = labels.get(normalized(value))
    if (!key) return
    if (columns.has(key)) duplicate = value
    columns.set(key, i)
  })
  if (!['certNumber', 'certRound', 'playerName'].every(key => columns.has(key))) return null
  if (duplicate) throw new Error(`${sheetName} 的「${duplicate}」列重复，请核对表头`)
  return columns
}

// 国赛占位：作品名称未收录时的统一填充值
const WORK_NAME_PLACEHOLDERS = ['（国赛未收录）', '(国赛未收录)']

const isSummarySheet = (name) => /^[①②③④]/.test(name)
const isWithdrawn = (award) => (award || '').includes('退赛')

/** 表形如 "01-A剧团" / "84-刘诗昆-汇总" → 取收件机构名 */
const receivingOrgFromSheet = (sheetName) => String(sheetName || '').replace(/^\d+-\s*/, '').trim()

/**
 * 解析已读取的工作簿，提取全部证书事实行（含省赛与国赛）
 * @param {object} wb SheetJS workbook
 * @returns {{rows: object[], sheets: number, orgSheets: number}}
 */
function extractFromWorkbook(wb) {
  const rows = []
  let orgSheets = 0

  for (const sheetName of wb.SheetNames) {
    if (isSummarySheet(sheetName)) continue
    orgSheets++

    const ws = wb.Sheets[sheetName]
    if (!ws) continue
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false })

    const receivingOrg = receivingOrgFromSheet(sheetName)
    let columns
    // 明细区：一直走到表尾。证书号非空即算一条（兼容【…】与 Q… 两种编号）
    for (const row of matrix) {
      if (!columns || row.includes('证书编号')) {
        const next = detailHeader(row, sheetName)
        if (next) columns = next
        if (!columns || next) continue
      }
      const certNumber = String(row[columns.get('certNumber')] ?? '').trim()
      if (!certNumber || certNumber === '证书编号') continue
      const detail = {}
      for (const [key] of DETAIL_COLUMNS) detail[key] = String(row[columns.get(key)] ?? '').trim()
      const workName = WORK_NAME_PLACEHOLDERS.includes(detail.workName) ? '' : detail.workName

      rows.push({
        ...detail,
        workName,
        packed: detail.packed || '待核对',
        // 占位值与真空白都算“缺作品名”
        missingWorkName: workName ? 0 : 1,
        isWithdrawn: isWithdrawn(detail.award) ? 1 : 0,
        receivingOrg: receivingOrg || detail.orgName,
        sourceSheet: sheetName,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      })
    }
  }

  return { rows, sheets: wb.SheetNames.length, orgSheets }
}

/**
 * 按证书编号去重（后者覆盖前者），返回去重后的行与重复计数
 */
function dedupByCertNumber(rows) {
  const map = new Map()
  let dup = 0
  for (const row of rows) {
    if (map.has(row.certNumber)) dup++
    map.set(row.certNumber, row)
  }
  return { unique: Array.from(map.values()), dup }
}

/**
 * 解析 xlsx 文件（File 对象），返回预览 + 去重后的证书行
 * @param {File} file
 * @returns {Promise<{preview: object, rows: object[], meta: object}>}
 */
export async function parseCertificateFile(file) {
  const buf = await file.arrayBuffer()
  const wb = XLSX.read(new Uint8Array(buf), { type: 'array' })
  const { rows, sheets, orgSheets } = extractFromWorkbook(wb)
  const { unique, dup } = dedupByCertNumber(rows)

  const byAward = Object.create(null)
  const byRound = Object.create(null)
  let missingWorkName = 0
  for (const r of unique) {
    const awardKey = r.award || '未分类'
    byAward[awardKey] = (byAward[awardKey] || 0) + 1
    const roundKey = r.certRound || '未分类'
    byRound[roundKey] = (byRound[roundKey] || 0) + 1
    if (r.missingWorkName) missingWorkName++
  }

  const preview = {
    sheets,
    orgSheets,
    raw: rows.length,
    unique: unique.length,
    dup,
    missingWorkName,
    byAward,
    byRound
  }

  const meta = {
    fileName: file.name,
    fileSize: file.size,
    parsedAt: new Date().toISOString()
  }

  return { preview, rows: unique, meta }
}
