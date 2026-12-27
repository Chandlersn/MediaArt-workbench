<template>
  <Teleport to="body">
    <div v-if="show" class="modal-overlay" :class="{ active: show }" @click.self="handleClose">
      <div v-dialog-focus class="modal login-modal" @keydown.tab="trapDialogTab"
        @keydown.esc.stop="!loading && !isChangePassword && handleClose()" role="dialog" aria-modal="true" aria-labelledby="signin-title">
        <div class="modal-header">
          <img src="/images/mediaart.png" alt="" width="38" height="38">
          <h3 id="signin-title">{{ isChangePassword ? '修改密码' : '用户登录' }}</h3>
          <button v-if="!isChangePassword" class="modal-close" aria-label="关闭登录" @click="handleClose">&times;</button>
        </div>
        <div class="modal-body">
          <form v-if="!isChangePassword" @submit.prevent="handleLogin">
            <div class="form-group">
              <label class="form-label">用户名 <span class="required">*</span></label>
              <input
                type="text"
                class="form-input"
                v-model="username" aria-label="用户名" autocomplete="username"
                placeholder="请输入用户名"
                required
              />
            </div>
            <div class="form-group">
              <label class="form-label">密码 <span class="required">*</span></label>
              <div class="password-field">
                <input :type="showPassword ? 'text' : 'password'" class="form-input"
                v-model="password" aria-label="密码"
                placeholder="请输入密码"
                autocomplete="current-password" required>
                <button type="button" :aria-label="showPassword ? '隐藏密码' : '显示密码'" :aria-pressed="showPassword"
                  class="wb-control" @click="showPassword = !showPassword"><WorkspaceIcon name="eye" /></button>
              </div>
            </div>
            <div v-if="errorMessage" role="alert" class="form-error">{{ errorMessage }}</div>
            <div class="form-actions">
              <button type="submit" class="btn-primary" :disabled="loading">
                {{ loading ? '登录中...' : '登录' }}
              </button>
            </div>
          </form>
          <form v-else @submit.prevent="handleChangePassword">
            <div class="change-password-notice">
              <span class="notice-icon">⚠️</span>
              <span>首次登录需要修改初始密码</span>
            </div>
            <div class="form-group">
              <label class="form-label">新密码 <span class="required">*</span></label>
              <input
                type="password"
                class="form-input"
                v-model="newPassword"
                placeholder="请输入新密码（至少6位）"
                autocomplete="new-password"
                required
              />
            </div>
            <div class="form-group">
              <label class="form-label">确认密码 <span class="required">*</span></label>
              <input
                type="password"
                class="form-input"
                v-model="confirmPassword"
                placeholder="请再次输入新密码"
                autocomplete="new-password"
                required
              />
            </div>
            <div v-if="errorMessage" role="alert" class="form-error">{{ errorMessage }}</div>
            <div class="form-actions">
              <button type="submit" class="btn-primary" :disabled="loading">
                {{ loading ? '修改中...' : '确认修改' }}
              </button>
            </div>
          </form>
          <div v-if="!isChangePassword" class="login-tip">
            <p>
              <strong>首次使用请先创建管理员账号：</strong>
              双击项目文件夹里的「启动工作台.bat」即可，
              它会自动创建账号，并把用户名和密码显示在窗口里。
            </p>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref, watch } from 'vue'
import { vDialogFocus, trapDialogTab } from '../utils/dialogFocus.js'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { login } from '../services/auth'
// 修复：下面调用了 post('/api/users/change-password')，但从未导入 post，
// 导致"首次登录强制改密"这条路一进就抛 ReferenceError
import { post } from '../services/http.js'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['update:modelValue', 'login-success'])

const username = ref('')
const password = ref('')
const showPassword = ref(false)
const loading = ref(false)
const errorMessage = ref('')
const isChangePassword = ref(false)
const newPassword = ref('')
const confirmPassword = ref('')
const currentUser = ref(null)

const show = ref(false)

watch(() => props.modelValue, (val) => {
  show.value = val
  if (!val) {
    resetForm()
  }
})

const handleClose = () => {
  emit('update:modelValue', false)
}

