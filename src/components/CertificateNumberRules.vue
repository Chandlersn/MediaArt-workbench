<template>
  <Modal show title="证书编号规则" size="large" :close-on-overlay="false" @close="close">
    <div class="rules" :inert="busy">
      <div class="scope">
        <div class="switch" role="group" aria-label="适用阶段">
          <button
            v-for="(label, key) in scopes"
            :key="key"
            :aria-pressed="scope === key"
            @click="scope = key"
          >
            {{ label }}
          </button>
        </div>
        <span>{{
          scope === 'national'
            ? '阶段名含“国赛”或“全国展演”时使用'
            : '适用于除国赛和全国展演以外的阶段'
        }}</span>
      </div>
      <div class="preview" aria-live="polite">
        <div>
          <strong>接下来的 3 个编号</strong>
          <span v-if="preview.last">已有 {{ preview.last }}，每次加 {{ draft.step }}</span>
          <span v-else-if="preview.samples.length">按全部批次自动续号</span>
        </div>
        <p v-if="preview.error" class="error" role="alert">{{ preview.error }}</p>
        <div v-else class="samples">
          <b v-for="sample in preview.samples" :key="sample">{{ sample }}</b>
        </div>
      </div>
      <div class="heading">
        <strong>选择样式</strong>
        <button class="link" @click="reset">恢复已保存的样式和设置</button>
      </div>
      <div class="styles" role="group" aria-label="编号样式">
        <button
          v-for="style in numberStyles"
          :key="style.name"
          :aria-pressed="draft.format === style.format"
          @click="choose(style.format)"
        >
          <strong>{{ style.name }}</strong>
          <span>{{ example(style.format) }}</span>
        </button>
      </div>
      <div v-if="has('地区') || has('前缀') || has('年份')" class="fields">
        <label v-if="has('地区')"
          >地区
          <input v-model="draft.province" class="form-input" placeholder="如 川" />
        </label>
        <label v-if="has('前缀')"
          >编号前缀
          <input v-model="draft.code" class="form-input" placeholder="如 ZS" />
        </label>
        <label v-if="has('年份')"
          >年份
          <input v-model="draft.year" inputmode="numeric" maxlength="4" class="form-input" />
        </label>
      </div>
      <div class="fields">
        <label
          >从几号开始
          <input v-model.number="draft.start" type="number" min="0" step="1" class="form-input" />
        </label>
        <label
          >流水号最少几位
          <input
            v-model.number="draft.width"
            type="number"
            min="1"
            max="20"
            step="1"
            class="form-input"
          />
        </label>
        <label
          >每次增加
          <input v-model.number="draft.step" type="number" min="1" step="1" class="form-input" />
        </label>
      </div>
      <p class="hint">
        设为 4 位时，1 会显示为 0001。同一格式的编号会从已有最大号码继续，或从更高的起始号码开始。
        <span v-if="draft.format.split('{流水号}').length > 2">多处流水号使用同一个数，一起递增。</span>
      </p>
      <button
        class="custom-toggle"
        aria-controls="number-custom"
        :aria-expanded="custom[scope]"
        @click="custom[scope] = !custom[scope]"
      >
        <WorkspaceIcon name="expand" :size="15" />自由组合格式
      </button>
      <section v-show="custom[scope]" id="number-custom">
        <input ref="editor" v-model="draft.format" class="form-input" aria-label="自定义编号格式" />
        <div class="tools">
          <button
            v-for="name in Object.keys(numberFields)"
            :key="name"
            @mousedown.prevent
            @click="insert(name)"
          >
            ＋ {{ name }}
          </button>
          <span>直接输入固定文字，点按钮在光标处插入。</span>
        </div>
      </section>
    </div>
    <template #footer>
      <p v-if="failure" role="alert" class="error save-error">{{ failure }}</p>
      <p class="footnote">对所有项目的新证书生效，已有编号不变。</p>
      <button class="btn-secondary" :disabled="busy" @click="close">取消</button>
      <button class="btn-primary" :disabled="busy || !!preview.error" @click="save">
        {{ busy ? '保存中…' : '保存规则' }}
      </button>
    </template>
  </Modal>
</template>

<script setup>
import { computed, ref, nextTick, watch } from 'vue'
import Modal from './Modal.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'
import { draftFor, ruleFromDraft, numberStyles, numberFields } from '../utils/numberEditor.js'
import { formatNumber, sampleNumbers } from '../utils/certificateNumbers.js'

