import assert from 'node:assert/strict'
import { ref, shallowRef, nextTick } from 'vue'
import { useCertificateLedger, useCertificateSelection } from '../../src/composables/useCertificateLedger.js'
import { useCertificateIntake } from '../../src/composables/useCertificateIntake.js'
import { linkCertificateRows, ROUND_ORDER } from '../../src/utils/certificateLedger.js'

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

  it('ignores stale or cancelled Excel previews and blocks an import if the project changed', async () => {
    const files = new Map()
    const imports = []
    const view = useCertificateIntake({
      parseFile: file => new Promise(resolve => files.set(file.name, resolve)),
      isLoaded: () => true,
      orgStore: { loaded: true, organizations: [{ id: 'o', name: 'Org' }], loadOrganizations() {} },
      playerStore: { loaded: true, players: [{ id: 'a', name: 'A', orgId: 'o' }], loadPlayers() {} },
      certStore: { importCertificates: rows => imports.push(rows) },
      toastError: assert.fail, success() {}
    })
    const preview = { preview: { unique: 1 }, rows: [{ playerName: 'A', orgName: 'Org' }] }
    const choose = name => view.onFileChange({ target: { files: [{ name }] } })
    const oldest = choose('old.xlsx')
    const current = choose('new.xlsx')
    files.get('new.xlsx')(preview)
    await current
    files.get('old.xlsx')(preview)
    await oldest
    assert.equal(view.preview.value.fileName, 'new.xlsx')
    view.importProjectId.value = 'p'
    const pending = view.confirmImport()
    view.importProjectId.value = 'other'
    await pending
    assert.deepEqual(imports, [])
    const cancelled = choose('cancelled.xlsx')
    view.cancelImport()
    files.get('cancelled.xlsx')(preview)
    await cancelled
    assert.equal(view.preview.value, null)
  })

  it('shares an in-flight roster request, blocks failed imports, and ignores canceled drafts', async () => {
    const errors = []
    const imports = []
    const draft = { fileName: 'ledger', _rows: [{ playerName: 'A', orgName: 'Org' }] }
    let reads = 0
    let canReadOrgs = false
    const prompts = []
    const orgStore = { loaded: false, loadOrganizations: async () => { reads++ }, organizations: [] }
    const view = useCertificateIntake({
      isLoaded: key => key === 'players' || canReadOrgs,
      confirm: async ({ message }) => prompts.push(message) === 2,
      orgStore, playerStore: { loaded: true, loadPlayers: async () => {}, players: [] },
      certStore: { importCertificates: async rows => imports.push(rows) },
      toastError: msg => errors.push(msg), success() {}
    })
    const { preview, showSync } = view
    preview.value = draft
    view.importProjectId.value = 'p'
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
    const view = useCertificateLedger({ visibleCertificates })
    view.setQuery({ orgId: 'a', orgName: 'Club', award: '未分类', packed: '待核对' })
    const { keyword } = view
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

  it('preserves report and exact-number scopes, then resets an invalid page after filtering', async () => {
    const visibleCertificates = shallowRef([
      { certNumber: 'A', projectId: 'winter', missingWorkName: 1 },
      { certNumber: 'AA', projectId: 'winter', missingWorkName: 1 },
      { certNumber: 'withdrawn', projectId: 'winter', isWithdrawn: 1, missingWorkName: 1 },
      { certNumber: 'B', projectId: 'summer', missingWorkName: 1 }
    ])
    const view = useCertificateLedger({ visibleCertificates, activeSessionId: ref('s'), projectOptions: ref([]) })
    view.setQuery({ projectId: 'winter', reportIssue: 'work', sessionId: 's', certNumber: 'A' })
    assert.equal(view.candidates.value.length, 2)
    assert.deepEqual(view.filtered.value, [visibleCertificates.value[0]])
    view.keyword.value = ''
    view.onPageSizeChange(1)
    view.currentPage.value = 2
    await nextTick()
    assert.equal(view.pagedRows.value[0].certNumber, 'AA')
    view.keyword.value = 'A'
    await nextTick()
    assert.equal(view.currentPage.value, 1)
    view.clearScope()
    assert.equal(view.reportIssue.value, '')
    assert.equal(view.candidates.value.length, 4)
  })

  it('counts only visible identities, preserves other sessions, and prints in ledger order', () => {
    const first = { certNumber: 'C1', sessionId: 's1' }
    const second = { certNumber: 'C2', sessionId: 's1' }
    const visibleCertificates = shallowRef([first, second])
    const view = useCertificateSelection(visibleCertificates, visibleCertificates)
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
