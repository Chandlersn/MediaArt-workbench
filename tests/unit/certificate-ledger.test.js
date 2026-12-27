import assert from 'node:assert/strict'
import fs from 'node:fs'
import { ref, shallowRef, computed } from 'vue'
import { linkCertificateRows, ROUND_ORDER } from '../../src/utils/certificateLedger.js'
import { printReferenceKey } from '../../src/utils/printReferences.js'

const source = fs.readFileSync(new URL('../../src/views/CertificatesView.vue', import.meta.url), 'utf8')
function viewSection(start, end, env, names) {
  const body = source.slice(source.indexOf(start), source.indexOf(end))
  return new Function(...Object.keys(env), `${body}\nreturn { ${names} }`)(...Object.values(env))
}

describe('Certificate ledger imports', () => {
  it('preserves first-match order for renamed organizations, aliases and duplicate names', () => {
    const orgs = [
      { id: 1, name: 'New' }, { id: 1, name: 'Duplicate ID' }, { id: 2, name: 'New' }
    ]
    const players = [
      { id: 10, name: 'A', orgName: 'Old', orgId: 1 },
      { id: 11, name: 'A', orgName: 'New' },
      { id: 12, name: 'A', orgName: 'Other' }
    ]
    const rows = ['New', 'Old', 'Other', 'Duplicate ID', 'Unknown'].map(orgName => ({ orgName, playerName: 'A' }))
    const linked = linkCertificateRows(rows, players, orgs, 'p', 'import')
    assert.deepEqual(linked.map(row => row.orgId), [1, '', '', 1, ''])
    assert.deepEqual(linked.map(row => row.playerId), [10, 10, 12, '', ''])
    assert.ok(linked.every(row => row.projectId === 'p' && row.importId === 'import'))
    assert.ok(rows.every(row => !('playerId' in row)))
  })

  it('keeps distinct names and organizations separate even with punctuation or blank fields', () => {
    const players = [
      { id: 0, name: 'A|B', orgName: 'C' },
      { id: 1, name: 'A', orgName: 'B|C' },
      { id: 2, name: 'A', orgName: '' }
    ]
    const rows = players.map(({ name, orgName }) => ({ playerName: name, orgName }))
    rows.push({ playerName: 'A', orgName: 'C' })
    assert.deepEqual(linkCertificateRows(rows, players, [], '', 'id').map(r => r.playerId), [0, 1, 2, ''])
  })

  it('round-trips both competition stages using the on-demand Excel modules in memory', async () => {
    const { buildCertificateWorkbook } = await import('../../src/services/certificateExport.js')
    const { parseCertificateFile } = await import('../../src/services/certificateImport.js')
    const { write } = await import('xlsx')
    const source = [
      { certNumber: 'Q100', certRound: ROUND_ORDER[1], orgName: 'Org', playerName: 'B' },
      { certNumber: 'P100', certRound: ROUND_ORDER[0], orgName: 'Org', playerName: 'A', workName: 'Work' }
    ]
    const { workbook } = buildCertificateWorkbook(source)
    const bytes = write(workbook, { type: 'array', bookType: 'xlsx' })
    const { rows, preview } = await parseCertificateFile({
      name: 'ledger.xlsx', size: bytes.byteLength, arrayBuffer: async () => bytes
    })
    assert.equal(preview.missingWorkName, 1)
    assert.deepEqual(rows.map(r => r.certNumber), ['P100', 'Q100'])
    assert.deepEqual(rows.map(r => r.certRound), ['省级展演', '全国展演'])
  })

  it('shares an in-flight roster request, blocks failed imports, and ignores canceled drafts', async () => {
    const errors = []
    const imports = []
    const preview = shallowRef({ fileName: 'ledger', _rows: [{ playerName: 'A', orgName: 'Org' }] })
    const draft = preview.value
    let reads = 0
    let canReadOrgs = false
    const prompts = []
    const orgStore = { loaded: false, loadOrganizations: async () => { reads++ }, organizations: [] }
    const showSync = ref(false)
    const view = viewSection('const loadingRoster =', 'const runSync =', {
      dataService: { isLoaded: key => key === 'players' || canReadOrgs },
      confirm: async ({ message }) => prompts.push(message) === 2,
      ref, preview, orgStore, showSync, importing: ref(false), importProjectId: ref('p'),
      playerStore: { loaded: true, loadPlayers: async () => {}, players: [] },
      certStore: { importCertificates: async rows => imports.push(rows) },
      linkCertificateRows, cancelImport: () => { preview.value = null },
      toastError: msg => errors.push(msg), success() {}
    }, 'toggleSync, confirmImport')
    await Promise.all([view.toggleSync(), view.confirmImport()])
    assert.equal(reads, 1)
    assert.equal(showSync.value, false)
    assert.equal(errors.length, 2)
    assert.equal(preview.value, draft)
    orgStore.loaded = true
    await view.confirmImport()
    assert.match(errors.at(-1), /查看权限/)
    assert.equal(imports.length, 0)
    assert.equal(preview.value, draft)
    canReadOrgs = true
    const canceled = view.confirmImport()
    preview.value = null
    await canceled
    assert.equal(imports.length, 0)
    preview.value = draft
    await view.confirmImport()
    assert.match(prompts[0], /选手库为空，机构库为空.*1 条缺少选手关联，1 条缺少机构关联/)
    assert.equal(imports.length, 0)
    assert.equal(preview.value, draft)
    await view.confirmImport()
    assert.equal(imports.length, 1)
    assert.equal(preview.value, null)
  })
})

