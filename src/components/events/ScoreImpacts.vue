<template>
  <dialog ref="dialog" aria-labelledby="score-review-title" @cancel.prevent="emit('cancel')">
    <h2 id="score-review-title">核对改分对证书的影响</h2>
    <p>本次操作会改变 {{ impacts.length }} 份已生成证书对应的成绩或组内名次。证书保留原样，请在保存后回到「评奖与制证」复核。</p>
    <div class="ev-table" tabindex="0">
      <table aria-label="受影响的证书">
        <thead><tr><th>出场号</th><th>姓名</th><th>成绩</th><th>组内名次</th><th>已发奖项</th><th>证书编号</th></tr></thead>
        <tbody>
          <tr v-for="item in impacts" :key="JSON.stringify([item.sessionId, item.certNumber])">
            <td class="ev-no">{{ item.number }}</td>
            <td>{{ item.name }}</td>
            <td>{{ scoreText(item.score) || '—' }}<b v-if="item.score !== item.nextScore"> → {{ scoreText(item.nextScore) || '—' }}</b></td>
            <td>{{ item.rank ?? '—' }}<b v-if="item.rank !== item.nextRank"> → {{ item.nextRank ?? '—' }}</b></td>
            <td>{{ item.award || '—' }}</td>
            <td>{{ item.certNumber }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <footer class="ev-line">
      <button type="button" class="btn-secondary" autofocus @click="emit('cancel')">返回修改</button>
      <button type="button" class="btn-primary" @click="emit('confirm')">确认影响并保存成绩</button>
    </footer>
  </dialog>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { scoreText } from '../../utils/eventDay.js'

defineProps({ impacts: Array })
const emit = defineEmits(['cancel', 'confirm'])
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<style scoped>
dialog {
  width:min(820px,94vw); max-height:90dvh; margin:auto; box-sizing:border-box; padding:20px;
  color:var(--ev-text); background:var(--ev-bg); border:1px solid var(--ev-line); border-radius:14px;
}
dialog::backdrop { background:var(--overlay, rgb(15 23 42 / .48)); }
h2 { font-size:18px; }
footer { justify-content:flex-end; margin-top:16px; }
.ev-table { max-height:45vh; }
.ev-table td:last-child { white-space:normal; }
b { color:var(--warning-text,#ab6406); white-space:nowrap; }
</style>
