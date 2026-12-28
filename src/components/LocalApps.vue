<script setup>
import { computed, onMounted, ref } from 'vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const bridge = window.electronAPI
const desktop = typeof bridge?.printPressStatus === 'function' && (!bridge.platform || bridge.platform === 'win32')
const panel = ref(null)
const status = ref({ available: false, reason: desktop ? 'checking' : 'unsupported' })
const busy = ref('')
const notice = ref('')
const failed = ref(false)
const sources = {
  manual: '手动选择', remembered: '上次可用位置', desktop: '桌面快捷方式',
  start: '开始菜单', standard: '常用安装目录', registry: 'Windows 注册表'
}
const reasons = {
  checking: ['检测中', '正在查找本机安装。'],
  disabled: ['已停用', '已停止检测和交接，证书页优先使用内置打印。'],
  missing: ['路径失效', '指定的程序已移动或缺少命令行组件。请重新选择，或恢复自动检测。'],
  absent: ['未找到', '未找到带命令行组件的批印坊。若已安装到其他位置，请手动选择程序。'],
  incomplete: ['未找到', '未找到可用安装，部分系统位置无法读取。可手动选择程序。'],
  config: ['需重设', '无法读取本机连接配置。请重新选择程序或恢复自动检测。'],
  unsupported: ['桌面版', '本机检测仅在 Windows 桌面版提供。可在证书管理中导出批印坊名单，再手动导入。'],
  failed: ['检测失败', '暂时无法读取桌面应用状态，请重新检测。']
}
const errors = {
  invalid: '请选择含命令行组件的批印坊.exe。已保留原配置。',
  storage: '本机配置保存失败，请检查用户目录权限。',
  busy: '另一个批印坊操作正在进行，请稍后重试。'
}
const ready = computed(() => status.value.available)
const info = computed(() => ready.value
  ? ['已检测', '可从证书管理交接名单、核对任务。交接前会再次请你确认程序路径和份数。']
  : reasons[status.value.reason] || reasons.absent)
const mode = computed(() => status.value.mode || 'auto')
const canManage = computed(() => desktop && !!bridge.printPressManage && status.value.reason !== 'unsupported')

async function perform(action = 'status') {
  if (!desktop || busy.value) return
  busy.value = action
  failed.value = false
  notice.value = ''
  try {
    const result = action === 'status' ? { status: await bridge.printPressStatus() }
      : await bridge.printPressManage(action)
    if (result.cancelled) return
    if (result.status) status.value = result.status
    if (result.error || result.status?.warning) {
      failed.value = true
      notice.value = errors[result.error || result.status.warning] || '操作未完成，请稍后重试。'
    } else if (typeof result.tested === 'boolean') {
      failed.value = !result.tested
      notice.value = result.tested ? '连接测试通过。已在临时目录读取空名单。' : '连接测试未通过，请检查安装完整性和命令行组件。'
    } else if (action === 'rescan') notice.value = '已重新检测本机安装。'
  } catch {
    if (action === 'status') status.value = { available: false, reason: 'failed' }
    failed.value = true
    notice.value = '操作未完成，请稍后重试。'
  } finally { busy.value = '' }
}
function open() {
  panel.value.showModal()
  perform()
}
onMounted(() => perform())
</script>

