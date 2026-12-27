<template>
  <div v-if="records.length || failed" class="detail-section player-events">
    <h3>现场记录</h3>
    <div v-if="failed" role="alert">读取现场记录失败 <button class="btn-secondary btn-sm" @click="load">重试</button></div>
    <RouterLink v-for="r in records" :key="JSON.stringify([r.projectId, r.stage])"
      :to="{ path: '/events', query: { project: r.projectId, stage: r.stage } }">
      <div>
        <b>{{ r.projectName }} · {{ r.stage }}</b>
        <small>{{ slotTime(r, r.position - 1) }} · {{ r.venue }} · {{ String(r.position).padStart(3, '0') }} 号</small>
      </div>
      <span>{{ attendanceNames[r.attendance] }}</span>
      <strong v-if="r.score != null">{{ scoreText(r.score) }} 分</strong>
      <span v-if="r.advancedTo">已晋级 · {{ r.advancedTo }}</span>
    </RouterLink>
  </div>
</template>
<script setup>
import { onMounted, ref } from 'vue'
import { fetchWithAuth } from '../../services/http.js'
import { attendanceNames, slotTime, scoreText } from '../../utils/eventDay.js'

const props = defineProps({ playerId: { type: String, required: true } })
const records = ref([])
const failed = ref(false)
async function load() {
  failed.value = false
  try {
    const res = await fetchWithAuth('/api/data/events?playerId=' + encodeURIComponent(props.playerId))
    if (res.status === 403) return
    if (!res.ok) throw new Error('加载失败')
    records.value = (await res.json()).records
  } catch { failed.value = true }
}
onMounted(load)
</script>
<style scoped>
.player-events a { display:flex; align-items:center; flex-wrap:wrap; gap:16px; padding:12px 0; text-decoration:none; color:var(--text-primary,#1e3045); border-bottom:1px solid var(--border-color,#ddd); }
.player-events a div { flex:1 1 200px; }
.player-events a:hover, .player-events strong { color:var(--accent,#2860c2); }
.player-events small { display:block; margin-top:5px; color:var(--text-secondary,#657581); }
</style>
