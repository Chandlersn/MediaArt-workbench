<template>
  <div class="organization-form-page desk-page">
    <PageHeader :title="isEdit ? '编辑机构' : '添加机构'">
      <template #actions>
        <button class="btn-secondary" @click="$router.push('/organizations')"><WorkspaceIcon name="back" :size="16" />返回列表</button>
      </template>
    </PageHeader>
    <div class="form-page-content">
      <div class="form-section">
        <h3>基本信息</h3>
        <div class="form-grid">
          <div class="form-group">
            <label>机构名称 *</label>
            <input v-model="formData.name" type="text" class="form-input" placeholder="请输入机构名称" />
          </div>
          <div class="form-group">
            <label>机构类型</label>
            <CustomSelect aria-label="类型" v-model="formData.type" style="width:100%">
              <option value="培训机构">培训机构</option>
              <option value="艺术团体">艺术团体</option>
              <option value="设备供应商">设备供应商</option>
              <option value="媒体合作">媒体合作</option>
              <option value="场地提供">场地提供</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <label>合作等级</label>
            <CustomSelect aria-label="等级" v-model="formData.level" style="width:100%">
              <option value="待评估">待评估</option>
              <option value="潜在合作">潜在合作</option>
              <option value="普通合作">普通合作</option>
              <option value="核心伙伴">核心伙伴</option>
            </CustomSelect>
          </div>
          <div class="form-group">
            <label>联系人</label>
            <input v-model="formData.contact" type="text" class="form-input" placeholder="请输入联系人姓名" />
          </div>
          <div class="form-group">
            <label>联系电话</label>
            <input v-model="formData.phone" type="tel" class="form-input" placeholder="手机号或座机，如 13800138000 / 010-88886666" />
          </div>
          <div class="form-group">
            <label>机构地址</label>
            <input v-model="formData.address" type="text" class="form-input" placeholder="请输入机构地址" />
          </div>
        </div>
      </div>
      <div class="form-section">
        <h3>备注信息</h3>
        <div class="form-group">
          <textarea v-model="formData.note" class="form-input" placeholder="请输入备注信息" rows="4"></textarea>
        </div>
      </div>
      <ExtraFieldsEditor v-if="formReady" v-model="custom.rows" v-model:defaults="custom.defaults" scope="organizations" :disabled="orgStore.loading" />
      <div class="form-actions">
        <button class="btn-secondary" @click="$router.push('/organizations')">取消</button>
        <button class="btn-primary" @click="handleSave" :disabled="!formReady || orgStore.loading || !formData.name">
          {{ isEdit ? '保存修改' : '添加机构' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import WorkspaceIcon from '../components/WorkspaceIcon.vue'
import PageHeader from '../components/PageHeader.vue'
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useOrganizationStore } from '../stores'
import { required, phone, validate } from '../utils/formValidator'
import { useMessage } from '../composables/useMessage'
import CustomSelect from '../components/CustomSelect.vue'
import ExtraFieldsEditor from '../components/ExtraFieldsEditor.vue'
import { useExtraFields } from '../composables/useExtraFields.js'

const custom = useExtraFields('organizations')
const { warning, error } = useMessage()

const route = useRoute()
const router = useRouter()
const orgStore = useOrganizationStore()

const isEdit = computed(() => !!route.params.id)
const formReady = ref(false)

const formData = ref({
  name: '',
  type: '培训机构',
  level: '普通合作',
  contact: '',
  phone: '',
  address: '',
  note: ''
})

onMounted(async () => {
  await orgStore.loadOrganizations()
  if (!orgStore.loaded) { error('机构数据加载失败，请刷新后重试'); return }
  if (isEdit.value) {
    const org = orgStore.organizations.find(o => o.id == route.params.id)
    if (!org) { error('机构不存在，请返回列表'); return }
    if (org) {
      formData.value = { ...org }
    }
  }
  try {
    await custom.prepare(isEdit.value ? formData.value : null)
    formReady.value = true
  } catch (e) { error(e.message) }
})

const handleSave = async () => {
  if (!formReady.value || orgStore.loading) return
  const { valid, errors } = validate({
    name: [() => required(formData.value.name, '机构名称')],
    type: [() => required(formData.value.type, '机构类型')],
    phone: [() => phone(formData.value.phone)]
  })

  if (!valid) {
    const firstError = Object.values(errors)[0]
    warning(firstError)
    return
  }

  try {
    const { fields, defaults } = custom.collect()
    const record = { ...formData.value, extraFields: fields }
    if (isEdit.value) {
      await orgStore.updateOrganization(route.params.id, record, defaults)
    } else {
      await orgStore.addOrganization(record, defaults)
    }
    router.push('/organizations')
  } catch (e) {
    console.error('保存机构失败:', e)
    error(`保存失败：${e.message}`)
  }
}
</script>
