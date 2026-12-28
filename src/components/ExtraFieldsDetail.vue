<template>
  <section v-if="fields?.length" class="detail-section">
    <h3>自定义字段</h3>
    <div class="detail-grid">
      <div v-for="field in fields" :key="field.name" class="detail-item" :class="{ wide: field.type === 'longText' }">
        <span class="detail-label">{{ field.name }}</span>
        <span class="detail-value">{{ field.value === '' ? '未填写' : field.value }}</span>
      </div>
    </div>
  </section>
</template>

<script setup>
defineProps({ fields: Array })
</script>

<style scoped>
.wide { grid-column: 1 / -1; }
.detail-label, .detail-value { overflow-wrap: anywhere; white-space: pre-wrap; }
</style>