const props = defineProps({
  settings: { type: Object, required: true },
  initialScope: { type: String, required: true },
  used: { type: Set, required: true },
  persist: { type: Function, required: true }
})
const emit = defineEmits(['close'])
const scopes = { province: '常规阶段', national: '国赛 / 全国展演' }
const scope = ref(props.initialScope)
const initial = {
  province: draftFor(props.settings, 'province'),
  national: draftFor(props.settings, 'national')
}
const drafts = ref({ province: { ...initial.province }, national: { ...initial.national } })
const draft = computed(() => drafts.value[scope.value])
const isCustom = d => !numberStyles.some(style => style.format === d.format)
const custom = ref({ province: isCustom(initial.province), national: isCustom(initial.national) })
const busy = ref(false)
const failure = ref('')
const editor = ref(null)
const has = name => draft.value.format.includes('{' + name + '}')
const close = () => {
  if (!busy.value) emit('close')
}
watch(
  [scope, drafts],
  () => {
    failure.value = ''
  },
  { deep: true }
)

function reset() {
  drafts.value[scope.value] = { ...initial[scope.value] }
  custom.value[scope.value] = isCustom(draft.value)
}
function choose(format) {
  draft.value.format = format
  custom.value[scope.value] = false
}
function example(format) {
  const rule = { ...draft.value, format }
  try {
    return formatNumber(ruleFromDraft(rule), rule.start)
  } catch {
    return '请检查输入'
  }
}
async function insert(name) {
  const input = editor.value
  const token = '{' + name + '}'
  const { selectionStart: from, selectionEnd: to, value } = input
  draft.value.format = value.slice(0, from) + token + value.slice(to)
  await nextTick()
  input.focus()
  input.setSelectionRange(from + token.length, from + token.length)
}
function getRule(key) {
  return ruleFromDraft(drafts.value[key], initial[key], props.settings.templates[key])
}
const preview = computed(() => {
  try {
    return sampleNumbers(getRule(scope.value), props.used)
  } catch (err) {
    return { samples: [], error: err.message }
  }
})

async function save() {
  if (busy.value || preview.value.error) return
  const patch = { templates: {}, numbering: {} }
  for (const key of Object.keys(scopes)) {
    if (JSON.stringify(drafts.value[key]) === JSON.stringify(initial[key])) continue
    try {
      const { template, ...values } = getRule(key)
      const result = sampleNumbers({ ...values, template }, props.used)
      if (result.error) throw new Error(result.error)
      patch.templates[key] = template
      patch.numbering[key] = values
    } catch {
      scope.value = key
      return
    }
  }
  if (!Object.keys(patch.templates).length) return close()
  busy.value = true
  try {
    await props.persist(patch)
    emit('close')
  } catch (err) {
    failure.value = '保存失败，已保留输入。' + (err.message || '请重试')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.rules {
  display: grid;
  gap: 14px;
  color: var(--text-primary);
  overflow-wrap: anywhere;
  font-size: 14px;
}
.rules button {
  color: inherit;
  font: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  padding: 0;
}
.rules p,
.footnote,
.save-error {
  margin: 0;
}
.scope,
.preview > div,
.heading,
.tools,
.custom-toggle {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.scope span,
.preview span,
.hint,
.tools span,
.footnote,
.save-error {
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.switch {
  display: flex;
  background: var(--bg-primary);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 3px;
}
.switch button {
  padding: 7px 12px;
  border-radius: 7px;
  font-size: 13px;
}
.switch [aria-pressed='true'] {
  background: var(--accent);
  color: white;
}
.preview {
  border-radius: 12px;
  padding: 16px;
  background: var(--accent-light);
  border: 1px solid var(--banner-border);
}
.preview > div:first-child,
.heading {
  justify-content: space-between;
}
.preview .samples {
  margin-top: 10px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  color: var(--accent);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.preview .error {
  margin-top: 8px;
}
.rules .link,
.rules .custom-toggle {
  font-size: 13px;
  color: var(--accent);
}
.rules .link:hover {
  text-decoration: underline;
}
.styles {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.styles button,
.tools button {
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 11px;
  font-size: 13px;
  text-align: left;
}
.styles span {
  display: block;
  color: var(--text-secondary);
  margin-top: 6px;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.styles button:hover,
.tools button:hover,
.styles [aria-pressed='true'] {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-light);
}
.styles [aria-pressed='true'] span {
  color: inherit;
}
.fields {
  display: grid;
  gap: 14px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.fields label {
  display: grid;
  gap: 6px;
  font-size: 13px;
}
.rules input {
  min-width: 0;
  width: 100%;
}
.hint {
  margin-top: -6px !important;
}
.custom-toggle {
  justify-self: start;
  gap: 5px;
}
.custom-toggle[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.tools {
  margin-top: 9px;
  gap: 6px;
}
.tools button {
  padding: 6px 9px;
}
.footnote {
  margin-right: auto;
  align-self: center;
}
.error {
  color: var(--danger);
}
.save-error {
  flex-basis: 100%;
}
@media (max-width: 620px) {
  .styles,
  .fields {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .preview .samples {
    grid-template-columns: 1fr;
    gap: 5px;
  }
  .footnote {
    flex-basis: 100%;
  }
}
</style>
