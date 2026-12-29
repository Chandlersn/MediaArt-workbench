<template>
  <Modal show title="练习报名查重" @close="emit('close')">
    <div class="practice">
      <p>这里有 3 行虚构的报名记录。试着勾选或取消一行，看看实际会保留哪些人。</p>
      <div class="practice-list">
        <label v-for="(row, index) in rows" :key="index">
          <input
            type="checkbox"
            v-model="row.checked"
            :aria-label="'第 ' + (index + 1) + ' 行 ' + row.player.name"
          />
          <span
            ><strong>{{ row.player.name }}</strong
            ><small
              >{{ row.player.category }} · {{ row.player.customFields?.workName }}</small
            ></span
          >
          <span :class="{ warning: row.duplicate }">{{
            row.duplicate ? '疑似重复' : '可导入'
          }}</span>
        </label>
      </div>
      <div class="practice-note" role="status">
        <strong>已选 {{ selected.length }} / {{ rows.length }} 人</strong>
        <p>{{ feedback }}</p>
      </div>
      <small>练习只使用示例文件，不读取或修改正式名单。关闭后清空练习结果。</small>
    </div>
    <template #footer>
      <button class="btn-secondary" @click="reset">仅选无冲突项</button>
      <button class="btn-primary" @click="emit('close')">结束练习</button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref } from 'vue'
import sample from '../../../docs/examples/registration.csv?raw'
import Modal from '../Modal.vue'
import { parseCsv } from '../../utils/importCsv.js'
import { readSheet, previewRegistration } from '../../utils/registration.js'

const emit = defineEmits(['close'])
// Reuse the real parser and duplicate checks, without a store, live roster or save action.
const sheet = readSheet(parseCsv(sample, { matrix: true }), '示例报名表.csv')
const rows = ref([])
function reset() {
  rows.value = previewRegistration(
    sheet.rows,
    {
      players: [],
      organizations: [{ id: 'demo-org', name: '示例机构' }],
      projects: [{ id: 'demo-project', name: '示例展演' }],
      commonStages: ['初赛']
    },
    { project: 'demo-project', org: 'demo-org' }
  )
}
reset()
const selected = computed(() => rows.value.filter(row => row.checked))
const feedback = computed(() => {
  if (!selected.value.length) return '当前没有选中记录。点「仅选无冲突项」恢复默认选择。'
  const names = selected.value.map(row => row.player.name)
  if (new Set(names).size < names.length)
    return '两条李青都选中了。确认是同一人就只保留一条，如果是同名的不同选手，也可以两条都保留。'
  if (names.length === 1) return '只保留了' + names[0] + '。请检查另一位选手是否漏选。'
  return '保留了李青和陈云各一条。两条李青在同一项目和机构中重名，所以系统默认跳过第二条，留给你核对。'
})
</script>

<style scoped>
.practice {
  display: grid;
  gap: 14px;
  font-size: 14px;
  line-height: 1.65;
}
.practice p {
  margin: 0;
}
.practice-list {
  border: 1px solid var(--border);
  border-radius: 12px;
}
.practice-list label {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 15px;
  cursor: pointer;
}
.practice-list label + label {
  border-top: 1px solid var(--border);
}
.practice-list input {
  width: 17px;
  height: 17px;
  accent-color: var(--accent);
}
.practice-list label span:last-child {
  margin-left: auto;
  font-size: 13px;
  color: var(--success);
}
.practice-list label span.warning {
  color: var(--warning);
}
.practice small {
  display: block;
  color: var(--text-secondary);
  font-size: 13px;
}
.practice-note {
  padding: 13px 15px;
  background: var(--accent-light);
  border-radius: 12px;
}
.practice-note strong {
  color: var(--accent);
}
</style>
