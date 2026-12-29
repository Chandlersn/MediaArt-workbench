import assert from 'node:assert/strict'
import { computed, nextTick, ref } from 'vue'
import { useCostQueue } from '../../src/composables/useCostQueue.js'
import { blank, settle, toRecord } from '../../src/utils/costs.js'

function row(id, project = 'a', person = '甲', kind = '报销') {
  const line = { ...blank(kind), stage: '彩排', title: '示例', category: '执行费', person, unit: 3 }
  return { ...toRecord(line, kind, project, '2025-01-01'), id }
}

describe('结算筛选和按人处理', () => {
  it('only passes explicit, current dropdown choices to new drafts', () => {
    const details = ref([row('1')])
    const q = useCostQueue(details, ref(''))
    q.filter.value = { search: '甲', missing: true, month: '2025-01', kind: '报销' }
    q.status.value = '待核对'
    assert.deepEqual(q.defaults.value, {})
    const fields = { person: '甲', stage: '彩排', category: '执行费' }
    Object.assign(q.filter.value, fields)
    assert.deepEqual(q.defaults.value, fields)
    const draft = q.defaults.value
    details.value = [row('2', 'b', '乙')]
    assert.deepEqual(q.defaults.value, { stage: '彩排', category: '执行费' })
    q.filter.value = {}
    assert.deepEqual(q.defaults.value, {})
    assert.deepEqual(draft, fields)
  })
  it('selects only the clicked amount across pages and leaves paid history unselected', async () => {
    const records = [
      ...Array.from({ length: 31 }, (_, i) => row(String(i))),
      row('other-project', 'b'),
      row('other-person', 'a', '乙'),
      row('wage', 'a', '甲', '工资'),
      settle(row('verified'), '待付款'),
      settle(settle(row('paid'), '待付款'), '已付款', '2025-01-02')
    ]
    const project = ref('')
    const details = computed(() =>
      records.filter(r => !project.value || r.projectId === project.value)
    )
    const q = useCostQueue(details, ref('other-project'))
    const person = { person: '甲', kind: '报销' }
    q.selectAll()
    project.value = 'a'
    await q.focusGroup(person, '待核对')
    assert.equal(q.selected.value.length, 31)
    assert.equal(q.visible.value.length, 30)
    assert.equal(q.totals.value.actual, 9300)
    await q.focusGroup(person, '待付款')
    assert.deepEqual(
      q.selected.value.map(r => r.id),
      ['verified']
    )
    await q.focusGroup(person, '已付款')
    assert.deepEqual(
      q.visible.value.map(r => r.id),
      ['paid']
    )
    assert.equal(q.selected.value.length, 0)
    await q.focusGroup(person)
    assert.equal(q.filtered.value.length, 33)
    assert.equal(q.selected.value.length, 0)
    project.value = ''
    await q.focusGroup(person, '待核对')
    assert.equal(q.selected.value.length, 0)
    project.value = 'a'
    await nextTick()
    assert.equal(q.selected.value.length, 0)
  })
})
