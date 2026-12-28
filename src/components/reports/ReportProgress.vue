<template>
  <section class="progress-grid" aria-label="项目进度">
    <article v-if="p" class="metric">
      <header>
        <h3><span class="glyph"><WorkspaceIcon name="stage" /></span>赛事进度</h3>
        <RouterLink :to="{ path: '/events', query: { project } }">赛事现场<WorkspaceIcon name="next" :size="14" /></RouterLink>
      </header>
      <div class="numbers">
        <div>
          <span>当前报名</span>
          <RouterLink :to="{ path: '/players', query: { project } }"><b>{{ num(p.registered) }}</b> 人</RouterLink>
        </div>
        <div><span>待编排</span><strong>{{ num(p.unscheduled) }}</strong></div>
        <div><span>累计编排</span><strong>{{ num(p.scheduled) }}</strong></div>
        <div><span>已记分</span><strong>{{ num(p.scored) }}</strong></div>
      </div>
      <div class="caption">
        <span>出勤确认进度</span><b>{{ percent(p.present + p.absent, p.scheduled) }}</b>
      </div>
      <div class="track" aria-hidden="true">
        <i v-for="bar in bars" :key="bar.key" :class="bar.key" :style="{ flexGrow: p[bar.key] }"></i>
      </div>
      <div class="legend">
        <span v-for="bar in bars" :key="bar.key"><i :class="bar.key"></i>{{ bar.name }} {{ num(p[bar.key]) }}</span>
        <span>单位为人次</span>
      </div>
    </article>
    <article class="metric" :class="{ wide: !p }">
      <header>
        <h3><span class="glyph green"><WorkspaceIcon name="parcel" /></span>证书交付</h3>
        <span class="batch-count">{{ c.batches.length }} 个批次</span>
      </header>
      <div class="delivery-content">
        <div class="wheel" :style="{ '--share': (c.active ? c.received / c.active : 0) + 'turn' }">
          <div><b>{{ percent(c.received, c.active) }}</b><span>签收率</span></div>
        </div>
        <div class="delivery-stats">
          <div class="total">有效证书 <b>{{ num(c.active) }}</b> 份</div>
          <div v-for="item in states" :key="item.key" class="state">
            <span><i :class="item.key"></i>{{ item.name }}</span><strong>{{ num(c[item.key]) }}</strong>
          </div>
        </div>
      </div>
    </article>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import WorkspaceIcon from '../WorkspaceIcon.vue'
import { percent } from '../../utils/projectReport.js'

const props = defineProps({ report: { type: Object, required: true }, project: { type: String, required: true } })
const p = computed(() => props.report.participation)
const c = computed(() => props.report.certificates)
const num = value => value.toLocaleString('zh-CN')
const bars = [{ key: 'present', name: '已到场' }, { key: 'absent', name: '缺席' }, { key: 'pending', name: '待确认' }]
const states = [
  { key: 'received', name: '已签收' }, { key: 'sent', name: '待签收' },
  { key: 'ready', name: '待交付' }, { key: 'unpacked', name: '待打包' }, { key: 'missingOrg', name: '缺收件机构' }
]
</script>

<style scoped>
.progress-grid {
  --green:var(--teal); --gray:color-mix(in srgb,var(--text-secondary) 18%,var(--surface));
  display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; margin-bottom:16px;
}
.metric {
  min-width:0; background:var(--surface); border:1px solid var(--border); border-radius:16px;
  box-shadow:var(--shadow-sm); padding:19px 22px; animation:wb-rise .28s var(--wb-ease);
}
.wide { grid-column:1/-1; }
header,h3,header a,.caption,.legend,.legend span,.delivery-content,.state,.state span {
  display:flex; align-items:center; gap:7px;
}
header,.caption,.state { justify-content:space-between; }
header { margin-bottom:18px; }
h3 { font-size:16px; margin:0; gap:9px; }
.glyph { width:32px; height:32px; background:var(--accent-light); color:var(--accent); border-radius:10px; display:grid; place-items:center; }
.green { color:var(--green); background:color-mix(in srgb,var(--green) 12%,var(--surface)); }
a { color:var(--accent); font-size:13px; font-weight:600; text-decoration:none; gap:2px; }
a:hover { text-decoration:underline; }
.numbers { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; }
.numbers span,.batch-count,.legend,.delivery-content,.caption { color:var(--text-secondary); font-size:13px; }
.numbers span,.numbers strong { display:block; }
.numbers strong,.numbers b,.total b,.wheel b { font-weight:700; font-size:clamp(22px,1.9vw,30px); letter-spacing:-.025em; line-height:1.42; overflow-wrap:anywhere; }
.caption { margin:16px 0 8px; }
.caption b { color:var(--text-primary); font-size:14px; }
.track { display:flex; width:100%; height:9px; background:var(--gray); border-radius:7px; overflow:hidden; }
.track i { flex-basis:0; transition:flex-grow .45s var(--wb-ease); }
.legend { gap:8px 15px; flex-wrap:wrap; font-size:12px; margin-top:10px; }
.legend span:last-child { margin-left:auto; }
.legend i,.state i { width:8px; height:8px; border-radius:50%; flex-shrink:0; }
.present,.sent { background:var(--accent); }
.received { background:var(--green); }
.absent,.missingOrg { background:var(--amber); }
.pending,.unpacked { background:var(--gray); }
.ready { background:var(--violet); }
.delivery-content { justify-content:space-evenly; gap:clamp(18px,2.5vw,40px); }
.wheel {
  flex-shrink:0; width:clamp(108px,9vw,144px); aspect-ratio:1; border-radius:50%; padding:12px;
  background:conic-gradient(var(--green) var(--share),var(--gray) 0);
}
.wheel div { width:100%; height:100%; border-radius:50%; background:var(--surface); display:grid; align-content:center; justify-items:center; }
.wheel b,.total b,.state strong { color:var(--text-primary); }
.delivery-stats { flex:1; display:grid; gap:9px 24px; grid-template-columns:repeat(2,minmax(0,1fr)); }
.state strong { font-size:15px; }
.state:last-child,.total { grid-column:1/-1; }
.state:last-child { padding-top:7px; border-top:1px solid var(--border); }
.total b { margin:0 3px; }
@media(max-width:1250px) {
  .metric { padding:16px; }
  .delivery-stats { gap:9px 14px; }
  .delivery-content { gap:16px; }
}
@media(max-width:1090px) {
  .progress-grid { grid-template-columns:minmax(0,1fr); }
}
@media(max-width:500px) {
  .metric { padding:14px; }
  .wheel { width:82px; padding:8px; }
  .wheel b { font-size:18px; }
  .delivery-stats { grid-template-columns:minmax(0,1fr); gap:5px; }
  .delivery-content { gap:26px; }
  .legend span:last-child { display:none; }
  .legend { gap:6px 9px; }
  .numbers span { font-size:12px; }
}
</style>