<template>
  <button class="app-indicator" type="button" aria-haspopup="dialog" :class="{ ready }"
    :title="'本机应用 · 批印坊' + info[0]" @click="open">
    <span class="app-dot" />批印坊 <span>{{ info[0] }}</span><WorkspaceIcon name="expand" :size="13" />
  </button>
  <Teleport to="body">
    <dialog class="app-panel" ref="panel" aria-labelledby="app-heading" @click.self="panel.close()">
      <div class="app-content">
        <header>
          <span class="app-icon"><WorkspaceIcon name="print" :size="23" /></span>
          <div>
            <p>本机应用</p>
            <h2 id="app-heading">批印坊 <small v-if="status.version">v{{ status.version }}</small></h2>
          </div>
          <button type="button" class="app-close" autofocus aria-label="关闭" @click="panel.close()">
            <WorkspaceIcon name="close" />
          </button>
        </header>
        <section :class="{ ready }">
          <strong><span class="app-dot" />{{ info[0] }}</strong>
          <span v-if="sources[status.source]">{{ sources[status.source] }}</span>
          <span v-else-if="mode === 'manual'">手动选择</span>
          <code v-if="status.exe">{{ status.exe }}</code>
          <p>{{ info[1] }}</p>
        </section>
        <template v-if="canManage">
          <div class="app-controls">
            <button v-if="mode !== 'disabled'" class="btn-secondary btn-sm" :disabled="!!busy" @click="perform('rescan')">
              <WorkspaceIcon name="refresh" :size="15" />重新检测
            </button>
            <button class="btn-secondary btn-sm" :disabled="!!busy" @click="perform('choose')">选择程序</button>
            <button v-if="ready" class="btn-primary btn-sm" :disabled="!!busy" @click="perform('test')">测试连接</button>
            <button v-if="mode !== 'auto'" class="btn-secondary btn-sm" :disabled="!!busy" @click="perform('auto')">恢复自动检测</button>
          </div>
          <p role="status" :class="{ failed }" v-if="busy || notice">
            {{ busy ? (busy === 'test' ? '正在测试连接…' : busy === 'choose' ? '等待选择程序…' : '正在更新状态…') : notice }}
          </p>
        </template>
        <footer>
          <p>{{ mode === 'disabled' ? '仍可导出 Excel 名单。' : '随时可改用内置打印或导出 Excel 名单。' }}</p>
          <button v-if="canManage && mode !== 'disabled'" type="button" class="app-link"
            :disabled="!!busy" @click="perform('disabled')">停用联动</button>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.app-indicator,.app-close,.app-link {
  display:inline-flex; align-items:center; justify-content:center; gap:6px; font:inherit;
  color:var(--text-secondary); cursor:pointer; background:none; border:0; padding:0;
}
.app-indicator {
  margin-left:5px; border:1px solid var(--border); border-radius:20px; font-size:12px; padding:4px 9px;
  background:color-mix(in srgb,var(--surface) 80%,transparent); line-height:1.4; white-space:nowrap;
  transition:background .15s,border-color .15s;
}
.app-indicator:hover,.app-close:hover { background:var(--surface); border-color:var(--accent); color:var(--accent); }
.app-dot { display:inline-block; width:7px; height:7px; border-radius:50%; background:var(--text-tertiary); }
.ready .app-dot { background:var(--success); box-shadow:0 0 0 3px var(--success-light); }
.app-panel {
  margin:auto; padding:0; width:min(460px,calc(100vw - 28px)); max-height:90dvh;
  background:var(--surface); border:1px solid var(--border); border-radius:18px;
  color:var(--text-primary); box-shadow:0 22px 80px #07173736;
}
.app-panel::backdrop { background:#08142c60; }
.app-content { padding:22px; font-size:14px; }
header,footer,.app-controls,section { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
.app-icon,.app-close { display:grid; place-items:center; border-radius:12px; }
.app-icon { width:44px; height:44px; background:var(--accent-light); color:var(--accent); }
.app-close { margin-left:auto; width:32px; height:32px; }
h2 { font-size:18px; margin:0; }
p,small,section > span { font-size:13px; font-weight:400; line-height:1.6; margin:0; color:var(--text-secondary); }
section { margin:20px 0 16px; padding:14px; gap:8px; border-radius:12px; background:color-mix(in srgb,var(--accent) 6%,var(--surface)); }
section strong { display:flex; align-items:center; gap:7px; }
code,section p { display:block; flex-basis:100%; overflow-wrap:anywhere; }
code { font-size:13px; }
[role=status] { margin-top:12px; color:var(--accent); }
.failed { color:var(--danger,#c54c46); }
footer { margin-top:18px; padding-top:14px; border-top:1px solid var(--border); }
.app-link { margin-left:auto; font-size:13px; color:var(--accent); }
.app-link:hover { text-decoration:underline; }
@media (max-width:500px) { .app-content { padding:16px; } .app-indicator { margin-left:0; gap:4px; } }
</style>
