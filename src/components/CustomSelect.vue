<template>
  <div class="custom-select" ref="selectRef">
    <div
      class="custom-select-trigger"
      :class="{ 'is-active': isOpen, 'is-disabled': disabled }"
      ref="trigger"
      role="combobox"
      :aria-label="ariaLabel || placeholder"
      :aria-expanded="isOpen"
      :aria-disabled="disabled"
      :aria-controls="isOpen ? listId : undefined"
      :aria-activedescendant="isOpen && activeIndex >= 0 ? optionId(activeIndex) : undefined"
      :tabindex="disabled ? -1 : 0"
      @click="toggle"
      @keydown="handleKey"
      @blur="isOpen = false"
    >
      <span class="custom-select-value" :class="{ 'is-placeholder': !modelValue }">
        {{ displayValue || placeholder }}
      </span>
      <span class="custom-select-arrow">
        <WorkspaceIcon name="expand" :size="15" />
      </span>
    </div>
    <Teleport to="body">
      <transition name="select-fade">
        <div
          v-if="isOpen"
          class="custom-select-dropdown"
          :style="dropdownStyle"
          :id="listId"
          role="listbox"
          :aria-label="ariaLabel || placeholder"
          :aria-multiselectable="multiple || undefined"
          @mousedown.prevent
          ref="dropdownRef"
        >
          <template v-for="row in renderRows" :key="row.key">
            <div v-if="row.header" class="custom-select-group">{{ row.header }}</div>
            <div
              v-else
              :id="optionId(row.index)"
              class="custom-select-option"
              role="option"
              :aria-selected="isOptionSelected(row.value)"
              :class="{ 'is-selected': isOptionSelected(row.value), 'is-current': row.index === activeIndex }"
              @click.stop="selectOption(row)"
            >
              <WorkspaceIcon v-if="isOptionSelected(row.value)" name="done" :size="15" />
              <span class="option-label">{{ row.label }}</span>
            </div>
          </template>
          <div v-if="effectiveOptions.length === 0" class="custom-select-empty">
            暂无选项
          </div>
        </div>
      </transition>
    </Teleport>
  </div>
</template>

<script setup>
import WorkspaceIcon from './WorkspaceIcon.vue'
import { ref, computed, watch, nextTick, useId, useSlots } from 'vue'

const props = defineProps({
  modelValue: { type: [String, Number, Array], default: '' },
  ariaLabel: String,
  placeholder: { type: String, default: '请选择' },
  options: { type: Array, default: () => [] },
  disabled: { type: Boolean, default: false },
  // 多选：modelValue 为数组，选项可连续勾选、不自动收起
  multiple: { type: Boolean, default: false }
})

const emit = defineEmits(['update:modelValue', 'change'])

const slots = useSlots()

// 支持把原生 <option> 作为默认插槽传入（全局替换 <select> 时无需逐个改写选项数组）：
// 解析插槽里的 <option value=..>label</option> 节点，动态 v-for 展开后的选项同样生效；
// <optgroup label=".."> 解析为分组，选项携带 group，下拉里渲染组标题行。
const extractText = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join('')
  if (node.children) return extractText(node.children)
  return ''
}

const slotOptions = computed(() => {
  const def = slots.default
  if (!def) return []
  let nodes = def()
  if (!Array.isArray(nodes)) nodes = [nodes]
  const out = []
  const walk = (list, group = '') => {
    for (const n of list) {
      if (!n) continue
      if (Array.isArray(n)) { walk(n, group); continue }
      if (typeof n === 'string' || typeof n === 'number') continue
      if (n.type === 'option') {
        const p = n.props || {}
        let label = ''
        const c = n.children
        if (typeof c === 'string') label = c
        else if (c && typeof c === 'object' && typeof c.default === 'function') {
          label = extractText(c.default())
        } else if (Array.isArray(c)) {
          label = c.map(extractText).join('')
        }
        out.push({ value: p.value, label: String(label == null ? '' : label).trim(), group })
      } else if (n.type === 'optgroup') {
        const g = String((n.props && n.props.label) || '')
        const c = n.children
        if (Array.isArray(c)) walk(c, g)
        else if (c && typeof c === 'object' && typeof c.default === 'function') {
          const r = c.default()
          if (Array.isArray(r)) walk(r, g)
        }
      } else if (n.children && Array.isArray(n.children)) {
        walk(n.children, group)
      } else if (n.children && typeof n.children === 'object' && typeof n.children.default === 'function') {
        const r = n.children.default()
        if (Array.isArray(r)) walk(r, group)
      }
    }
  }
  walk(nodes)
  return out
})

