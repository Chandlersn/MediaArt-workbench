<template>
  <section class="starter" aria-label="上手指引">
    <div v-if="empty && create" class="first">
      <header>
        <h3>先建一个项目</h3>
        <p>选比赛、培训、演出或展览，系统会准备好常用阶段和表单。填好名称即可开始。</p>
      </header>
      <div class="choices">
        <RouterLink class="choice" to="/projects/new?next=guide">
          <span class="icon"><WorkspaceIcon name="plus" :size="23" /></span>
          <span
            ><strong>新建项目</strong
            ><small>先安排活动，之后可逐个添加选手或导入名单。</small></span
          >
          <WorkspaceIcon name="arrow" :size="17" />
        </RouterLink>
        <RouterLink v-if="canImport" class="choice" to="/projects/new?next=intake">
          <span class="icon import"><WorkspaceIcon name="upload" :size="22" /></span>
          <span
            ><strong>已有报名表</strong
            ><small>建好项目后直接选择 Excel 或 CSV，核对后再导入。</small></span
          >
          <WorkspaceIcon name="arrow" :size="17" />
        </RouterLink>
      </div>
    </div>
    <div v-else-if="empty" class="first">
      <h3>当前没有可选项目</h3>
      <p>可以先办理下方工作。如需创建项目，请联系管理员开通项目编辑权限。</p>
    </div>
    <div class="other">
      <header class="section-title">
        <h3>常用操作</h3>
        <button
          v-if="shortcuts.length > limit"
          :aria-expanded="showAll"
          aria-controls="quick-actions"
          @click="showAll = !showAll"
        >
          {{ showAll ? '收起' : '更多操作'
          }}<WorkspaceIcon :name="showAll ? 'expand' : 'next'" :size="14" />
        </button>
      </header>
      <div class="shortcuts" id="quick-actions">
        <RouterLink v-for="item in displayed" :key="item.name" :to="item.to">
          <WorkspaceIcon :name="item.icon" :size="19" />
          <span>{{ item.name }}</span>
          <WorkspaceIcon name="next" :size="14" />
        </RouterLink>
      </div>
      <div class="guide-foot">
        <p>在顶部搜索“报销”“签到”或“找文件”就能直达相关页面。个人待办和日程在「完整概览」里。</p>
        <button v-if="canImport" @click="practice = true">
          <WorkspaceIcon name="check" :size="15" />用示例练习查重
        </button>
      </div>
    </div>
    <RegistrationPractice v-if="practice" @close="practice = false" />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { useUserStore } from '../stores/user.js'
import { activityFor, usesScores } from '../utils/homeGuide.js'

const props = defineProps({
  empty: Boolean,
  project: { type: String, default: '' },
  create: Boolean,
  canImport: Boolean,
  scope: { type: Object, required: true }
})
const users = useUserStore()
const RegistrationPractice = defineAsyncComponent(() => import('./intake/RegistrationPractice.vue'))
const practice = ref(false)
const limit = 5
const showAll = ref(false)
watch(
  () => props.project,
  () => {
    showAll.value = false
  }
)
const view = module => users.can(module, 'view')
const scoped = (path, query = {}) => ({
  path,
  query: { ...query, project: props.project || undefined }
})
const shortcuts = computed(() => {
  const { type, closed, hasPlayers, hasCertificates, stage } = props.scope
  const activity = activityFor(type)
  const roster = props.project && hasPlayers && view('players') && view('organizations')
  const canAdd = roster && !closed && props.canImport && props.scope.canImport
  return [
    roster && { name: activity?.roster || '选手名单', icon: 'team', to: scoped('/players') },
    roster &&
      !closed && {
        name: activity?.venue || '签到与记分',
        icon: usesScores(type) ? 'stage' : 'check',
        to: scoped('/events', { stage: stage || undefined })
      },
    canAdd && { name: '导入报名表', icon: 'upload', to: scoped('/intake') },
    props.project &&
      view('finances') && { name: '核算成本与报销', icon: 'chart', to: scoped('/finance/costs') },
    props.project &&
      (hasPlayers || hasCertificates) && {
        name: activity?.certificate || '管理证书',
        icon: 'award',
        to: { path: '/certificates', query: { projectId: props.project } }
      },
    canAdd && {
      name: '添加' + (activity?.person || '选手'),
      icon: 'user',
      to: scoped('/players/new')
    },
    view('finances') &&
      users.can('finances', 'edit') && {
        name: '记一笔支出',
        icon: 'finance',
        to: scoped('/finance/new', { type: '支出' })
      },
    view('organizations') &&
      users.can('organizations', 'edit') && {
        name: '添加合作机构',
        icon: 'building',
        to: '/organizations/new'
      },
    view('resources') && { name: '查找归档文件', icon: 'archive', to: '/archive' },
    view('knowledge') && { name: '管理业务资料', icon: 'book', to: '/libraries' },
    { name: '使用说明', icon: 'help', to: '/guide' }
  ].filter(Boolean)
})
const displayed = computed(() =>
  showAll.value ? shortcuts.value : shortcuts.value.slice(0, limit)
)
</script>

