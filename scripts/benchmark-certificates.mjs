// node scripts/benchmark-certificates.mjs [证书数] [轮数]
// 仅计时确认导入时的机构和选手关联，包含建索引，不含解析 XLSX、网络和落盘。
import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { linkCertificateRows } from '../src/utils/certificateLedger.js'

const size = Number(process.argv[2] || 5000)
const rounds = Number(process.argv[3] || 3)
assert.ok([size, rounds].every(n => Number.isSafeInteger(n) && n > 0))
const organizations = reactive(Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `机构${i}` })))
const players = reactive(Array.from({ length: size }, (_, i) => ({
  id: `p${i}`, name: `选手${i}`, orgId: i % 100 + 1, orgName: i % 2 ? `机构${i % 100}` : ''
})))
const rows = players.map((p, i) => ({
  certNumber: `Q${i + 1}`, playerName: p.name, orgName: organizations[p.orgId - 1].name,
  certRound: '全国展演', workName: `作品${i}`, award: '金奖'
}))

// 保留原版逐行 find 作为对照。两边使用相同的输入和 Vue 响应式选手、机构数组。
function previous() {
  return rows.map(row => {
    const org = organizations.find(o => o.name === row.orgName)
    const player = players.find(p => p.name === row.playerName &&
      (p.orgName === row.orgName || organizations.find(o => o.id === p.orgId)?.name === row.orgName))
    return { ...row, projectId: 'P', orgId: org ? org.id : '', playerId: player ? player.id : '', importId: 'I' }
  })
}
const current = () => linkCertificateRows(rows, players, organizations, 'P', 'I')
const expected = previous()
assert.deepEqual(current(), expected)

function medianMs(fn) {
  const times = []
  for (let i = 0; i < rounds; i++) {
    const start = performance.now()
    const result = fn()
    times.push(performance.now() - start)
    assert.deepEqual(result, expected)
  }
  return times.sort((a, b) => a - b)[Math.floor(rounds / 2)]
}

const before = medianMs(previous)
const after = medianMs(current)
console.log(`证书关联 ${size} 条、选手 ${size} 人、机构 100 家，预热 1 次，${rounds} 轮中位数，逐行校验通过`)
console.log(`逐行查找 ${before.toFixed(2)} ms，索引关联 ${after.toFixed(2)} ms，提速 ${(before / after).toFixed(1)} 倍`)
