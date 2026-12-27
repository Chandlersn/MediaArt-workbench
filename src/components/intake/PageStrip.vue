<template>
  <div class="bar strip">
    <span class="muted">共 {{ count }} 条</span>
    <button class="btn-secondary btn-sm" :disabled="page <= 1" @click="emit('update:page', page - 1)">上一页</button>
    <span>{{ page }} / {{ pages }}</span>
    <button class="btn-secondary btn-sm" :disabled="page >= pages" @click="emit('update:page', page + 1)">下一页</button>
  </div>
</template>
<script setup>
import { computed, watch } from 'vue'
const props = defineProps({ count: Number, page: Number, size: Number })
const emit = defineEmits(['update:page'])
const pages = computed(() => Math.max(1, Math.ceil(props.count / props.size)))
watch(pages, n => { if (props.page > n) emit('update:page', n) })
</script>
