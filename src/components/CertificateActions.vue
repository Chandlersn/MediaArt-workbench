<script setup>
import WorkspaceIcon from './WorkspaceIcon.vue'
import { ref, onMounted, onBeforeUnmount, onDeactivated } from 'vue'

const props = defineProps({ selected: { type: Number, default: 0 }, filtered: { type: Number, default: 0 }, total: { type: Number, default: 0 }, disabled: Boolean, pressReady: Boolean, canNumber: Boolean })
const emit = defineEmits(['handoff', 'sync', 'import', 'export-filtered', 'export-batch', 'rules', 'bulk-edit', 'bulk-delete'])
const root = ref(null)
const close = () => root.value?.querySelectorAll('details[open]').forEach(menu => { menu.open = false })
const outside = event => { if (!root.value?.contains(event.target)) close() }
const act = name => { close(); emit(name) }
const blockMenu = (event, unavailable) => { if (unavailable) event.preventDefault() }
const openExport = event => blockMenu(event, props.disabled || !props.total)
function handoff(direct) {
  close()
  emit('handoff', direct)
}
// 批量操作菜单：没有勾选任何证书时不允许展开
const openBulk = event => blockMenu(event, props.disabled || !props.selected)
function leaveActions(event) {
  if (event.relatedTarget && !root.value?.contains(event.relatedTarget)) close()
}
function closeAndFocus() {
  const open = root.value?.querySelector('details[open]')
  if (!open) return
  open.open = false
  open.querySelector('summary')?.focus()
}
const menuOpened = event => {
  if (event.target.open) {
    const menu = event.target.querySelector('.menu-items')
    menu.style.removeProperty('--shift')
    const rect = menu.getBoundingClientRect()
    const shift = Math.max(8 - rect.left, Math.min(0, window.innerWidth - 8 - rect.right))
    menu.style.setProperty('--shift', shift + 'px')
  }
  if (event.target.open) root.value?.querySelectorAll('details[open]').forEach(menu => {
    if (menu !== event.target) menu.open = false
  })
}
onMounted(() => document.addEventListener('pointerdown', outside))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside))
onDeactivated(close)
</script>

<template>
  <div ref="root" class="certificate-actions" @keydown.esc="closeAndFocus" @focusout="leaveActions">
    <button class="action btn-secondary" :disabled="disabled" @click="act('import')"><WorkspaceIcon name="upload" :size="16" />导入台账</button>
    <button class="action btn-secondary" :disabled="disabled" @click="act('sync')"><WorkspaceIcon name="team" :size="16" />从选手同步</button>
    <details class="action-menu" @toggle="menuOpened">
      <summary class="btn-secondary" :aria-disabled="disabled || !total" @click="openExport">导出台账<WorkspaceIcon name="expand" :size="15" /></summary>
      <div class="menu-items">
        <button :disabled="disabled || !filtered" @click="act('export-filtered')">当前筛选结果 <span>{{ filtered }} 份</span></button>
        <button :disabled="disabled || !total" @click="act('export-batch')">当前整个批次 <span>{{ total }} 份</span></button>
        <button :disabled="disabled || !(filtered || selected)" @click="handoff(false)">批印坊名单 <span>Excel 单表</span></button>
      </div>
    </details>
    <button v-if="canNumber" class="action btn-secondary" :disabled="disabled" @click="act('rules')"><WorkspaceIcon name="sliders" :size="16" />编号规则</button>
    <button class="action primary btn-primary" :disabled="disabled || !(selected || filtered)"
      :title="pressReady ? '核对名单后由本机确认交接' : '先核对名单，可下载单表到批印坊导入'"
      @click="handoff(pressReady)"><WorkspaceIcon name="print" :size="16" />交给批印坊</button>
    <details v-if="selected" class="action-menu" @toggle="menuOpened">
      <summary class="btn-secondary" :aria-disabled="disabled || !selected" @click="openBulk">批量操作{{ selected ? `（${selected}）` : '' }}<WorkspaceIcon name="expand" :size="15" /></summary>
      <div class="menu-items">
        <button :disabled="disabled || !selected" @click="act('bulk-edit')">批量修改字段 <span>{{ selected }} 份</span></button>
        <button class="danger" :disabled="disabled || !selected" @click="act('bulk-delete')">批量删除 <span>{{ selected }} 份</span></button>
      </div>
    </details>
  </div>
</template>

<style scoped>
.certificate-actions { display: contents; }
.action-menu { position:relative; }
summary { list-style:none; }
summary::-webkit-details-marker { display:none; }
details[open] summary { color:var(--accent); border-color:var(--accent); }
details[open] summary svg { transform:rotate(180deg); }
.menu-items {
  position:absolute; right:0; top:calc(100% + 6px); z-index:30;
  transform:translateX(var(--shift, 0px));
  background:var(--surface); color:var(--text-primary); border:1px solid var(--border);
  border-radius:12px; padding:5px; width:min(228px, calc(100vw - 16px)); box-shadow:var(--shadow-lg);
}
.menu-items button { border: 0; background: transparent; color: var(--text-primary); display: flex; justify-content: space-between; gap: 16px; padding: 10px; width: 100%; text-align: left; cursor: pointer; border-radius: 5px; font-size: 13px; }
.menu-items button:disabled { opacity:.54; cursor:not-allowed; }
.menu-items button:enabled:hover, .menu-items button:focus-visible { background: var(--bg-secondary); }
.menu-items span { color: var(--text-secondary); }
.menu-items button.danger { color: var(--danger, #d9534f); }
.menu-items button.danger:hover, .menu-items button.danger:focus-visible { background: var(--danger-light, rgba(217, 83, 79, 0.08)); }
</style>
