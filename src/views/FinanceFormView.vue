<template>
  <div class="finance-form-page desk-page">
    <PageHeader :title="isEdit ? '编辑财务记录' : '添加财务记录'" />

    <form class="form-container" @submit.prevent="handleSave">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">类型 <span class="required">*</span></label>
          <CustomSelect aria-label="类型" v-model="formData.type" style="width:100%">
            <option value="收入">收入</option>
            <option value="支出">支出</option>
          </CustomSelect>
        </div>
        <div class="form-group">
          <label class="form-label" for="finance-category">分类 <span class="required">*</span></label>
          <CostLookup v-if="formData.type === '支出'" id="finance-category" class="form-input"
            aria-label="类别" v-model.trim="formData.category" :options="expenseOptions.fees"
            placeholder="输入分类、别名或简拼" required maxlength="80" @pick="pickExpense" />
          <template v-else>
            <input id="finance-category" class="form-input" list="finance-categories" aria-label="类别"
              v-model.trim="formData.category" placeholder="选择已有分类或输入新分类" required maxlength="80">
            <datalist id="finance-categories">
              <option v-for="name in incomeCategories" :key="name" :value="name"></option>
            </datalist>
          </template>
          <div v-if="!isEdit && formData.type === '支出' && expenseOptions.sceneFees.length" class="recent">
            <span>{{ projectType }}常用分类</span>
            <button v-for="name in expenseOptions.sceneFees" :key="name" type="button"
              class="btn-secondary btn-sm" :aria-pressed="formData.category === name"
              @click="formData.category = name">{{ name }}</button>
          </div>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">金额 <span class="required">*</span></label>
          <input
            ref="amountInput"
            v-model.number="formData.amount"
            aria-label="金额"
            type="number"
            class="form-input"
            placeholder="请输入金额"
            required
            min="0.01"
            step="0.01"
          />
        </div>
        <div class="form-group">
          <label class="form-label">日期 <span class="required">*</span></label>
          <input
            v-model="formData.date"
            aria-label="日期"
            type="date"
            class="form-input"
            required
            :max="today()"
          />
          <small class="form-hint">日期不能超过今天</small>
        </div>
      </div>

      <div class="form-row">
        <div class="form-group">
          <label class="form-label">关联机构</label>
          <CustomSelect aria-label="所属机构" v-model="formData.orgId" style="width:100%">
            <option value="">请选择机构</option>
            <option v-for="org in organizations" :key="org.id" :value="org.id">
              {{ org.name }}
            </option>
          </CustomSelect>
        </div>
        <div class="form-group">
          <label class="form-label">关联项目</label>
          <CustomSelect aria-label="所属项目" v-model="formData.projectId" style="width:100%">
            <option value="">请选择项目</option>
            <option v-for="project in projects" :key="project.id" :value="project.id">
              {{ project.name }}
            </option>
          </CustomSelect>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label" for="finance-title">摘要</label>
        <CostLookup v-if="formData.type === '支出'" id="finance-title" class="form-input"
          v-model.trim="formData.title" :options="expenseOptions.titles"
          placeholder="请输入摘要" @pick="pickExpense" />
        <input
          v-else
          id="finance-title"
          v-model.trim="formData.title"
          type="text"
          class="form-input"
          placeholder="请输入摘要"
        />
        <small v-if="!formData.title" class="form-hint">留空时沿用分类名称</small>
        <div v-if="suggestions.length" class="recent">
          <span>沿用近期{{ formData.type }}</span>
          <button v-for="row in suggestions" class="btn-secondary btn-sm" type="button" :key="row.id"
            :title="row.label" @click="reuse(row)">{{ row.label }}</button>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">备注</label>
        <textarea
          v-model="formData.note"
          class="form-input"
          rows="3"
          placeholder="请输入备注"
        ></textarea>
      </div>

      <div class="form-actions">
        <button type="button" class="btn-secondary" :disabled="saving" @click="backToLedger()">取消</button>
        <button type="submit" class="btn-primary" :disabled="!canSave">{{ isEdit ? '保存修改' : '保存记录' }}</button>
        <button v-if="!isEdit" type="submit" class="btn-secondary" value="continue" :disabled="!canSave">保存并继续</button>
      </div>
    </form>
  </div>