// 优先用显式传入的 options，否则回退到插槽解析出的 option
const effectiveOptions = computed(() =>
  (props.options && props.options.length) ? props.options : slotOptions.value
)

// 渲染行：在分组切换处插入组标题行（无分组的选项排在最前时先渲染普通行）
const renderRows = computed(() => {
  const rows = []
  let lastGroup = null
  for (const [index, o] of effectiveOptions.value.entries()) {
    const g = o.group || ''
    if (g !== lastGroup) {
      if (g) rows.push({ header: g, key: 'h:' + g })
      lastGroup = g
    }
    rows.push({ ...o, index, key: 'o:' + o.value })
  }
  return rows
})

const listId = 'select-' + useId()
const optionId = index => listId + '-' + index
const trigger = ref(null)
const activeIndex = ref(-1)
const isOpen = ref(false)
const selectRef = ref(null)
const dropdownRef = ref(null)
const dropdownStyle = ref({})

const selectedValues = computed(() =>
  props.multiple ? (Array.isArray(props.modelValue) ? props.modelValue : []) : []
)

const isOptionSelected = (value) =>
  props.multiple ? selectedValues.value.includes(value) : value === props.modelValue

const displayValue = computed(() => {
  if (props.multiple) {
    const chosen = effectiveOptions.value.filter(o => selectedValues.value.includes(o.value))
    if (chosen.length === 0) return ''
    if (chosen.length === 1) return chosen[0].label
    return `已选 ${chosen.length} 项`
  }
  const selected = effectiveOptions.value.find(o => o.value === props.modelValue)
  return selected ? selected.label : ''
})

function positionMenu(event) {
  if (!selectRef.value || (event?.target instanceof window.Node && dropdownRef.value?.contains(event.target))) return
  const rect = selectRef.value.getBoundingClientRect()
  const below = window.innerHeight - rect.bottom - 12
  const above = rect.top - 12
  const up = below < Math.min(260, renderRows.value.length * 38 + 10) && above > below
  const width = Math.min(window.innerWidth - 16, Math.max(rect.width, 164))
  const left = Math.min(Math.max(rect.left, 8), window.innerWidth - width - 8)
  dropdownStyle.value = {
    [up ? 'bottom' : 'top']: (up ? window.innerHeight - rect.top + 4 : rect.bottom + 4) + 'px',
    left: left + 'px',
    maxHeight: Math.min(260, Math.max(0, up ? above : below)) + 'px',
    minWidth: width + 'px',
    maxWidth: (window.innerWidth - left - 8) + 'px'
  }
}

function moveTo(index) {
  activeIndex.value = Math.min(Math.max(index, 0), effectiveOptions.value.length - 1)
  nextTick(() => {
    const el = document.getElementById(optionId(activeIndex.value))
    const list = dropdownRef.value
    if (!list || !el) return
    if (el.offsetTop < list.scrollTop) list.scrollTop = el.offsetTop
    else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight
    }
  })
}

function toggle() {
  if (props.disabled) return
  trigger.value?.focus({ preventScroll: true })
  isOpen.value = !isOpen.value
  if (isOpen.value) {
    positionMenu()
    moveTo(effectiveOptions.value.findIndex(option => isOptionSelected(option.value)))
  }
}

