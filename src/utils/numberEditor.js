import { numberRule } from './certificateNumbers.js'

export const numberStyles = [
  { name: '地区和年份', format: '【{地区}】{前缀}{年份}{流水号}' },
  { name: '按年编号', format: '{前缀}-{年份}-{流水号}' },
  { name: '简短编号', format: '{前缀}{流水号}' },
  { name: '纯数字', format: '{流水号}' }
]
export const numberFields = { 地区: 'province', 前缀: 'code', 年份: 'year', 流水号: 'seq' }
const fieldNames = Object.fromEntries(Object.entries(numberFields).map(([k, v]) => [v, k]))

export function draftFor(settings, scope) {
  const { template, province, year, code, start, step } = numberRule(settings, scope)
  const width = Number(template.match(/\{seq:(\d+)\}/)?.[1] ?? 1)
  // Turn legacy short codes such as Q{seq} into a directly editable prefix.
  const literal = template.match(/^([^{}]+)\{seq(?::\d+)?\}$/)?.[1]
  const format = literal
    ? '{前缀}{流水号}'
    : template.replace(
        /\{(province|code|year|seq)(?::\d+)?\}/g,
        (_, field) => '{' + fieldNames[field] + '}'
      )
  return { province, year, code: literal || code, start, step, format, width }
}

export function ruleFromDraft(draft, original, template) {
  const { format, width, start, step, year, code, province } = draft
  // Retain legacy literals and repeated sequences with different widths on unrelated edits.
  const keep =
    original &&
    original.format === format &&
    original.width === width &&
    (original.code === code || !/^([^{}]+)\{seq(?::\d+)?\}$/.test(template))
  if (!keep) {
    if (/[{}]/.test(format.replace(/\{(年份|前缀|地区|流水号)\}/g, ''))) {
      throw new Error('无法识别格式，请用下方按钮插入编号内容')
    }
    if (!Number.isInteger(width) || width < 1 || width > 20) {
      throw new Error('流水号位数请填写 1 到 20 的整数')
    }
    template = format.replace(/\{(年份|前缀|地区|流水号)\}/g, (_, name) =>
      name === '流水号' && width !== 1 ? '{seq:' + width + '}' : '{' + numberFields[name] + '}'
    )
  }
  return { template, start, step, year, code, province }
}