const resetForm = () => {
  showPassword.value = false
  username.value = ''
  password.value = ''
  errorMessage.value = ''
  loading.value = false
  isChangePassword.value = false
  newPassword.value = ''
  confirmPassword.value = ''
  currentUser.value = null
}

const handleLogin = async () => {
  if (!username.value || !password.value) {
    errorMessage.value = '请输入用户名和密码'
    return
  }

  errorMessage.value = ''
  loading.value = true

  try {
    const result = await login(username.value, password.value)
    if (result.success) {
      if (result.user && result.user.mustChangePassword) {
        isChangePassword.value = true
        currentUser.value = result.user
        errorMessage.value = ''
      } else {
        emit('login-success', result.user)
        handleClose()
      }
    } else {
      errorMessage.value = result.message || '登录失败'
    }
  } catch (error) {
    errorMessage.value = error.message || '登录失败，请检查网络连接'
  } finally {
    loading.value = false
  }
}

const handleChangePassword = async () => {
  if (!newPassword.value || newPassword.value.length < 6) {
    errorMessage.value = '密码长度至少6位'
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    errorMessage.value = '两次输入的密码不一致'
    return
  }

  errorMessage.value = ''
  loading.value = true

  try {
    const data = await post('/api/users/change-password', {
      userId: currentUser.value?.id || currentUser.value?.user_id,
      newPassword: newPassword.value
    })
    if (data.success) {
      isChangePassword.value = false
      emit('login-success', { ...currentUser.value, mustChangePassword: false })
      handleClose()
    } else {
      errorMessage.value = data.message || '修改密码失败'
    }
  } catch (error) {
    errorMessage.value = error.message || '修改密码失败'
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: none;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.modal-overlay.active {
  display: flex;
}

.modal {
  background: var(--surface);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
  max-width: 90vw;
  max-height: 90vh;
  overflow: auto;
}

.login-modal {
  width: 400px;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px;
  border-bottom: 1px solid var(--border-light);
}

.modal-header h3 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.modal-close {
  background: none;
  border: none;
  font-size: 24px;
  cursor: pointer;
  color: var(--text-tertiary);
  padding: 0;
  line-height: 1;
}

.modal-close:hover {
  color: var(--text-primary);
}

.modal-body {
  padding: 24px;
}

.form-group {
  margin-bottom: 16px;
}

.form-label {
  display: block;
  margin-bottom: 6px;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}

.required {
  color: var(--danger);
}

.form-input {
  width: 100%;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  font-size: 14px;
  outline: none;
  transition: all var(--transition-fast);
  background-color: var(--surface);
}

.form-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-light);
}

.form-error {
  color: var(--danger);
  font-size: 13px;
  margin-bottom: 12px;
  padding: 8px 12px;
  background: var(--danger-light);
  border-radius: var(--radius-sm);
}

.form-actions {
  margin-top: 20px;
}

.btn-primary {
  width: 100%;
  padding: 12px 24px;
  background: var(--accent);
  color: var(--text-inverse);
  border: none;
  border-radius: var(--radius-md);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.btn-primary:hover:not(:disabled) {
  background: var(--accent-hover);
}

.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.login-tip {
  margin-top: 16px;
  padding: 12px;
  background: var(--bg-secondary);
  border-radius: 8px;
  font-size: 13px;
}

.login-tip p {
  margin: 0;
  color: var(--text-secondary);
  line-height: 1.6;
}

.login-tip strong {
  color: var(--text-primary);
}

.change-password-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  margin-bottom: 16px;
  background: var(--warning-light, #fff8e1);
  border-radius: var(--radius-sm);
  font-size: 14px;
  color: var(--warning, #f57c00);
}

.notice-icon {
  font-size: 18px;
}

.login-modal { animation:wb-rise .2s ease-out; }
.password-field { position:relative; }
.password-field input { padding-right:45px; }
.password-field button { position:absolute; top:50%; right:4px; margin-top:-18px; }
.password-field button[aria-pressed=true] { color:var(--accent); background:var(--accent-light); }
.login-modal .modal-header { display:flex; align-items:center; gap:12px; }
.login-modal .modal-header h3 { flex:1; text-align:left; }
.login-modal .form-actions .btn-primary { width:100%; min-height:42px; }
</style>