</template>

<script setup>
import PageHeader from '../components/PageHeader.vue'
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useFinanceStore } from '../stores/finance'
import { useProjectStore } from '../stores/project'
import { useOrganizationStore } from '../stores/organization'
import { required, positiveNumber, validate } from '../utils/formValidator'
import { useMessage } from '../composables/useMessage'
import CustomSelect from '../components/CustomSelect.vue'
import CostLookup from '../components/CostLookup.vue'
import { today } from '../utils/costs.js'
import { mergeCatalog, catalogOptions } from '../utils/costCatalog.js'
import { getAuthSession } from '../utils/auth-constants.js'

const { warning, success, error } = useMessage()

const route = useRoute()
const router = useRouter()
const financeStore = useFinanceStore()
const projectStore = useProjectStore()
const orgStore = useOrganizationStore()

const isEdit = computed(() => !!route.params.id)
const formReady = ref(false)
const saving = ref(false)
const amountInput = ref(null)
const history = router.options.history
const from = history.state?.ledgerFrom
const source = from?.session === getAuthSession() && from.path === history.state.back ? from : null

const formData = ref({
  type: route.query.type === '支出' ? '支出' : '收入',
  category: source?.category || '',
  amount: '',
  date: today(),
  orgId: '',
  projectId: '',
  title: '',
  note: ''
})

const canSave = computed(() => {
  const data = formData.value
  return formReady.value && !saving.value && !financeStore.loading && data.type && data.category?.trim() && data.amount > 0 && data.date
})

const projects = computed(() => projectStore.projects)
const organizations = computed(() => orgStore.organizations)
const incomeCategories = computed(() => {
  const names = new Set()
  for (const row of financeStore.financeRecords) {
    if (['收入', 'income'].includes(row.type) && row.category) names.add(row.category)
  }
  for (const name of ['培训收入', '演出收入', '门票收入', '赞助收入', '其他']) names.add(name)
  return [...names]
})
const expenseItems = computed(() => mergeCatalog(financeStore.catalog.filter(i => i.kind !== '组合'), financeStore.financeRecords))
const projectType = computed(() => projectStore.getProjectById(formData.value.projectId)?.type)
const expenseOptions = computed(() => {
  const items = expenseItems.value
  const { fees, titles, sceneFees } = catalogOptions(items, financeStore.financeRecords, formData.value.projectId, '报销', projectType.value)
  for (const name of ['培训费', '差旅费']) {
    if (fees.some(option => option.label === name) || items.some(i => i.kind === '费用' && i.archived && i.name === name)) continue
    fees.push({ id: 'base:' + name, label: name, detail: '常用分类' })
  }
  return { fees, titles, sceneFees }
})

function pickExpense({ item }) {
  if (!item) return
  const data = formData.value
  data.category ||= item.category || item.name
  data.title ||= item.title || (item.name !== data.category ? item.name : '')
}

const orgNames = computed(() => new Map(organizations.value.map(org => [org.id, org.name])))
const recent = computed(() => {
  const { type, projectId } = formData.value
  const types = type === '收入' ? ['收入', 'income'] : ['支出', 'expense']
  return financeStore.financeRecords.filter(row =>
    !row.costDetail && row.title && row.category && types.includes(row.type) && (row.projectId || '') === projectId
  ).sort((a, b) => (b.date || '').localeCompare(a.date || ''))
})
const suggestions = computed(() => {
  if (!formReady.value || isEdit.value || formData.value.title) return []
  const { category, orgId } = formData.value
  const choices = new Map()
  for (const row of recent.value) {
    if ((category && category !== row.category) || (orgId && orgId !== row.orgId)) continue
    const org = orgNames.value.get(row.orgId)
    if (row.orgId && !org) continue
    const label = [...new Set([row.title, !category && row.category, !orgId && org].filter(Boolean))].join(' · ')
    if (!choices.has(label)) choices.set(label, { id: row.id, title: row.title, category: row.category, orgId: row.orgId, label })
    if (choices.size === 3) break
  }
  return [...choices.values()]
})

