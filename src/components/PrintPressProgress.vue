<script setup>
import { computed } from 'vue'

const props = defineProps({ history: { type: Object, required: true } })
const counts = computed(() => props.history.counts)
const labels = {
  fullPrints: '整批提交', partialPrints: '部分提交', trials: '试打提交',
  exports: '文件导出', failed: '失败', canceled: '取消'
}
const notes = {
  absent: '未找到相同的交接名单。手动导入或名单变更后可能无法匹配。',
  conflict: '同源名单不唯一、内容发生变化或记录冲突，请在批印坊核实。',
  busy: '批印坊资料库正被占用，请关闭批印坊后重试。',
  pending: '另一次核对或交接正在进行，请稍后重试。'
}
const advice = computed(() => {
  const c = counts.value
  if (!c) return ''
  if (c.fullPrints > 1 || (c.fullPrints && c.partialPrints)) {
    return '已有多次打印提交，范围可能重叠。请先核对已出纸的证书编号，避免重复打印。'
  }
  if (c.fullPrints) return '已有整批打印提交。请先核对实际出纸情况，再决定是否补打。'
  if (c.partialPrints) return '只查到部分名单提交。多次任务可能重叠，请按证书编号核对，不能相加推算剩余份数。'
  if (c.failed || c.canceled) return '有任务失败或取消。请核查设备和已有文件，确认中断位置后再重试。'
  if (c.trials || c.exports) return '只查到试打或文件导出，尚未查到正式打印提交。'
  return ''
})
function describe(job) {
  const mode = { pdf: 'PDF 导出', images: '图片导出', print: job.trial ? '试打' : '打印' }[job.mode]
  const status = { failed: '失败', canceled: '已取消', ok: job.mode === 'print' ? '已提交' : '完成' }[job.status]
  return mode + status + ' · ' + (job.partial ? '部分名单 · ' : '') + job.recordCount + ' 条'
}
</script>

<template>
  <div class="progress" role="status">
    <template v-if="history.state === 'history'">
      <p>{{ history.total ? '同一名单共 ' + history.total + ' 条可识别任务，按任务编号去重。' : '名单已匹配，暂无可识别的任务记录。' }}</p>
      <dl v-if="counts && history.total" aria-label="全部可识别任务">
        <div v-for="(label, key) in labels" :key="key" :class="{ active: counts[key] }">
          <dt>{{ label }}</dt><dd>{{ counts[key] }} 次</dd>
        </div>
      </dl>
      <p v-if="advice" class="advice">{{ advice }}</p>
      <p v-if="history.unknown">另有 {{ history.unknown }} 条记录范围或格式不明，请到批印坊核对。</p>
      <p v-if="history.total > 5">最近 5 条记录</p>
      <p v-for="(job, i) in history.recent" :key="i">{{ new Date(job.createdAt).toLocaleString('zh-CN') }} · {{ describe(job) }}</p>
      <p>记录反映当时的操作。试打、导出和提交打印均无法证明实际出纸，交付状态保持不变。</p>
    </template>
    <p v-else>{{ notes[history.state] || '未能核对进度，请确认本机批印坊和当前名单后重试。' }}</p>
  </div>
</template>

<style scoped>
.progress { margin-top: 10px; color: var(--text-secondary); }
dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(95px, 1fr)); gap: 6px; margin: 10px 0; }
dl div { padding: 8px 10px; background: var(--bg-secondary); border-radius: 8px; }
dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
p { margin: 4px 0; }
.active, .advice { color: var(--text-primary); }
.advice { border-inline-start: 3px solid var(--cinnabar, #b0392b); padding-inline-start: 10px; font-weight: 600; }
</style>
