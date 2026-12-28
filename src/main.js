import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { trackSessionStore } from './stores/session.js'
import App from './App.vue'
import router from './router'
import './styles/theme.css'
import '../style.css'
import './components/workspace.css'
import './styles/controls.css'
import './styles/desk.css'

const app = createApp(App)
const pinia = createPinia()

pinia.use(trackSessionStore)
app.use(pinia)
app.use(router)

app.mount('#app')

window.addEventListener('DOMContentLoaded', () => {
  console.log('Vue 3 App mounted successfully')
})
