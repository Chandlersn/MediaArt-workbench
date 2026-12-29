<template>
  <input
    v-bind="$attrs"
    ref="input"
    v-model="value"
    type="text"
    role="combobox"
    autocomplete="off"
    aria-autocomplete="list"
    :aria-expanded="visible"
    :aria-controls="visible ? listId : undefined"
    :aria-activedescendant="visible && active >= 0 ? optionId(active) : undefined"
    @click="open"
    @keydown="keydown"
    @blur="close"
    @compositionstart="close"
  />
  <Teleport to="body">
    <div
      v-if="visible"
      ref="list"
      :id="listId"
      class="cost-suggestions"
      :style="position"
      role="listbox"
      aria-label="匹配建议"
      @mousedown.prevent
    >
      <div
        v-for="(item, i) in matches"
        :id="optionId(i)"
        :key="item.id"
        role="option"
        :aria-selected="i === active"
        :class="{ current: i === active }"
        @click.stop="choose(item)"
      >
        <strong>{{ item.label }}</strong>
        <span v-if="item.detail">{{ item.detail }}</span>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import { rankCosts } from '../utils/costSearch.js'

defineOptions({ inheritAttrs: false })
const props = defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, default: () => [] }
})
const emit = defineEmits(['update:modelValue', 'pick'])
const input = ref(null)
const list = ref(null)
const listId = 'cost-lookup-' + useId()
const optionId = index => listId + '-' + index
const expanded = ref(false)
const active = ref(-1)
const position = ref({})
const matches = computed(() => (expanded.value ? rankCosts(props.options, props.modelValue) : []))
const visible = computed(() => matches.value.length > 0)

// Native v-model defers updates until IME composition ends.
const value = computed({
  get: () => props.modelValue,
  set(text) {
    emit('update:modelValue', text)
    if (document.activeElement === input.value) open()
  }
})

function open() {
  if (input.value?.readOnly || input.value?.disabled) return
  expanded.value = true
  active.value = -1
  if (list.value) list.value.scrollTop = 0
}
function close() {
  expanded.value = false
  active.value = -1
}
function choose(item) {
  close()
  emit('update:modelValue', item.label)
  emit('pick', item)
}
function keydown(event) {
  const key = event.key
  if (event.isComposing || event.keyCode === 229) {
    if (key === 'Escape' || key === 'Enter') event.stopPropagation()
    return
  }
  if (key === 'Tab') return close()
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (!expanded.value) open()
    const count = matches.value.length
    if (!count) return
    event.preventDefault()
    event.stopPropagation()
    active.value =
      key === 'ArrowDown'
        ? (active.value + 1) % count
        : active.value <= 0
          ? count - 1
          : active.value - 1
    nextTick(() => {
      const row = list.value?.children[active.value]
      row?.scrollIntoView({ block: 'nearest' })
    })
  } else if (visible.value && (key === 'Escape' || key === 'Enter')) {
    event.preventDefault()
    event.stopPropagation()
    const selected = matches.value[active.value]
    if (key === 'Enter' && selected) choose(selected)
    else close()
  }
}

// A body-level popup avoids clipping by the scrollable dialog. Keep focus in the input.
function place(event) {
  if (!input.value || event?.target === list.value) return
  const rect = input.value.getBoundingClientRect()
  const frame = input.value.closest('.modal-content')?.getBoundingClientRect()
  if (rect.bottom <= (frame?.top ?? 0) || rect.top >= (frame?.bottom ?? window.innerHeight)) {
    close()
    return
  }
  const below = window.innerHeight - rect.bottom - 12
  const above = rect.top - 12
  const up = below < Math.min(286, matches.value.length * 52 + 10) && above > below
  const width = Math.min(window.innerWidth - 16, Math.max(rect.width, 272))
  const left = Math.min(Math.max(rect.left, 8), window.innerWidth - width - 8)
  position.value = {
    [up ? 'bottom' : 'top']: (up ? window.innerHeight - rect.top : rect.bottom) + 4 + 'px',
    left: left + 'px',
    width: width + 'px',
    maxHeight: Math.min(286, Math.max(0, up ? above : below)) + 'px'
  }
}
watch(
  matches,
  () => {
    if (!visible.value) return
    if (active.value >= matches.value.length) active.value = -1
    place()
  },
  { flush: 'post' }
)
watch(visible, (show, _, cleanup) => {
  if (!show) return
  window.addEventListener('scroll', place, true)
  window.addEventListener('resize', place)
  const modal = input.value?.closest('.modal-box')
  const observer = new ResizeObserver(() => place())
  if (modal) observer.observe(modal)
  modal?.addEventListener('transitionend', place)
  modal?.addEventListener('animationend', place)
  cleanup(() => {
    window.removeEventListener('scroll', place, true)
    window.removeEventListener('resize', place)
    observer.disconnect()
    modal?.removeEventListener('transitionend', place)
    modal?.removeEventListener('animationend', place)
  })
})
</script>

<style scoped>
.cost-suggestions {
  position: fixed;
  z-index: 9999;
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  border-radius: 12px;
  padding: 4px;
  border: 1px solid var(--border-color);
  background: var(--surface);
  color: var(--text-primary);
  box-shadow: var(--shadow-lg);
}
[role='option'] {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  cursor: pointer;
}
[role='option'] strong {
  font-weight: 600;
}
[role='option'] span {
  display: block;
  margin-top: 2px;
  color: var(--text-secondary);
  font-size: 12px;
}
[role='option']:hover {
  background: var(--bg-secondary);
}
[role='option'].current {
  background: var(--accent-light);
  color: var(--accent);
}
</style>
