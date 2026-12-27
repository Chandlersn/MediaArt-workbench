// Store 的 loaded、版本号和响应式数据都属于登录会话。销毁后重新登录会创建新实例。
const stores = new Set()

export function trackSessionStore({ store }) {
  stores.add(store)
}

export function clearSessionStores(pinia) {
  for (const store of stores) {
    store.$dispose()
    delete pinia.state.value[store.$id]
  }
  stores.clear()
}
