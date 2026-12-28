export const defaultStages = Object.freeze(['初赛', '复赛', '市赛', '省赛', '国赛', '半决赛', '决赛'])
export const stageKey = name => name.normalize('NFKC').trim().toLowerCase()
const reserved = new Set(['__custom__', '__proto__', 'constructor', 'prototype', '通用资料'])

export function stageError(name) {
  if (typeof name !== 'string' || !name.trim()) return '请填写阶段名称'
  if ([...name].length > 50) return '阶段名称最多 50 个字符'
  if (name !== name.trim() || /[<>:"/\\|?*\p{Cc}]|\.\.|\.$/u.test(name) ||
      /^(\.by-id$|(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$))/i.test(name) ||
      reserved.has(stageKey(name))) return '阶段名称含归档不支持的字符或保留名称'
  return ''
}

export function stageListError(names) {
  if (!names.length) return '请至少保留一个阶段'
  if (names.length > 50) return '每套流程最多 50 个阶段'
  const seen = new Set()
  for (const name of names) {
    const problem = stageError(name)
    if (problem) return problem
    const key = stageKey(name)
    if (seen.has(key)) return '阶段名称不能重复'
    seen.add(key)
  }
  return ''
}

export const stagesFor = (project, common) =>
  project?.stageNames?.length ? project.stageNames : common?.length ? common : defaultStages

// A retired stage may still have records or files. Keep it in the relevant view only.
export const withHistory = (stages, history) => [...new Set([...stages, ...history.filter(Boolean)])]

export function nextStage(stages, current) {
  const index = stages.indexOf(current)
  return index < 0 ? '' : stages[index + 1] || ''
}
