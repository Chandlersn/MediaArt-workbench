import { releasePick } from './costPick.js'
import { chargeUnitName } from './costs.js'

export function setChargeUnit(line, unit) {
  releasePick(line, 'chargeUnit')
  if (unit) line.chargeUnit = unit
  else delete line.chargeUnit
  if (unit && unit !== '天' && line.timesBasis) {
    delete line.timesBasis
    line.times = 1
  }
  // A suggested day rate cannot become an hourly rate just by changing the label.
  if (line.rateSource || line.supplied?.unit) {
    line.unit = ''
    releasePick(line, 'unit')
    delete line.rateSource
  }
}

export function setCostNumber(line, key, value) {
  if (key === 'qty' || key === 'times') delete line[key + 'Basis']
  if (key === 'unit') {
    releasePick(line, 'unit')
    delete line.rateSource
  }
  line[key] = value
}

export function fillCostColumn(lines, resolved, field, from, to, kind = '工资') {
  if (!['qty', 'times', 'unit', 'extra'].includes(field) || !resolved[from] || !lines[to]) return
  const value = resolved[from][field]
  if (!Number.isFinite(value)) return
  const direction = to > from ? 1 : -1
  for (let i = from; i !== to; ) {
    i += direction
    if (
      ['unit', 'times'].includes(field) &&
      chargeUnitName(resolved[from], kind) !== chargeUnitName(resolved[i], kind)
    )
      throw new Error('计费单位不同，请分别填写次数和单价')
  }
  for (let i = from; i !== to; ) {
    i += direction
    setCostNumber(lines[i], field, value)
  }
}
