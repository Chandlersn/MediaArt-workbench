<template>
  <div class="meal-fields">
    <div class="pair">
      <label
        >工作人数来源
        <select
          class="form-input"
          aria-label="工作人数来源"
          :value="draft.staffBasis"
          :disabled="disabled"
          @change="changeBasis('staff', $event.target.value)"
        >
          <option value="payroll">本项目工资</option>
          <option value="manual">手填人数</option>
        </select>
      </label>
      <label
        >工作人数
        <input
          class="form-input"
          aria-label="工作人数"
          type="number"
          min="1"
          max="100000"
          :value="resolved.staff"
          :readonly="draft.staffBasis === 'payroll'"
          :disabled="disabled"
          @input="setNumber('staff', $event.target)"
        />
      </label>
      <small>{{ resolved.hint || '按实际用餐人员核对，选手人数不计入。' }}</small>
    </div>
    <div class="pair">
      <label
        >用餐天数来源
        <select
          class="form-input"
          aria-label="用餐天数来源"
          :value="draft.daysBasis"
          :disabled="disabled"
          @change="changeBasis('days', $event.target.value)"
        >
          <option value="project">项目起止日期</option>
          <option value="manual">手填天数</option>
        </select>
      </label>
      <label
        >用餐天数
        <input
          class="form-input"
          aria-label="用餐天数"
          type="number"
          min="1"
          max="100000"
          :value="resolved.days"
          :readonly="draft.daysBasis === 'project'"
          :disabled="disabled"
          @input="setNumber('days', $event.target)"
        />
      </label>
      <small v-if="draft.daysBasis === 'project' && resolved.days === 1">
        {{ project.startDate }}，当天结束。
      </small>
      <small v-else-if="draft.daysBasis === 'project' && resolved.days">
        {{ project.startDate }} 至 {{ project.endDate }}，含首尾两天。
      </small>
    </div>
    <div class="pair">
      <label
        >每日餐次
        <input
          class="form-input"
          aria-label="每日餐次"
          type="number"
          min="1"
          max="100000"
          :value="draft.meals"
          :disabled="disabled"
          @input="setNumber('meals', $event.target)"
        />
      </label>
      <label
        >每餐单价（元）
        <input
          class="form-input"
          aria-label="每餐单价"
          type="number"
          min="0.01"
          step="0.01"
          :value="draft.unit"
          :disabled="disabled"
          @input="setNumber('unit', $event.target)"
        />
      </label>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { resolveMeal } from '../utils/mealEstimates.js'

const props = defineProps({
  draft: { type: Object, required: true },
  records: { type: Array, required: true },
  project: { type: Object, required: true },
  disabled: Boolean
})
const resolved = computed(() => resolveMeal(props.draft, props.records, props.project))

function changeBasis(field, value) {
  const draft = props.draft
  if (value === 'manual' && draft[field] === '') draft[field] = resolved.value[field]
  draft[field + 'Basis'] = value
}
function setNumber(field, input) {
  const draft = props.draft
  draft[field] = input.value === '' ? '' : input.valueAsNumber
}
</script>

<style scoped>
.meal-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 265px), 1fr));
  gap: 14px 20px;
}
.pair {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr);
  gap: 6px 10px;
  align-content: start;
}
label {
  font-size: 13px;
  color: var(--text-primary);
  min-width: 0;
}
.form-input {
  display: block;
  width: 100%;
  min-width: 0;
  margin-top: 6px;
}
input[readonly] {
  background: var(--bg-secondary);
  color: var(--text-secondary);
}
small {
  grid-column: 1 / -1;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.6;
}
</style>
