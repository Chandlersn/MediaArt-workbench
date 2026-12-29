const fieldKinds = new Set(['text', 'number', 'date', 'textarea', 'select', 'url'])
const validKey = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/
const normalized = value =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
const short = (value, max) => typeof value === 'string' && [...value].length <= max
const randomKey = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map(n => n.toString(16).padStart(2, '0')).join('')
export const makeFieldKey = () => `f_${randomKey()}`
export const makeLibraryId = () => `lib_${randomKey()}`
export const makeRecordId = () => `r_${randomKey()}`

const field = (key, label, kind = 'text') => ({ key, label, kind, required: false })
function defaults() {
  return [
    {
      id: 'lib_reviews',
      name: '项目复盘',
      group: '项目执行',
      icon: 'book',
      color: '#3868c9',
      desc: '记录项目的目标、执行结果与下次改进事项。',
      position: 0,
      fields: [
        field('background', '背景与目标', 'textarea'),
        field('process', '执行过程', 'textarea'),
        field('result', '实际结果', 'textarea'),
        field('retrospect', '经验与改进', 'textarea')
      ]
    },
    {
      id: 'lib_gear',
      name: '设备物料',
      group: '项目执行',
      icon: 'parcel',
      color: '#0d876b',
      desc: '管理设备型号、可用数量与存放位置。',
      position: 1,
      fields: [
        field('model', '型号规格'),
        field('quantity', '数量', 'number'),
        field('location', '存放位置'),
        field('owner', '保管人'),
        { ...field('status', '状态', 'select'), options: ['可用', '使用中', '待维修', '已报废'] }
      ]
    },
    {
      id: 'lib_contacts',
      name: '合作联系人',
      group: '合作资源',
      icon: 'team',
      color: '#8752b5',
      desc: '整理合作单位、对接人及沟通方式。',
      position: 2,
      fields: [
        field('organization', '所属单位'),
        field('role', '职务'),
        field('phone', '联系电话'),
        field('email', '邮箱'),
        field('scope', '合作内容', 'textarea')
      ]
    },
    {
      id: 'lib_venues',
      name: '场地档案',
      group: '合作资源',
      icon: 'building',
      color: '#be6928',
      desc: '保存场地位置、容量、设施与预订方式。',
      position: 3,
      fields: [
        field('address', '详细地址'),
        field('capacity', '容纳人数', 'number'),
        field('contact', '联系人'),
        field('phone', '联系电话'),
        field('facilities', '配套设施', 'textarea')
      ]
    }
  ]
}

export function validateLibrary(lib, libraries = []) {
  if (!short(lib?.name, 40) || !lib.name.trim()) return '请填写资料库名称，最多 40 个字符'
  if (!short(lib.group, 32)) return '分组最多 32 个字符'
  if (!short(lib.desc, 160)) return '说明最多 160 个字符'
  if (lib.id && !/^lib_[a-z0-9_]{1,60}$/.test(lib.id)) return '资料库编号无效'
  if (lib.position != null && (!Number.isInteger(lib.position) || lib.position < 0))
    return '资料库排序位置无效'
  if (typeof lib.icon !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(lib.icon))
    return '请选择有效图标'
  if (typeof lib.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(lib.color)) return '请选择有效颜色'
  if (
    libraries.some(
      other =>
        (!lib.id || other.id !== lib.id) &&
        normalized(other.group) === normalized(lib.group) &&
        normalized(other.name) === normalized(lib.name)
    )
  )
    return '同一分组内已有同名资料库'
  if (!Array.isArray(lib.fields) || lib.fields.length > 50) return '每个资料库最多设置 50 个字段'
  const keys = new Set()
  const labels = new Set()
  for (const [i, def] of lib.fields.entries()) {
    const row = `字段 ${i + 1}`
    if (!short(def?.label, 40) || !def.label.trim()) return `${row} 请填写名称，最多 40 个字符`
    if (typeof def.key !== 'string' || !validKey.test(def.key) || keys.has(normalized(def.key)))
      return `${row} 编号无效或重复`
    if (labels.has(normalized(def.label))) return `${row} 名称重复，请换一个名称`
    keys.add(normalized(def.key))
    labels.add(normalized(def.label))
    if (!fieldKinds.has(def.kind) || typeof def.required !== 'boolean') return `${row} 设置无效`
    if (def.kind === 'select' && !def.options?.length) return `${row} 请至少填写一个选项`
    if (['hint', 'outline', 'reviewSource'].some(key => Object.hasOwn(def, key))) {
      if (def.kind !== 'textarea' || (def.reviewSource !== undefined &&
          !['manual','overview','activity','outcome'].includes(def.reviewSource))) return `${row} 内容来源无效`
      if (!short(def.hint ?? '', 240) || !short(def.outline ?? '', 4000)) return `${row} 填写提示或提纲过长`
    }
    if (def.options !== undefined) {
      if (!Array.isArray(def.options) || def.options.some(s => typeof s !== 'string' || !s.trim()))
        return `${row} 请填写有效选项`
      if (new Set(def.options.map(normalized)).size !== def.options.length)
        return `${row} 的选项不能重复`
    }
  }
  return ''
}

