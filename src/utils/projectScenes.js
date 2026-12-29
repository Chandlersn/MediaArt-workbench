import { blankField, fieldKey } from './extraFields.js'

// These are starting points for a single new project, never shared field or stage settings.
export const projectScenes = [
  {
    type: '比赛活动',
    title: '举办比赛',
    icon: 'stage',
    stages: ['初赛', '复赛', '决赛'],
    fees: ['评委费', '证书奖品', '场地费', '活动物料'],
    wages: ['评委费', '主持费', '执行费'],
    fields: [
      { name: '比赛场地', type: 'text' },
      { name: '参赛组别', type: 'text' },
      { name: '报名截止日', type: 'date' }
    ]
  },
  {
    type: '培训活动',
    title: '开展培训',
    icon: 'book',
    stages: ['入班', '授课', '结业'],
    fees: ['讲师费', '教材费', '场地费', '设备费'],
    wages: ['讲师费', '助教费', '班务费'],
    fields: [
      { name: '授课老师', type: 'text' },
      { name: '培训地点', type: 'text' },
      { name: '总课时', type: 'number' }
    ]
  },
  {
    type: '艺术展演',
    title: '组织演出',
    icon: 'team',
    stages: ['排练', '彩排', '正式演出'],
    fees: ['演出费', '舞台搭建', '灯光音响', '服装道具'],
    wages: ['演出费', '主持费', '舞台执行费'],
    fields: [
      { name: '演出场地', type: 'text' },
      { name: '演出场次', type: 'number' },
      { name: '彩排日期', type: 'date' }
    ]
  },
  {
    type: '展览活动',
    title: '举办展览',
    icon: 'images',
    stages: ['征集', '布展', '展出'],
    fees: ['布展费', '作品运输', '展品保险', '场地费'],
    wages: ['布展费', '讲解费', '策展费'],
    fields: [
      { name: '展览场馆', type: 'text' },
      { name: '策展人', type: 'text' },
      { name: '展位数量', type: 'number' }
    ]
  }
]

export const sceneFor = type => projectScenes.find(item => item.type === type)

// ExtraFieldsEditor replaces edited rows. Only withdraw the exact untouched blanks we supplied.
export function applySceneFields(rows, previous, scene) {
  const retained = rows.filter(row => row.value !== '' || !previous.includes(row))
  const used = new Set(retained.map(row => fieldKey(row.name)))
  const missing = (scene?.fields || []).filter(field => !used.has(fieldKey(field.name)))
  const added = missing.slice(0, Math.max(0, 100 - retained.length)).map(blankField)
  return { rows: [...retained, ...added], added, limited: added.length < missing.length }
}