<style scoped>
.starter {
  display: grid;
  gap: var(--desk-gap);
  margin-top: var(--desk-gap);
}
.first,
.other {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--desk-radius);
  padding: 22px;
}
h3 {
  font-size: 17px;
  margin: 0;
}
.first h3 {
  font-size: 20px;
}
.guide-foot,
.guide-foot button,
.section-title,
.section-title button {
  display: flex;
  align-items: center;
  gap: 6px;
}
.guide-foot,
.section-title {
  justify-content: space-between;
}
.guide-foot {
  flex-wrap: wrap;
}
.guide-foot p {
  margin: 0;
}
.guide-foot button,
.section-title button {
  border: 0;
  background: none;
  cursor: pointer;
  color: var(--accent);
  padding: 4px;
  font-size: 13px;
}
p,
small {
  color: var(--text-secondary);
  line-height: 1.65;
  font-size: 13px;
  margin: 8px 0 0;
}
.first p {
  font-size: 14px;
}
.choices,
.shortcuts {
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  margin-top: 18px;
}
.choice,
.shortcuts a {
  display: flex;
  gap: 14px;
  align-items: center;
  min-width: 0;
  border-radius: 14px;
  border: 1px solid var(--border);
  padding: 20px;
  color: inherit;
  text-decoration: none;
  transition:
    background 0.15s,
    border-color 0.15s;
}
.choice:first-child {
  background: color-mix(in srgb, var(--accent) 5%, var(--surface));
  border-color: color-mix(in srgb, var(--accent) 28%, var(--border));
}
.choice > span:nth-child(2),
.shortcuts span {
  flex: 1;
  min-width: 0;
}
.icon {
  display: grid;
  place-items: center;
  flex: none;
  color: var(--accent);
  background: var(--accent-light);
  width: 44px;
  height: 44px;
  border-radius: 14px;
}
.icon.import {
  color: var(--success);
  background: var(--success-light);
}
strong {
  display: block;
  font-size: 17px;
}
small {
  display: block;
  margin-top: 4px;
}
.shortcuts {
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 195px), 1fr));
  gap: 10px;
  margin: 14px 0;
}
.shortcuts a {
  padding: 14px;
  border-radius: 10px;
  gap: 10px;
}
.shortcuts svg:first-child,
.choice > svg {
  color: var(--accent);
}
.shortcuts svg:last-child {
  color: var(--text-secondary);
}
.starter a:hover,
.starter a:focus-visible {
  border-color: var(--accent);
  background: var(--accent-light);
}
@media (max-width: 620px) {
  .first,
  .other {
    padding: 16px;
  }
  .choice {
    padding: 14px;
    gap: 10px;
  }
  .shortcuts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .shortcuts a {
    padding: 12px 8px;
    gap: 6px;
    font-size: 13px;
  }
  .shortcuts svg:last-child {
    display: none;
  }
  .icon {
    width: 34px;
    height: 34px;
    border-radius: 10px;
  }
}
</style>
