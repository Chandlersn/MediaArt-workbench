// Keep keyboard navigation in the visible dialog. Stacked dialogs return to their opener.
const focusable = 'button:enabled, input:enabled:not([type="hidden"]), textarea:enabled, select:enabled, a[href], [tabindex="0"]'
const visible = el => el.getClientRects().length && !el.closest('[inert]') && getComputedStyle(el).visibility !== 'hidden'
const previous = new WeakMap()
export const vDialogFocus = {
  mounted(element) {
    previous.set(element, document.activeElement)
    const fields = [...element.querySelectorAll(focusable)].filter(visible)
    const first = fields.find(el => el.matches('input, textarea, select, [role=combobox], .btn-secondary')) || fields[0]
    first?.focus({ preventScroll: true })
  },
  unmounted(element) {
    const target = previous.get(element)
    previous.delete(element)
    if (target?.isConnected && document.activeElement === document.body) target.focus({ preventScroll: true })
  }
}

export function trapDialogTab(event) {
  const fields = [...event.currentTarget.querySelectorAll(focusable)].filter(visible)
  if (!fields.length) return
  const start = fields[0]
  const end = fields[fields.length - 1]
  if (event.shiftKey ? event.target === start : event.target === end) {
    event.preventDefault()
    const next = event.shiftKey ? end : start
    next.focus()
  }
}