function valueError(def, value) {
  if (!value.trim()) return def.required ? '为必填项' : ''
  if (def.kind === 'select' && !def.options.includes(value)) return '请重新选择可用选项'
  if (def.kind === 'number' && !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return '请填写数字'
  if (def.kind === 'date') {
    const date = new Date(value)
    if (
      !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(+date) ||
      date.toISOString().slice(0, 10) !== value
    )
      return '请填写有效日期'
  }
  if (def.kind === 'url') {
    try {
      if (/^https?:\/\//i.test(value) && new URL(value).hostname) return ''
    } catch {
      /* invalid URL */
    }
    return '请填写以 http 或 https 开头的完整网址'
  }
  return ''
}

export function validateRecord(item, library, previous) {
  if (!library) return '请选择资料库'
  if (typeof item?.title !== 'string' || !item.title.trim()) return '请填写资料标题'
  const values = item.fields ?? {}
  if (typeof values !== 'object' || Array.isArray(values)) return '资料字段格式无效'
  for (const def of library.fields) {
    const value = Object.hasOwn(values, def.key) ? values[def.key] : ''
    // An option or type can change after a record was entered. Keep an existing
    // answer readable and editable without requiring an unrelated correction.
    if (previous?.type === library.id && previous?.fields?.[def.key] === value && value) continue
    if (typeof value !== 'string') return `${def.label} 的内容格式无效`
    const issue = valueError(def, value)
    if (issue) return `${def.label} ${issue}`
  }
  return ''
}

// Labels are retained solely to display existing records. Only fields actually
// used by the old data are added to the editable history library.
export const historicalLabels = {
  goal: '目标',
  prerequisites: '前置条件',
  steps: '步骤',
  verification: '验证',
  phenomenon: '现象',
  rootCause: '根因',
  solution: '对策',
  prevention: '预防',
  background: '背景',
  process: '过程',
  result: '结果',
  retrospect: '复盘',
  point: '要点',
  note: '说明',
  source: '来源',
  summary: '摘要',
  url: '链接',
  body: '正文'
}
const oldBuckets = [
  'guide',
  'troubleshoot',
  'case',
  'tip',
  'reference',
  'solutions',
  'practices',
  'training'
]

function addHistory(data, rows) {
  let library = data.libraries.find(lib => lib.id === 'lib_history')
  if (!library) {
    library = {
      id: 'lib_history',
      name: '历史资料',
      group: '历史归档',
      icon: 'book',
      color: '#526881',
      desc: '保留早期版本的资料、字段和关联，支持继续编辑。',
      position: data.libraries.reduce((n, lib) => Math.max(n, lib.position + 1), 0),
      fields: []
    }
    let suffix = 1
    while (
      data.libraries.some(
        lib => normalized(lib.group) === library.group && normalized(lib.name) === library.name
      )
    )
      library.name = `历史资料 ${++suffix}`
    data.libraries.push(library)
    data[library.id] = []
  }
  const labels = new Set(library.fields.map(f => normalized(f.label)))
  const keys = new Set(library.fields.map(f => normalized(f.key)))
  for (const item of rows) {
    // Earlier exports sometimes carried comma-separated tags and plain text.
    if (typeof item.tags === 'string')
      item.tags = item.tags
        .split(/[,，]/)
        .map(t => t.trim())
        .filter(Boolean)
    if (item.fields != null && (Array.isArray(item.fields) || typeof item.fields !== 'object'))
      item.fields = {
        body: typeof item.fields === 'string' ? item.fields : JSON.stringify(item.fields)
      }
    if (typeof item.title === 'string' && !item.title.trim()) item.title = `未命名资料 ${item.id}`
    for (const key of Object.keys(item.fields || {})) {
      if (library.fields.length >= 50 || !validKey.test(key) || keys.has(normalized(key))) continue
      const label = Object.hasOwn(historicalLabels, key) ? historicalLabels[key] : key
      if (label.length > 40 || labels.has(normalized(label))) continue
      library.fields.push(field(key, label, key === 'url' ? 'url' : 'textarea'))
      labels.add(normalized(label))
      keys.add(normalized(key))
    }
    data[library.id].push({ ...item, type: library.id })
  }
}

export function normalizeLibraries(data = {}) {
  if (Array.isArray(data) && !data.length) return { libraries: [] }
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    (Object.hasOwn(data, 'libraries') && !Array.isArray(data.libraries))
  )
    throw new Error('资料库数据格式异常，请重新加载')
  const raw = JSON.parse(JSON.stringify(data))
  const libraries = raw.libraries ?? defaults()
  const result = { libraries }
  for (const { id } of libraries) {
    if (!/^lib_[a-z0-9_]{1,60}$/.test(id) || Object.hasOwn(result, id))
      throw new Error('资料库编号无效或重复')
    result[id] = []
  }
  // A missing definition or a repeated record ID could otherwise be silently
  // dropped by a later full-section save.
  const seen = new Set()
  const history = []
  for (const [bucket, rows] of Object.entries(raw)) {
    if (bucket === 'libraries') continue
    const legacy = oldBuckets.includes(bucket)
    if (!Array.isArray(rows) || (!Object.hasOwn(result, bucket) && !legacy))
      throw new Error('资料库数据与定义不一致，请检查备份')
    for (const row of rows) {
      if (
        !['number', 'string'].includes(typeof row?.id) ||
        !String(row.id).trim() ||
        seen.has(String(row.id))
      )
        throw new Error('资料编号无效或重复')
      seen.add(String(row.id))
      if (legacy) history.push(row)
      else result[bucket].push({ ...row, type: bucket })
    }
  }
  if (history.length) addHistory(result, history)
  libraries.sort((a, b) => a.position - b.position)
  return result
}
