// node scripts/benchmark-certificate-edit.mjs [总行数] [连续补录行数] [轮数] [--baseline]
// 使用实际补录组合函数，含创建队列、内存回写和查找下一行，排除磁盘、网络、DOM 和人为输入耗时。
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { execFileSync } from 'node:child_process'

// Both revisions use the same Vue and print-reference helpers. Load the pinned
// baseline in memory so the comparison never modifies a developer's worktree.
const baseline = process.argv.includes('--baseline')
async function loadEditor() {
  if (!baseline) return import('../src/composables/useCertificateQuickEdit.js')
  const source = execFileSync('git', ['show', '9011ec4:src/composables/useCertificateQuickEdit.js'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8'
  }).replace("'vue'", JSON.stringify(import.meta.resolve('vue')))
    .replace("'../utils/printReferences.js'", JSON.stringify(import.meta.resolve('../src/utils/printReferences.js')))
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
}
const { useCertificateQuickEdit } = await loadEditor()

const [size = 10000, count = 100, rounds = 5] = process.argv.slice(2).filter(arg => arg !== '--baseline').map(Number)
assert.ok([size, count, rounds].every(n => Number.isSafeInteger(n) && n > 0))
const split = Math.floor(size / 2)
assert.ok(count <= size - split)
const start = Math.floor((size - split - count) / 2)
const initial = Array.from({ length: size }, (_, index) => ({
  sessionId: index < split ? 'old' : 'current',
  certNumber: 'ZS-' + (index < split ? index : index - split),
  workName: '', missingWorkName: 1
}))

async function run() {
  let records = initial
  const visible = records.slice(split)
  const editor = useCertificateQuickEdit({
    canEdit: () => true,
    records: () => records,
    async update(certNumber, patch, sessionId, position) {
      const match = c => c?.certNumber === certNumber && c?.sessionId === sessionId
      const i = match(records[position]) ? position : records.findIndex(match)
      const next = records.slice()
      next[i] = { ...next[i], ...patch }
      records = next
      return next[i]
    }
  })
  const t0 = performance.now()
  assert.ok(editor.begin(visible[start], 'workName', visible))
  for (let i = 0; i < count; ++i) {
    editor.draft.value.value = '新作品' + i
    assert.ok(await editor.save(i < count - 1))
  }
  const elapsed = performance.now() - t0
  assert.equal(editor.draft.value, null)
  for (let i = 0; i < size; i++) {
    const n = i - split - start
    if (n < 0 || n >= count) assert.equal(records[i], initial[i])
    else assert.deepEqual(records[i], { ...initial[i], workName: '新作品' + n, missingWorkName: 0 })
  }
  return elapsed
}

await run()
const samples = []
for (let i = 0; i < rounds; i++) samples.push(await run())
samples.sort((a, b) => a - b)
const median = (samples[Math.floor(rounds / 2)] + samples[Math.floor((rounds - 1) / 2)]) / 2
console.log({ baseline, size, count, rounds, samplesMs: samples.map(n => n.toFixed(2)), medianMs: median.toFixed(2) })
