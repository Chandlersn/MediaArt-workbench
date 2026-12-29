<template>
  <div class="review">
    <div class="tools">
      <strong>已选 {{ selected.size }} / {{ batch.checks.length }} 人</strong>
      <select v-model="filter" aria-label="筛选导入状态">
        <option value="">全部记录</option>
        <option value="duplicate">疑似重复（{{ duplicates }}）</option>
        <option v-if="crossProject" value="review">跨项目待核对（{{ crossProject }}）</option>
        <option value="error">需修正（{{ batch.errors.length }}）</option>
        <option value="checked">已勾选</option>
      </select>
      <button class="btn-secondary btn-sm" :disabled="locked" @click="emit('choose', true)">
        仅选无冲突项
      </button>
      <button class="btn-secondary btn-sm" :disabled="locked" @click="emit('choose', false)">
        全不选
      </button>
    </div>
    <p>
      <template v-if="batch.defaultProject"
        >空白项目已补为「{{ batch.defaultProject }}」。</template
      >
      空白赛段按各项目首阶段补齐。仅新增勾选的选手。
    </p>
    <p v-if="duplicates || crossProject" class="warn">
      疑似重复或属于其他项目的记录默认跳过，确认后可逐行勾选。
    </p>
    <p v-if="batch.errors.length" class="warn">
      有 {{ batch.errors.length }} 行需修正，本次将跳过。
    </p>
    <div class="scroll">
      <table class="preview-table">
        <thead>
          <tr>
            <th>选择</th>
            <th>姓名 / 来源</th>
            <th>核对结果</th>
            <th>导入项目 / 赛段</th>
            <th>机构</th>
            <th v-for="label in batch.headers" :key="label">{{ label }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in visible" :key="row.index">
            <td>
              <input
                type="checkbox"
                :aria-label="'导入 ' + row.player.name"
                :checked="selected.has(row.index)"
                :disabled="locked || !!row.error"
                @change="emit('toggle', row.index)"
              />
            </td>
            <td>
              {{ row.player.name || '缺少姓名' }}<small>{{ row.source }}</small>
            </td>
            <td class="status" :class="{ warn: row.error || row.duplicate || row.review }">
              <template v-if="row.error">{{ row.error }}</template>
              <template v-else-if="row.duplicate || row.review">
                <div v-if="row.duplicate">疑似重复</div>
                <div v-if="row.review">跨项目待核对</div>
              </template>
              <template v-else>可导入</template>
            </td>
            <td>
              {{ batch.projectNames.get(row.player.project_id) || '未分配'
              }}<small>{{ row.player.stage }}</small>
            </td>
            <td>{{ batch.orgNames.get(row.player.org_id) || '未分配' }}</td>
            <td v-for="label in batch.headers" :key="label">
              {{ batch.sample[row.index][label] }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <PageStrip
      v-if="filtered.length > size"
      v-model:page="page"
      :count="filtered.length"
      :size="size"
    />
    <p v-if="!filtered.length">当前筛选下没有记录。</p>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import PageStrip from './intake/PageStrip.vue'

const props = defineProps({
  batch: { type: Object, required: true },
  selected: { type: Set, required: true },
  locked: Boolean
})
const emit = defineEmits(['choose', 'toggle'])
const filter = ref('')
const page = ref(1)
const size = 20
const duplicates = computed(() => props.batch.checks.filter(r => r.duplicate && !r.error).length)
const crossProject = computed(() => props.batch.checks.filter(r => r.review && !r.error).length)
const filtered = computed(() => {
  const key = filter.value
  if (!key) return props.batch.checks
  if (key === 'checked') return props.batch.checks.filter(r => props.selected.has(r.index))
  return props.batch.checks.filter(r => r[key] && (key === 'error' || !r.error))
})
const visible = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch(filter, () => {
  page.value = 1
})
watch(
  () => filtered.value.length,
  count => {
    if (page.value > Math.ceil(count / size)) page.value = Math.max(1, Math.ceil(count / size))
  }
)
</script>

<style scoped>
.review {
  display: grid;
  gap: 10px;
  min-width: 0;
  font-size: 13px;
}
.tools,
.review :deep(.strip) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.tools strong {
  font-size: 15px;
  margin-right: auto;
}
.tools select {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 7px;
  font: inherit;
  color: inherit;
  background: var(--bg-primary);
}
p {
  margin: 0;
  color: var(--text-secondary);
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.warn {
  color: var(--warning-text);
}
.scroll {
  max-height: 38vh;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
table {
  border-collapse: collapse;
  width: 100%;
}
th,
td {
  text-align: left;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
th {
  position: sticky;
  top: 0;
  color: var(--text-secondary);
  background: var(--bg-secondary);
  font-weight: 500;
}
small {
  display: block;
  color: var(--text-secondary);
  margin-top: 3px;
}
.status {
  min-width: 6em;
  max-width: 18em;
  white-space: normal;
  overflow-wrap: anywhere;
}
input {
  accent-color: var(--accent);
}
</style>
