import { CFB, utils, write } from 'xlsx/xlsx.mjs'

const optionSheet = '_workbench_options'
const lastRow = 501
const hints = {
  number: '填写数字，可带小数。请勿填写单位或千位分隔符。',
  date: '请按年-月-日填写，例如 2028-03-09。',
  longText: '可以填写多行文字。'
}

// Protect literal strings that Excel would otherwise decode as escaped Unicode.
const literal = value => String(value).replace(/_(?=x[\da-f]{4}_)/gi, '_x005F_')

function attribute(value, limit) {
  const text = String(value)
    .slice(0, limit)
    .replace(/[\ud800-\udbff]$/, '')
  return literal(text)
    .replace(/[\p{Cc}]/gu, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

function validation(column, letter, name) {
  const choiceHint = column.suggest ? '可选择下拉选项，也可以自行输入。' : '请从下拉选项中选择。'
  const prompt = column.hint || (name ? choiceHint : hints[column.type])
  if (!prompt) return ''
  const attrs = [
    `sqref="${letter}2:${letter}${lastRow}"`,
    'allowBlank="1" showInputMessage="1"',
    `promptTitle="${attribute(column.label, 32)}" prompt="${attribute(prompt, 255)}"`
  ]
  if (!name) return `<dataValidation type="none" ${attrs.join(' ')}/>`
  attrs.push(
    column.suggest
      ? 'showErrorMessage="0"'
      : 'showErrorMessage="1" errorStyle="stop" error="请从下拉选项中选择，或留空。"'
  )
  return `<dataValidation type="list" ${attrs.join(' ')}><formula1>${name}</formula1></dataValidation>`
}

// SheetJS CE writes named ranges but omits dataValidations. Patch only the first
// worksheet we just created, never an uploaded file. All formulas use internal names.
function writeTemplate(book, validations) {
  const bytes = new Uint8Array(write(book, { bookType: 'xlsx', type: 'array' }))
  if (!validations.length) return bytes
  const zip = CFB.read(bytes, { type: 'array' })
  const sheet = CFB.find(zip, '/xl/worksheets/sheet1.xml')
  const xml = new TextDecoder().decode(sheet.content)
  if (!xml.includes('</sheetData>')) throw new Error('无法写入模板选项，请重新下载')
  const rules = `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>`
  sheet.content = new TextEncoder().encode(xml.replace('</sheetData>', end => end + rules))
  sheet.size = sheet.content.length
  return new Uint8Array(CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }))
}

export function buildImportWorkbook(columns, sheetName) {
  if (!columns.length) throw new Error('没有可下载的导入列')
  const book = utils.book_new()
  const sheet = utils.aoa_to_sheet([columns.map(c => literal(c.label))])
  sheet['!cols'] = columns.map(c => ({ wch: c.width || 22 }))
  sheet['!ref'] = 'A1:' + utils.encode_col(columns.length - 1) + lastRow
  utils.book_append_sheet(book, sheet, sheetName)

  const dictionary = {}
  const names = []
  const validations = []
  columns.forEach((column, i) => {
    const letter = utils.encode_col(i)
    // Keep leading zeros, long ID numbers and ISO dates intact when opening in Excel.
    for (let row = 2; row <= lastRow; row++) {
      sheet[letter + row] = { t: 's', v: '', z: '@' }
    }
    const options = column.type === 'boolean' ? ['是', '否'] : column.options
    let name
    if (options?.length) {
      // A named range handles commas, quotation marks and lists longer than 255 characters.
      const pos = names.length
      const key = utils.encode_col(pos)
      name = '_wb_choices_' + letter
      utils.sheet_add_aoa(
        dictionary,
        options.map(v => [literal(v)]),
        { origin: { r: 0, c: pos } }
      )
      names.push({ Name: name, Ref: `'${optionSheet}'!$${key}$1:$${key}$${options.length}` })
    }
    const rule = validation(column, letter, name)
    if (rule) validations.push(rule)
  })
  if (names.length) {
    utils.book_append_sheet(book, dictionary, optionSheet)
    utils.book_set_sheet_visibility(book, optionSheet, 1)
    book.Workbook.Names = names
  }
  return writeTemplate(book, validations)
}
