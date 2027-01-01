<template>
  <div class="next-step" aria-live="polite">
    <div>
      <small>
        <template v-if="scene"
          ><WorkspaceIcon :name="scene.icon" :size="15" />{{ scene.type }} ·
        </template>
        {{ label }}
      </small>
      <h4>{{ step.title }}</h4>
      <p>{{ step.hint }}</p>
    </div>
    <div class="next-actions">
      <RouterLink
        v-if="step.showEntry"
        class="btn-secondary"
        :to="{ path: '/players/new', query: { project } }"
        >手动添加{{ step.person }}</RouterLink
      >
      <RouterLink class="btn-primary" :to="step.to"
        >{{ step.action }}<WorkspaceIcon name="arrow" :size="15"
      /></RouterLink>
    </div>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { useUserStore } from '../stores/user.js'
import {
  activityFor,
  finishedProject,
  singleStage,
  suggestedTask,
  usesScores
} from '../utils/homeGuide.js'
import { sceneFor } from '../utils/projectScenes.js'
import { taskLink } from '../utils/taskNavigation.js'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({
  project: { type: String, required: true },
  type: String,
  status: String,
  report: { type: Object, required: true },
  tasks: { type: Array, required: true },
  canImport: Boolean
})
const users = useUserStore()
const scene = computed(() => sceneFor(props.type))
const label = computed(() => (finishedProject(props.status) ? '项目收尾' : '建议下一步'))
const step = computed(() => {
  const { project, type, status, report, canImport, tasks } = props
  const activity = activityFor(type)
  const closed = finishedProject(status)
  const p = report.participation
  const view = { path: '/reports', query: { project } }
  const editEvents = users.can('projects', 'edit') && users.can('players', 'edit')
  const t = suggestedTask(tasks, status, type)
  if (t) {
    const readOnly =
      (t.type === '赛段' && !editEvents) ||
      (t.type === '报名' && !canImport) ||
      (['证书', '交付'].includes(t.type) && !users.can('projects', 'edit'))
    return {
      title: t.scope + ' · ' + t.value + ' ' + t.unit + t.name,
      hint: readOnly ? '可在对应页面查看明细，修改请联系项目负责人。' : t.hint,
      to: taskLink(t.target, 'desk'),
      action: readOnly ? '查看明细' : t.label
    }
  }
  if (closed)
    return {
      title: '项目' + status,
      hint:
        users.can('knowledge', 'edit') && users.can('knowledge', 'view')
          ? '到项目看板核对结果，也可以记录这次活动的复盘。'
          : '到项目看板查看报名、现场与证书汇总。',
      action: '查看项目总结',
      to: view
    }
  if (p?.registered === 0 && canImport && !report.certificates.active) {
    return {
      title: activity ? '准备' + activity.roster : '把选手加入这个项目',
      hint: activity?.person
        ? '有 Excel 或 CSV 就导入名单，人数少也可以手动添加。'
        : '导入 Excel 或 CSV，把选手加入这个项目。人数少也可以手动添加。',
      person: activity?.person || '选手',
      showEntry: true,
      action: '导入报名表',
      to: { path: '/intake', query: { project } }
    }
  }
  if (type === '展览活动' && p?.registered) {
    return {
      title: '核对参展资料',
      hint: '按阶段查看参展人员的资料，向机构收集缺少的文件。',
      action: '查看资料清单',
      to: {
        path: '/intake',
        query: { project, stage: singleStage(p) || undefined, tab: 'reminders' }
      }
    }
  }
  if (['培训活动', '艺术展演'].includes(type) && p?.scheduled) {
    const stage = singleStage(p)
    return {
      title: (type === '培训活动' ? '课堂考勤' : '演出签到') + ' · 到场 ' + p.present + ' 人次',
      hint: stage
        ? '核对签到记录，现场页面还可以导出签到表。'
        : '在项目看板中分阶段核对到场与缺席人数。',
      action: stage ? '查看签到表' : '打开看板',
      to: stage ? { path: '/events', query: { project, stage, tab: 'attendance' } } : view
    }
  }
  const stages = p?.stages.filter(s => s.name && s.scored > 0) || []
  if (
    usesScores(type) &&
    !report.certificates.active &&
    stages.length === 1 &&
    stages[0].registered
  ) {
    return {
      title: stages[0].name + ' · 核对成绩',
      hint: '查看排名，确认本轮结果。',
      action: '查看排名',
      to: { path: '/events', query: { project, stage: stages[0].name, tab: 'results' } }
    }
  }
  return {
    title: '查看项目进度',
    hint: '看板按赛段和批次汇总本项目的工作。',
    action: '打开看板',
    to: view
  }
})
</script>
<style scoped>
.next-step {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 20px;
  margin-top: 16px;
  background: color-mix(in srgb, var(--accent) 6%, var(--surface));
  border: 1px solid color-mix(in srgb, var(--accent) 22%, var(--border));
  border-radius: 14px;
  overflow-wrap: anywhere;
}
.next-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
small {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}
h4 {
  font-size: 19px;
  margin: 6px 0;
  line-height: 1.45;
}
p {
  color: var(--text-secondary);
  line-height: 1.6;
  margin: 0;
}
@media (max-width: 620px) {
  .next-step {
    padding: 14px;
  }
  .next-actions {
    width: 100%;
    flex-direction: column-reverse;
    align-items: stretch;
  }
}
</style>
