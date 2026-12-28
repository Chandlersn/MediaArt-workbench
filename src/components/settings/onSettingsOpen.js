import { onActivated, onDeactivated, onMounted } from 'vue'

// KeepAlive calls both mounted and activated on first use.
export function onSettingsOpen(refresh) {
  let inactive = false
  onMounted(refresh)
  onDeactivated(() => { inactive = true })
  onActivated(() => {
    if (!inactive) return
    inactive = false
    refresh()
  })
}
