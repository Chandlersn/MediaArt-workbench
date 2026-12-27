// Keep keyboard navigation in the visible dialog. Stacked dialogs return to their opener.
const focusable = 'button:not(:disabled), input:not(:disabled), a[href], [tabindex="0"]'
const previous = new WeakMap()
export const vDialogFocus = {
  mounted(element) {
    previous.set(element, document.activeElement)
    const first = element.querySelector('input, .btn-secondary') || element.querySelector(focusable)
    first?.focus({ preventScroll: true })
  },
  unmounted(element) {
    const target = previous.get(element)
    previous.delete(element)
    if (target?.isConnected && document.activeElement === document.body) target.focus({ preventScroll: true })
  }
}

export function trapDialogTab(event) {
  const fields = [...event.currentTarget.querySelectorAll(focusable)]
  if (!fields.length) return
  const start = fields[0]
  const end = fields[fields.length - 1]
  if (event.shiftKey ? event.target === start : event.target === end) {
    event.preventDefault()
    const next = event.shiftKey ? end : start
    next.focus()
  }
}
