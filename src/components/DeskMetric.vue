<template>
  <component :is="to ? RouterLink : 'div'" :to="to" class="desk-metric">
    <span class="metric-icon"><WorkspaceIcon :name="icon" :size="23" /></span>
    <span class="metric-body">
      <span class="metric-label">{{ label }}</span>
      <b class="stat-value num">{{ value }}</b>
    </span>
    <WorkspaceIcon v-if="to" class="metric-go" name="next" :size="15" />
  </component>
</template>

<script setup>
import { RouterLink } from 'vue-router'
import WorkspaceIcon from './WorkspaceIcon.vue'

defineProps({
  icon: { type: String, required: true },
  label: { type: String, required: true },
  value: { type: [String, Number], required: true },
  to: String
})
</script>

<style scoped>
.desk-metric {
  --metric: var(--accent);
  display: flex;
  align-items: center;
  gap: 15px;
  min-width: 0;
  min-height: 76px;
  padding: 11px 18px;
  background: var(--surface);
  color: var(--text-primary);
  border: 1px solid var(--border);
  border-radius: var(--desk-radius);
  box-shadow: var(--panel-shadow);
  text-decoration: none;
  transition: transform .2s var(--wb-ease), box-shadow .2s, border-color .2s;
}
.desk-metric:nth-child(2) { --metric: var(--teal); }
.desk-metric:nth-child(3) { --metric: var(--violet); }
.desk-metric:nth-child(4) { --metric: var(--amber); }
.metric-icon {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 46px;
  height: 46px;
  border-radius: 14px;
  color: var(--metric);
  background: color-mix(in srgb, var(--metric) 12%, var(--surface));
}
.metric-body { min-width: 0; overflow-wrap: anywhere; }
.desk-metric .stat-value {
  display: block;
  font-size: 26px;
  color: var(--text-primary);
  font-weight: 650;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  margin-top: 3px;
}
.metric-label { color: var(--text-secondary); font-size: 13px; }
.metric-go { margin-left: auto; color: var(--text-tertiary); transition: transform .2s; }
a.desk-metric:is(:hover, :focus-visible) {
  border-color: color-mix(in srgb, var(--metric) 40%, var(--border));
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
}
a.desk-metric:hover .metric-go { transform: translateX(2px); color: var(--accent); }
a.desk-metric:active { transform: none; }
@media (max-width: 1140px) {
  .desk-metric { padding: 14px; gap: 10px; }
  .metric-icon { width: 38px; height: 38px; }
}
@media (max-width: 780px) {
  .desk-metric { min-height: 72px; padding: 10px; }
  .desk-metric .stat-value { font-size: 21px; }
  .metric-go { display: none; }
}
@media (max-width: 360px) {
  .metric-icon { width: 30px; height: 34px; border-radius: 10px; }
  .desk-metric { gap: 7px; }
}
</style>