function reuse(row) {
  const data = formData.value
  data.category ||= row.category
  data.title ||= row.title
  data.orgId ||= row.orgId || ''
  if (!data.amount) amountInput.value?.focus()
}

function backToLedger(saved = false) {
  if (source) return router.back()
  const project = saved && route.query.project ? formData.value.projectId : route.query.project
  router.push({ path: '/finance', query: { project: project || undefined } })
}

onMounted(async () => {
  await Promise.all([projectStore.loadProjects(), orgStore.loadOrganizations(), financeStore.loadWithCatalog()])
  if (!projectStore.loaded || !orgStore.loaded || !financeStore.loaded) {
    error('表单数据加载失败，请刷新后重试')
    return
  }

  if (isEdit.value) {
    const record = financeStore.financeRecords.find(r => r.id == route.params.id)
    if (!record) { error('财务记录不存在，请返回列表'); return }
    if (record.costDetail) {
      router.replace({ path: '/finance/costs', query: { project: record.projectId, item: record.id } })
      return
    }
    const type = record.type === 'income' ? '收入' : record.type === 'expense' ? '支出' : record.type
    formData.value = { ...record, type }
  } else {
    if (route.query.project && projects.value.some(p => p.id === route.query.project)) {
      formData.value.projectId = route.query.project
    } else if (route.query.project) {
      warning('原项目已不可用，请重新选择关联项目')
    }
    if (route.query.org && organizations.value.some(o => o.id === route.query.org)) formData.value.orgId = route.query.org
  }
  formReady.value = true
})

const handleSave = async event => {
  if (!canSave.value) return
  const { valid, errors } = validate({
    type: [() => required(formData.value.type, '类型')],
    category: [() => required(formData.value.category, '分类')],
    amount: [
      () => required(formData.value.amount, '金额'),
      () => positiveNumber(formData.value.amount, '金额')
    ],
    date: [() => required(formData.value.date, '日期')]
  })

  if (!valid) {
    const firstError = Object.values(errors)[0]
    warning(firstError)
    return
  }

  saving.value = true
  try {
    const data = { ...formData.value, title: formData.value.title?.trim() || formData.value.category }
    if (isEdit.value) {
      await financeStore.updateRecord(route.params.id, data)
    } else {
      await financeStore.addRecord(data)
    }
    if (!isEdit.value && event?.submitter?.value === 'continue') {
      formData.value = { ...data, amount: '', title: '', note: '' }
      success('已保存，继续输入下一笔金额')
      await nextTick()
      amountInput.value?.focus()
      return
    }
    success('保存成功')
    backToLedger(true)
  } catch (e) {
    console.error('保存失败:', e)
    error(`保存失败：${e.message}`)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.form-container {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  padding: 24px;
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-bottom: 20px;
}

.recent {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 13px;
  margin-top: 8px;
}
.recent button {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recent button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-light);
}

.form-group {
  display: flex;
  flex-direction: column;
}

.form-label {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 8px;
}

.required {
  color: var(--danger);
}

.form-hint {
  font-size: 12px;
  color: var(--text-tertiary);
  margin-top: 4px;
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  justify-content: flex-end;
  margin-top: 24px;
}

@media (max-width: 768px) {
  .form-row {
    grid-template-columns: 1fr;
  }
}

[data-theme="dark"] .required { color: var(--danger); }
</style>
