<script setup>
import { computed, ref, watch } from 'vue'
import PageStrip from './intake/PageStrip.vue'
import SheetActions from './SheetActions.vue'
import { programColumns, programRows, programTable } from '../utils/programSheet.js'

const props = defineProps({
  entries: { type: Array, required: true },
  players: { type: Array, required: true },
  run: { type: Object, required: true }
})

const group = ref('')
const page = ref(1)
const size = 30
const program = computed(() => programRows(props.entries, props.players, props.run))
const groups = computed(() => new Map(program.value.rows.map(row => [row.groupKey, row.group])))
const filtered = computed(() =>
  group.value ? program.value.rows.filter(row => row.groupKey === group.value) : program.value.rows
)
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
const missing = computed(() => filtered.value.filter(row => !row.title).length)
const output = computed(() => programTable(filtered.value, props.run))
const title = computed(() =>
  [props.run.projectName, props.run.stage, groups.value.get(group.value), '节目单']
    .filter(Boolean)
    .join('-')
)
watch(group, () => {
  page.value = 1
})
</script>

<template>
  <section aria-label="现场节目单" class="program-sheet">
    <div class="ev-line">
      <h3>现场节目单</h3>
      <select v-if="groups.size > 1" v-model="group" aria-label="节目分组">
        <option value="">全部分组</option>
        <option v-for="[key, label] in groups" :key="key" :value="key">{{ label }}</option>
      </select>
      <span class="ev-tag">{{ filtered.length }} 个节目</span>
      <SheetActions
        class="ev-right"
        kind="program"
        :project-id="run.projectId"
        :title="title"
        :columns="programColumns"
        :rows="output"
      />
    </div>
    <p class="ev-sub">
      沿用出场编排，每位 {{ run.slotMinutes }} 分钟。筛选分组后保留原出场号和时间。
      <span v-if="program.absent || program.unavailable"
        >全场已跳过
        <template v-if="program.absent">缺席 {{ program.absent }} 人</template>
        <template v-if="program.absent && program.unavailable">、</template>
        <template v-if="program.unavailable">报名待核对 {{ program.unavailable }} 人</template>。
      </span>
      <span v-if="missing" class="ev-caution"
        >{{ missing }} 个节目未填写名称，可在选手资料中补充。</span
      >
    </p>
    <div v-if="visible.length" class="ev-table">
      <table>
        <thead>
          <tr>
            <th>出场号</th>
            <th>预计开始</th>
            <th>节目名称</th>
            <th>表演者</th>
            <th>艺术类别</th>
            <th>专业等级</th>
            <th>组别</th>
            <th>选送机构</th>
            <th>指导老师</th>
            <th>舞台提示</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in visible" :key="row.number">
            <td class="ev-no">{{ row.number }}</td>
            <td class="start">
              {{ row.time.startsWith(run.startsAt.slice(0, 10)) ? row.time.slice(11) : row.time }}
            </td>
            <td>
              <strong>{{ row.title || '—' }}</strong>
            </td>
            <td>{{ row.name }}</td>
            <td>{{ row.category || '—' }}</td>
            <td>{{ row.level || '—' }}</td>
            <td>{{ row.groupName || '—' }}</td>
            <td>{{ row.org || '—' }}</td>
            <td>{{ row.instructor || '—' }}</td>
            <td>{{ row.cue || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="ev-empty">暂无可输出的节目，请核对出场编排和签到记录。</p>
    <PageStrip
      v-if="filtered.length > size"
      v-model:page="page"
      :count="filtered.length"
      :size="size"
    />
  </section>
</template>

<style scoped>
.program-sheet .ev-no {
  color: var(--ev-accent);
}
.program-sheet td.start {
  white-space: nowrap;
}
.program-sheet td:last-child {
  white-space: pre-wrap;
}
.program-sheet .ev-line > select {
  max-width: min(260px, 100%);
}
.program-sheet .ev-sub {
  margin: 12px 0 0;
  line-height: 1.6;
}
@media (max-width: 720px) {
  .program-sheet .ev-right {
    margin-left: 0;
    justify-content: flex-start;
  }
}
</style>
