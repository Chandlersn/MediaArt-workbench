import { computed, nextTick, ref, watch } from 'vue'
import { allocations } from '../utils/costDraft.js'
import { cents, personKey, personName } from '../utils/costs.js'

export const lineSum = rows => rows.reduce((sum, row) => sum + cents(row.amount), 0)

export function useCostQueue(details, item) {
  const filter = ref({})
  const status = ref('')
  const advanced = ref(false)
  const page = ref(1)
  const size = 30
  const checked = ref(new Set())
  const linked = computed(() => allocations(details.value))
  const state = r => (linked.value.has(r.id) ? '已转单' : r.costDetail.status)
  const options = computed(() => {
    const unique = values =>
      [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
    return {
      people: unique(details.value.map(r => personName(r.costDetail))),
      stages: unique(details.value.map(r => r.costDetail.stage)),
      categories: unique(details.value.map(r => r.category)),
      months: unique(
        details.value.map(r => (r.costDetail.submitted || r.date).slice(0, 7))
      ).reverse()
    }
  })
  // Only carry explicit choices that still exist in this project's list.
  // Search text, payment state and receipt filters are never draft fields.
  const defaults = computed(() => {
    const { person, stage, category } = filter.value
    const fields = {}
    if (person && options.value.people.includes(person)) {
      const matches = details.value
        .map(r => r.costDetail)
        .filter(
          d =>
            personName(d) === person &&
            (!filter.value.identity || personKey(d) === filter.value.identity)
        )
      if (matches.length && matches.every(d => personKey(d) === personKey(matches[0]))) {
        const d = matches[0]
        fields.person = d.person
        if (d.personId) {
          fields.personId = d.personId
          fields.personLabel = d.personLabel || ''
        }
      }
    }
    if (stage && options.value.stages.includes(stage)) fields.stage = stage
    if (category && options.value.categories.includes(category)) fields.category = category
    return fields
  })
  const active = computed(
    () => !!(item.value || status.value || Object.values(filter.value).some(Boolean))
  )
  const matching = computed(() => {
    const { search, kind, person, month, stage, category, missing, source } = filter.value
    const keyword = search?.trim().toLowerCase()
    return details.value.filter(r => {
      const d = r.costDetail
      return (
        (!item.value || item.value === r.id) &&
        (!kind || kind === d.kind) &&
        (!source || source === d.planId) &&
        (!person || person === personName(d)) &&
        (!filter.value.identity || filter.value.identity === personKey(d)) &&
        (!category || category === r.category) &&
        (!stage || stage === d.stage) &&
        (!month || (d.submitted || r.date).startsWith(month)) &&
        (!missing || (d.kind === '报销' && !d.receipt?.trim())) &&
        (!keyword ||
          [
            r.title,
            r.category,
            d.person,
            d.personLabel,
            d.vendor,
            d.stage,
            d.receipt,
            d.occurred,
            d.memo,
            r.date
          ]
            .join(' ')
            .toLowerCase()
            .includes(keyword))
      )
    })
  })
  const tabs = computed(() => {
    const counts = new Map(
      ['', '待核对', '待付款', '已付款', '测算', '已转单'].map(value => [value, 0])
    )
    counts.set('', matching.value.length)
    for (const r of matching.value) counts.set(state(r), counts.get(state(r)) + 1)
    return [...counts].map(([value, n]) => ({
      value,
      n,
      label: value === '测算' ? '未转测算' : value || '全部'
    }))
  })
  const filtered = computed(() =>
    matching.value
      .filter(r => !status.value || status.value === state(r))
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '')
      )
  )
  const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
  const selected = computed(() =>
    checked.value.size ? filtered.value.filter(r => checked.value.has(r.id)) : []
  )
  const selectedStatus = computed(() => (selected.value.length ? state(selected.value[0]) : ''))
  function selectable(row) {
    const first = selected.value[0]
    return !first || (row.projectId === first.projectId && state(row) === state(first))
  }
  const scope = computed(() => filtered.value.filter(selectable))
  const singleGroup = computed(() => {
    const first = filtered.value[0]
    return (
      first &&
      filtered.value.every(r => r.projectId === first.projectId && state(first) === state(r))
    )
  })
  function selectAll() {
    checked.value = new Set(scope.value.map(r => r.id))
  }
  async function focusGroup(criteria, nextStatus = '') {
    item.value = ''
    filter.value = criteria
    status.value = nextStatus
    advanced.value = !criteria.source
    if (!criteria.person || !criteria.kind || !['待核对', '待付款'].includes(nextStatus)) return
    // Wait for selection resets, then act only if this drill-down is still active.
    const current = filter.value
    await nextTick()
    if (current === filter.value && status.value === nextStatus && singleGroup.value) selectAll()
  }
  function reset() {
    checked.value = new Set()
    page.value = 1
  }
  watch([filter, status, item], reset, { deep: true })
  watch(details, () => {
    checked.value = new Set()
    page.value = Math.min(page.value, Math.max(1, Math.ceil(filtered.value.length / size)))
  })
  const totals = computed(() => {
    let plan = 0,
      actual = 0
    for (const r of filtered.value) {
      if (r.type === '测算') plan += cents(r.amount)
      else actual += cents(r.amount)
    }
    return { plan, actual }
  })
  return {
    filter,
    status,
    advanced,
    options,
    defaults,
    focusGroup,
    active,
    tabs,
    page,
    size,
    linked,
    filtered,
    visible,
    selected,
    selectedStatus,
    selectable,
    singleGroup,
    scope,
    checked,
    selectAll,
    totals,
    state
  }
}
