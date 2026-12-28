<template>
  <header class="page-header desk-banner" :class="{ 'desk-home': $slots.eyebrow }">
    <div class="desk-intro">
      <div v-if="$slots.eyebrow" class="desk-day"><slot name="eyebrow" /></div>
      <div class="page-heading">
        <h2 class="page-title">{{ title }}<span v-if="count != null" class="wb-count">{{ count }}</span></h2>
        <p v-if="description || $slots.description" class="page-desc">
          <slot name="description">{{ description }}</slot>
        </p>
      </div>
      <div v-if="$slots.actions" class="desk-actions header-actions">
        <slot name="actions" />
      </div>
    </div>
    <div class="desk-art-frame" aria-hidden="true"><DashboardArt /></div>
  </header>
</template>

<script setup>
import DashboardArt from './DashboardArt.vue'

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  count: Number
})
</script>

<style scoped>
.desk-banner {
  position: relative;
  display: flex;
  align-items: center;
  --banner-inset: 24px;
  min-height: 94px;
  padding: 16px var(--banner-inset);
  margin: 0 0 var(--desk-gap);
  border: 1px solid var(--banner-border);
  border-radius: var(--desk-radius);
  background: var(--banner);
}
.desk-intro {
  display: grid;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
}
/* Only the illustration shrinks as actions wrap. Menus stay outside its clipping area. */
.desk-art-frame {
  position: relative;
  flex: 1 0 0;
  min-width: 0;
  align-self: stretch;
  container-type: inline-size;
  margin: -16px calc(-1 * var(--banner-inset)) -16px 0;
  border-radius: 0 var(--desk-radius) var(--desk-radius) 0;
  overflow: hidden;
  pointer-events: none;
}
@container (max-width: 135px) {
  .desk-art-frame :deep(.desk-art) { display: none; }
}
.desk-day, .page-heading, .desk-actions, .page-desc {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
  max-width: 100%;
}
.page-heading { gap: 4px 16px; }
.page-title {
  margin: 0;
  color: var(--text-primary);
  font-weight: 650;
  font-size: 26px;
  line-height: 1.35;
  letter-spacing: .01em;
  overflow-wrap: anywhere;
}
.page-title .wb-count {
  display: inline-block;
  margin-left: 10px;
  padding: 3px 9px;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
  color: var(--accent);
  background: var(--surface);
  border-radius: var(--radius-md);
  vertical-align: middle;
}
.desk-day, .page-desc {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-secondary);
  gap: 7px;
}
.desk-home .desk-intro { gap: 6px; }
.desk-home .page-title { font-size: 28px; }
.desk-home .desk-actions { margin-top: 10px; }
@media (max-width: 1140px) {
  .desk-banner { --banner-inset: 18px; }
  .desk-actions { gap: 8px; }
}
@media (max-width: 780px) {
  .desk-banner { --banner-inset: 16px; }
  .page-title, .desk-home .page-title { font-size: 23px; }
  .desk-day { font-size: 12px; }
  .desk-home .desk-actions { display: grid; grid-template-columns: 1fr 1fr; }
}
@media (max-width: 600px) {
  .desk-intro { width: 100%; }
  .desk-art-frame { display: none; }
  .desk-actions { width: 100%; }
}
</style>
