<template>
  <section class="form-section" aria-label="按场景新建">
    <h3>准备办什么活动？</h3>
    <div class="scenes">
      <button
        v-for="item in projectScenes"
        :key="item.type"
        type="button"
        :disabled="busy"
        :aria-label="item.title"
        :aria-describedby="'stages-' + item.icon"
        :aria-pressed="scene?.type === item.type"
        @click="emit('select', item.type)"
      >
        <strong>
          <WorkspaceIcon :name="item.icon" />
          {{ item.title }}
          <WorkspaceIcon v-if="scene?.type === item.type" name="done" :size="16" />
        </strong>
        <small :id="'stages-' + item.icon">{{ item.stages.join(' → ') }}</small>
      </button>
    </div>
    <div class="scene-info">
      <p role="status">
        <template v-if="scene">
          {{ customStages ? '保留手动设置的阶段。' : '已设置本项目的阶段。' }}
          <template v-if="fieldNames.length">可选填{{ fieldNames.join('、') }}。</template>
          <template v-if="limited">已达 100 个字段上限，部分选填项未添加。</template>
        </template>
        <template v-else-if="customStages"
          >选择活动会保留手动设置的阶段，补充对应的选填项。</template
        >
        <template v-else
          >选择活动可带入类型、阶段和选填项。也可直接在下方选择类型，沿用通用设置。</template
        >
      </p>
      <template v-if="scene">
        <button v-if="fieldNames.length" type="button" :disabled="busy" @click="emit('fields')">
          填写选填项
        </button>
        <button
          type="button"
          :disabled="busy"
          title="保留类型、已填内容和手动设置的阶段"
          @click="emit('clear')"
        >
          取消套用
        </button>
      </template>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { projectScenes } from '../utils/projectScenes.js'
import { fieldKey } from '../utils/extraFields.js'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({
  scene: Object,
  rows: { type: Array, required: true },
  limited: Boolean,
  customStages: Boolean,
  busy: Boolean
})
const emit = defineEmits(['select', 'clear', 'fields'])
const fieldNames = computed(() => {
  const keys = new Set(props.scene?.fields.map(field => fieldKey(field.name)))
  return props.rows.filter(row => keys.has(fieldKey(row.name))).map(row => row.name)
})
</script>

<style scoped>
.scenes {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}
.scenes button {
  display: grid;
  align-content: start;
  gap: 6px;
  padding: 14px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  text-align: left;
  cursor: pointer;
  color: var(--text-primary);
}
.scenes button:hover,
.scenes button:focus-visible,
.scenes button[aria-pressed='true'] {
  border-color: var(--accent);
}
.scenes button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-light);
}
.scenes strong {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
}
.scenes svg {
  flex-shrink: 0;
  color: var(--accent);
}
.scenes svg + svg {
  margin-left: auto;
}
.scenes small,
.scene-info {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.scene-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-top: 10px;
}
.scene-info p {
  margin: 0;
  flex: 1 1 360px;
}
.scene-info button {
  font-size: inherit;
  color: var(--accent);
  border: 0;
  background: transparent;
  padding: 3px 0;
  cursor: pointer;
}
.scene-info button:hover {
  text-decoration: underline;
}
@media (max-width: 1080px) {
  .scenes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
}
@media (max-width: 520px) {
  .scenes button {
    padding: 10px;
  }
  .scenes strong {
    font-size: 14px;
    gap: 4px;
  }
  .scenes small {
    font-size: 12px;
  }
}
</style>
