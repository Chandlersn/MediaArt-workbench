import { computed, shallowRef, watch, ref } from 'vue'
import { get } from '../services/http.js'
import { costHistory, projectDays, resolveCost } from '../utils/costInputs.js'
import { chargeUnitName } from '../utils/costs.js'

export function useCostInputs(kind, project, projects, records, lines, stage, catalog = () => []) {
  const history = computed(() =>
    costHistory(records(), project.value, kind === '工资' ? catalog() : [])
  )
  const report = shallowRef(null)
  const unavailable = ref(false)
  const days = computed(() => projectDays(projects.find(p => p.id === project.value)))
  const shared = ref({ person: '', unit: '', category: '' })
  if (kind === '测算') {
    watch(
      project,
      async (id, _, cleanup) => {
        report.value = null
        unavailable.value = false
        if (!id) return
        let active = true
        cleanup(() => {
          active = false
        })
        try {
          const data = await get(
            `/api/data/project-report?${new URLSearchParams({ projectId: id })}`
          )
          if (active && data.projectId === id) report.value = data.report
        } catch {
          if (active) unavailable.value = true
        }
      },
      { immediate: true }
    )
  }
  const sharedUnitConflict = computed(() => {
    if (kind === '报销') return false
    let basis
    for (const line of lines.value) {
      if (line.unit !== '') continue
      const current = chargeUnitName(line, kind)
      if (basis && current !== basis) return true
      basis = current
    }
    return false
  })
  const resolved = computed(() => {
    const context = {
      kind,
      ...shared.value,
      unit: sharedUnitConflict.value ? '' : shared.value.unit,
      stage: stage.value,
      report: report.value,
      days: days.value,
      categories: history.value.categories
    }
    return lines.value.map(line => resolveCost(line, context))
  })
  const suggestedRates = computed(() => {
    if (kind !== '工资') return []
    const result = []
    resolved.value.forEach((line, i) => {
      if (line.unit !== '') return
      const rate = history.value.rateFor(line)
      if (rate)
        result.push({ i, rate, person: line.person, chargeUnit: chargeUnitName(line, kind) })
    })
    return result
  })
  function applyRates() {
    const rows = resolved.value
    for (const { i, rate, person, chargeUnit } of suggestedRates.value) {
      lines.value[i].unit = rate
      lines.value[i].rateSource = {
        rate,
        person,
        chargeUnit,
        personId: rows[i].personId,
        title: rows[i].title,
        project: project.value
      }
    }
  }
  if (kind === '工资')
    watch(resolved, rows => {
      rows.forEach((row, i) => {
        const source = row.rateSource
        if (!source) return
        const supplied = source.rate === row.unit
        if (
          supplied &&
          source.person === row.person &&
          source.personId === row.personId &&
          source.title === row.title &&
          source.project === project.value &&
          source.chargeUnit === chargeUnitName(row, kind) &&
          history.value.rateFor(row) === source.rate
        )
          return
        if (supplied) lines.value[i].unit = ''
        delete lines.value[i].rateSource
      })
    })
  return {
    history,
    report,
    days,
    unavailable,
    shared,
    sharedUnitConflict,
    resolved,
    suggestedRates,
    applyRates
  }
}
