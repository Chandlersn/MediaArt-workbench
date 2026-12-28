<template>
  <Modal
    :show="visible"
    title="欢迎使用媒体艺术智能工作台"
    size="medium"
    :close-on-overlay="false"
    @close="dismiss"
    @update:show="(v) => { if (!v) dismiss() }"
  >
    <div class="ob">
      <p class="ob-lead">
        先在「项目」里创建一场活动。选择「创建并导入报名」后，就能用 Excel 或 CSV 录入选手。
      </p>

      <ol class="ob-steps">
        <li v-for="(s, i) in steps" :key="s.name" class="ob-step">
          <span class="ob-index">{{ i + 1 }}</span>
          <div class="ob-body">
            <div class="ob-name">{{ s.name }}</div>
            <div class="ob-desc">{{ s.desc }}</div>
          </div>
        </li>
      </ol>

      <p class="ob-note">
        侧栏「常用」按办赛顺序排列。切到「全部」可找到资料配置、模板管理、打印中心和使用说明。
      </p>
    </div>

    <template #footer>
      <button class="btn-primary" @click="dismiss">开始使用</button>
    </template>
  </Modal>
</template>

<script setup>
import { ref, watch } from 'vue'
import Modal from './Modal.vue'
import { loadDashboard } from '../services/dashboard'

/**
 * 安装后首次使用的引导。
 *
 * 定位说明：这是「第一次使用」的一次性引导，**不是工作台页面里的常驻内容**。
 * 因此它挂在应用级（App.vue），只在「已登录 + 系统里一条数据都没有 + 用户还没看过」
 * 三个条件同时成立时出现；用户点掉之后写入 localStorage，不再打扰。
 * 已有数据的老用户不会看到（避免打扰），检查失败时也静默跳过（不影响正常使用）。
 */

const STORAGE_KEY = 'workbench_onboarding_done'

const props = defineProps({
  // 是否处于「可能出现引导」的状态：已登录，且不在公开页
  active: { type: Boolean, default: false }
})

const visible = ref(false)
let checked = false

const steps = [
  { name: '报名与资料', desc: '有选送机构时先在「机构」建档。合并报名表，核对重复项和缺件。' },
  { name: '赛事现场', desc: '按赛段编排、签到、记分。在「评奖与制证」中确认奖项并生成证书。' },
  { name: '证书管理', desc: '核对姓名、作品名和编号后，将名单交给批印坊排版打印，也可使用内置打印。' },
  { name: '证书交付', desc: '按收件机构打包，登记自取或寄送，收到确认后记录签收。' }
]

function isDone() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function markDone() {
  try {
    localStorage.setItem(STORAGE_KEY, '1')
  } catch {
    /* 隐私模式下 localStorage 可能不可用，忽略即可 */
  }
}

function dismiss() {
  visible.value = false
  markDone()
}

async function maybeShow() {
  if (checked || isDone()) return
  checked = true
  try {
    const { projectCount, organizationCount, playerCount } = await loadDashboard()
    if (!props.active) return
    if (projectCount || organizationCount || playerCount) {
      // 已有数据说明不是全新部署，直接标记为已看过，不再打扰
      markDone()
      return
    }
    // 受限账号看不到的模块不能视为空库。
    visible.value = [projectCount, organizationCount, playerCount].every(n => n === 0)
  } catch (e) {
    // 检查失败就不显示引导，绝不影响正常使用
    console.warn('首次使用引导检查跳过:', e)
  }
}

watch(
  () => props.active,
  (v) => {
    if (v) maybeShow()
    else {
      checked = false
      visible.value = false
    }
  },
  { immediate: true }
)
</script>

<style scoped>
.ob-lead {
  font-size: 14px;
  color: var(--text-secondary);
  line-height: 1.7;
  margin: 0 0 20px;
}

.ob-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.ob-step {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.ob-index {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--text-inverse);
  font-size: 13px;
  line-height: 24px;
  text-align: center;
}

.ob-body {
  flex: 1;
  min-width: 0;
}

.ob-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 2px;
}

.ob-desc {
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.6;
}

.ob-note {
  font-size: 12px;
  color: var(--text-tertiary);
  margin: 20px 0 0;
  padding-top: 14px;
  border-top: 1px solid var(--border-light);
  line-height: 1.6;
}
</style>