describe('Certificate selection', () => {
  it('reuses filtered rows for keyword changes and refreshes search text after edits', () => {
    const rows = [
      { orgId: 'a', playerName: 'A' },
      { orgName: 'Club', playerName: 'B', instructor: 'Teacher' },
      { orgId: 'c', playerName: 'C', instructor: 'Teacher' }
    ]
    const visibleCertificates = shallowRef(rows)
    const keyword = ref('')
    const view = viewSection('const ledgerFilter =', 'const pagedRows =', {
      computed, visibleCertificates, keyword, route: { query: {} },
      ctxOrgId: ref('a'), ctxOrgName: ref('Club'), ctxProjectId: ref(''), ctxMissing: ref(false),
      filterAward: ref('未分类'), filterRound: ref(''), filterPacked: ref('待核对')
    }, 'candidates, filtered')
    const candidates = view.filtered.value
    assert.deepEqual(candidates, rows.slice(0, 2))
    keyword.value = ' TEACHER '
    assert.deepEqual(view.filtered.value, [rows[1]])
    assert.equal(view.candidates.value, candidates)
    visibleCertificates.value = [{ ...rows[1], instructor: 'Changed' }]
    assert.equal(view.filtered.value.length, 0)
    keyword.value = 'changed'
    assert.equal(view.filtered.value.length, 1)
  })

  it('counts only visible identities, preserves other sessions, and prints in ledger order', () => {
    const first = { certNumber: 'C1', sessionId: 's1' }
    const second = { certNumber: 'C2', sessionId: 's1' }
    const visibleCertificates = shallowRef([first, second])
    const view = viewSection('const certKey =', 'const showPrint =', {
      ref, computed, printReferenceKey, visibleCertificates, pagedRows: visibleCertificates
    }, 'toggleSelect, toggleSelectPage, selectedList, selectedCount')
    view.toggleSelect(second)
    view.toggleSelect(first)
    assert.equal(view.selectedCount.value, 2)
    assert.deepEqual(view.selectedList.value, [first, second])
    visibleCertificates.value = [{ ...first, sessionId: 's2' }]
    assert.equal(view.selectedCount.value, 0)
    view.toggleSelectPage()
    assert.equal(view.selectedCount.value, 1)
    visibleCertificates.value = [second]
    assert.equal(view.selectedCount.value, 1)
    view.toggleSelectPage()
    assert.equal(view.selectedCount.value, 0)
  })
})