function handleKey(event) {
  if (props.disabled || event.isComposing) return
  const key = event.key
  if (key === 'Tab') {
    isOpen.value = false
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Escape', 'Home', 'End'].includes(key)) return
  if (!isOpen.value && key === 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  if (key === 'Escape') {
    isOpen.value = false
  } else if (key === 'Home' || key === 'End') {
    if (!isOpen.value) toggle()
    moveTo(key === 'Home' ? 0 : effectiveOptions.value.length - 1)
  } else if (!isOpen.value) {
    toggle()
  } else if (key === 'ArrowDown' || key === 'ArrowUp') {
    moveTo(activeIndex.value + (key === 'ArrowDown' ? 1 : -1))
  } else {
    const option = effectiveOptions.value[activeIndex.value]
    if (option) selectOption(option)
  }
}

const selectOption = (option) => {
  if (props.disabled) return
  if (option.index != null) activeIndex.value = option.index
  if (props.multiple) {
    const next = [...selectedValues.value]
    const idx = next.indexOf(option.value)
    if (idx >= 0) next.splice(idx, 1)
    else next.push(option.value)
    emit('update:modelValue', next)
    emit('change', next)
    // 多选不自动收起，便于连续勾选；点击外部再关闭
    return
  }
  emit('update:modelValue', option.value)
  emit('change', option.value)
  isOpen.value = false
}

watch(() => props.disabled, disabled => { if (disabled) isOpen.value = false })
watch(isOpen, (open, _, onCleanup) => {
  if (!open) return
  function outside(event) {
    if (!selectRef.value?.contains(event.target) && !dropdownRef.value?.contains(event.target)) isOpen.value = false
  }
  document.addEventListener('pointerdown', outside, true)
  window.addEventListener('scroll', positionMenu, true)
  window.addEventListener('resize', positionMenu)
  onCleanup(() => {
    document.removeEventListener('pointerdown', outside, true)
    window.removeEventListener('scroll', positionMenu, true)
    window.removeEventListener('resize', positionMenu)
  })
})
</script>

<style scoped>
.custom-select { position: relative; display: inline-block; min-width: min(120px, 100%); max-width: 100%; }
.custom-select-trigger {
  display:flex; align-items:center; position:relative; user-select:none; cursor:pointer;
  padding-right:33px; height:var(--control-height);
}
.custom-select-trigger:hover:not(.is-disabled) { border-color:var(--accent); }
.custom-select-trigger.is-disabled { opacity:.54; cursor:not-allowed; }
.custom-select-value { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.custom-select-value.is-placeholder { color:var(--text-secondary); }
.custom-select-arrow {
  position:absolute; right:11px; display:grid; color:var(--text-secondary);
  transition:transform var(--transition-fast), color var(--transition-fast);
}
.is-active .custom-select-arrow { transform:rotate(180deg); color:var(--accent); }
.custom-select-dropdown {
  position:fixed; z-index:9999; overflow:auto; overscroll-behavior:contain; padding:4px;
  scrollbar-width:thin; background:var(--surface); color:var(--text-primary); border:1px solid var(--border);
  border-radius:12px; box-shadow:var(--shadow-lg);
}
.custom-select-option {
  display:flex; align-items:center; gap:8px; min-height:36px; padding:7px 11px;
  border-radius:7px; font-size:14px; cursor:pointer; overflow-wrap:anywhere;
}
.custom-select-option:hover, .custom-select-option.is-current { background:var(--bg-secondary); }
.custom-select-option.is-current { box-shadow:inset 0 0 0 1px var(--accent); }
.custom-select-option.is-selected { background:var(--accent-light); color:var(--accent); font-weight:500; }
.custom-select-group, .custom-select-empty { padding:7px 12px; font-size:12px; color:var(--text-secondary); }
.select-fade-enter-active, .select-fade-leave-active { transition:opacity .12s, transform .12s; }
.select-fade-enter-from, .select-fade-leave-to { opacity:0; transform:translateY(-3px); }
.select-fade-leave-active { pointer-events:none; }
</style>
