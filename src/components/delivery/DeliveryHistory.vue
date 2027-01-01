<template>
  <section class="dl-box">
    <div class="dl-line dl-filter">
      <input v-model.trim="query" type="search" placeholder="机构、运单号、姓名或证书号" aria-label="搜索交付记录">
      <select v-model="status" aria-label="交付状态">
        <option value="">全部交付记录</option>
        <option v-for="(label, key) in deliveryStates" :key="key" :value="key">{{ label }}</option>
        <option value="changed">台账有变化</option>
      </select>
      <small>按登记时间倒序显示 · 作废单保留备查</small>
    </div>
    <article v-for="r in shown" :key="r.id" class="dl-record">
      <div class="dl-line">
        <span class="dl-state" :class="r.status">{{ deliveryStates[r.status] }}</span>
        <h3>{{ r.receivingOrg }}</h3>
        <strong>{{ r.manifest.length }} 份</strong>
        <span>{{ r.method === 'courier' ? r.carrier + ' · ' + r.tracking : '现场自取' }}</span>
        <span v-if="r.contact">{{ r.contact }}</span>
        <span v-if="r.manifest.some(c => c.changed)" class="dl-warning">台账有变化</span>
        <span class="dl-spacer"></span>
        <button class="dl-link" :aria-expanded="open === r.id" @click="toggle(r.id)">{{ open === r.id ? '收起明细' : '查看明细' }}</button>
        <button v-if="editable && r.status === 'sent'" class="btn-primary btn-sm" :disabled="disabled" @click="emit('update', r, 'receive')">登记签收</button>
      </div>
      <div class="dl-line dl-times">
        <small>登记于 {{ localTime(r.sentAt) }} · {{ r.actor }}</small>
        <small v-if="r.receivedAt">签收于 {{ localTime(r.receivedAt) }}</small>
        <small v-if="r.cancelledAt">作废于 {{ localTime(r.cancelledAt) }}</small>
      </div>
      <template v-if="open === r.id">
        <div class="dl-line">
          <small>交付单号 {{ r.id }} · {{ r.sessionName }}</small>
          <button v-if="editable && r.status !== 'cancelled'" class="dl-link dl-warning dl-spacer"
            :disabled="disabled" @click="emit('update', r, 'cancel')">作废此单</button>
        </div>
        <p v-if="r.note">备注 {{ r.note }}</p>
        <div class="dl-table">
          <table>
            <thead><tr><th>证书号</th><th>姓名</th><th>选送机构</th><th>阶段 / 奖项</th><th>作品</th><th>台账核对</th></tr></thead>
            <tbody>
              <tr v-for="c in r.manifest.slice((detailPage - 1) * 30, detailPage * 30)" :key="c.certNumber">
                <td>{{ c.certNumber }}
                  <details>
                    <summary>交付时的证书</summary>
                    <div v-for="key in certificateKeys" :key="key" class="dl-field">
                      <small>{{ fieldLabel(key) }}</small>{{ (c[key] ?? '未留存') || '空白' }}
                    </div>
                  </details>
                </td><td>{{ c.playerName }}</td><td>{{ c.orgName }}</td>
                <td>{{ c.certRound }} · {{ c.award }}</td><td>{{ c.workName || '—' }}</td>
                <td class="dl-compare">
                  <template v-if="r.status === 'cancelled'">已作废</template>
                  <template v-else>
                    <span v-if="c.changed" class="dl-warning">台账有变化</span>
                    <span v-else>{{ unrecordedFields(c).length ? '已留存字段一致' : '一致' }}</span>
                    <small v-for="line in deliveryDifferences(c, r.receivingOrg)" :key="line">{{ line }}</small>
                    <small v-if="unrecordedFields(c).length">旧单未留存{{ unrecordedFields(c).map(fieldLabel).join('、') }}</small>
                  </template>
                  <small v-if="c.reviewedResult">交付时已核对原证</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <PageStrip v-if="r.manifest.length > 30" v-model:page="detailPage" :count="r.manifest.length" :size="30" />
      </template>
    </article>
    <p v-if="!filtered.length" class="dl-empty">{{ records.length ? '本批次没有符合筛选条件的交付单' : '本批次暂无交付记录' }}</p>
    <PageStrip v-model:page="page" :count="filtered.length" :size="size" />
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import PageStrip from '../intake/PageStrip.vue'
import { matchesDelivery, deliveryStates, localTime, fieldLabel, unrecordedFields, deliveryDifferences } from '../../utils/delivery.js'
import { certificateKeys } from '../../utils/certificateFields.js'

const props = defineProps({ records: Array, status: String, editable: Boolean, disabled: Boolean })
const emit = defineEmits(['update', 'update:status'])
const status = computed({
  get: () => props.status,
  set: value => emit('update:status', value)
})
const query = ref('')
const open = ref('')
const page = ref(1)
const detailPage = ref(1)
const size = 12
const filtered = computed(() => props.records.filter(r => matchesDelivery(r, status.value, query.value)))
const shown = computed(() => filtered.value.slice((page.value - 1) * size, page.value * size))
watch([status, query], () => { page.value = 1 })
function toggle(id) {
  detailPage.value = 1
  open.value = open.value === id ? '' : id
}
</script>
