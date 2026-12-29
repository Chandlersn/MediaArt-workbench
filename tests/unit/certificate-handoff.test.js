import assert from 'node:assert/strict'
import { ref } from 'vue'
import bridge from '../../electron/printpress.cjs'
import {
  checkedHandoff,
  certificateColumns,
  certificateKeys
} from '../../src/utils/certificateFields.js'
import {
  canSendDirect,
  useCertificateHandoff
} from '../../src/composables/useCertificateHandoff.js'
import { certKey } from '../../src/composables/useCertificateLedger.js'

const record = {
  certNumber: '010',
  sessionId: 'first',
  playerName: '安妮',
  workName: '小河',
  instructor: '张老师',
  category: '钢琴',
  level: '五级',
  projectName: '新年展演'
}
const sameNumber = { ...record, sessionId: 'second', playerName: '杨冬' }
const preview = {
  columns: certificateColumns,
  rows: [['010', '安妮', '', '', '', '小河', '张老师', '', '钢琴', '五级', '新年展演']],
  withdrawn: []
}
const request = {
  sessionId: 'first',
  selected: [record],
  filtered: [record, { ...record, certNumber: '011' }],
  ready: true,
  direct: true
}

function example(options = {}) {
  const problems = []
  const changes = []
  const model = {
    certificates: ref([sameNumber, record]),
    selectedList: ref([record]),
    filtered: ref([record]),
    activeSessionId: ref('first'),
    canEditCertificates: ref(true),
    updateCert: async (...args) => {
      changes.push(args)
      return args[1]
    },
    warning: msg => problems.push(msg),
    toastError: msg => problems.push(msg),
    success() {},
    ...options
  }
  return { ...useCertificateHandoff(model), model, changes, problems }
}
const issue = { number: '010', scope: 'selected', column: 'workName' }

describe('批印坊名单核对和补录', () => {
  it('证书号按批次区分，没有批次时仅等同未填批次', () => {
    assert.notEqual(certKey(record), certKey(sameNumber))
    assert.equal(certKey({ certNumber: '010' }), certKey({ certNumber: '010', sessionId: '' }))
    assert.notEqual(certKey({ certNumber: '010' }), certKey({ certNumber: 10 }))
  })
  it('客户端、Excel 和桌面交接列名一致，缺列、错位或串批停止', () => {
    assert.deepEqual(bridge.columns, certificateColumns)
    assert.equal(checkedHandoff(preview, ['010']), preview)
    assert.ok(checkedHandoff({ ...preview, withdrawn: ['011'] }, ['011', '010']))
    for (const bad of [
      { columns: certificateColumns.slice(0, 8) },
      { columns: certificateColumns.toReversed() },
      { rows: [preview.rows[0].slice(0, 8)] },
      { rows: [preview.rows[0].with(0, '011')] },
      { rows: [preview.rows[0].with(8, null)] },
      { rows: [], withdrawn: ['011'] }
    ])
      assert.throws(() => checkedHandoff({ ...preview, ...bad }, ['010']), /核对/)
    assert.equal(
      canSendDirect(request, 'selected', { ...preview, reviewGroups: ['010'] }, 0),
      false
    )
  })

  it('只对明确点击且与最新台账逐列一致的名单进入本机确认', () => {
    assert.equal(canSendDirect(request, 'selected', preview, 0), true)
    assert.equal(canSendDirect(request, 'selected', preview, 1), false)
    assert.equal(canSendDirect(request, 'filtered', preview, 0), false)
    for (const patch of [
      { guard: {} },
      { direct: false },
      { ready: false },
      { sessionId: 'second' }
    ])
      assert.equal(canSendDirect({ ...request, ...patch }, 'selected', preview, 0), false)
    for (let i = 0; i < certificateKeys.length; i++) {
      const row = preview.rows[0].slice()
      row[i] += '改'
      assert.equal(canSendDirect(request, 'selected', { ...preview, rows: [row] }, 0), false)
    }
    assert.equal(canSendDirect(request, 'selected', { ...preview, withdrawn: ['011'] }, 0), false)
  })
  it('缺姓名、作品或已退赛的名单停在复核页', () => {
    for (const patch of [
      { playerName: ' ' },
      { workName: '' },
      { missingWorkName: 1 },
      { isWithdrawn: 1 }
    ]) {
      const current = { ...record, ...patch }
      const row = preview.rows[0].slice()
      row[1] = current.playerName
      row[5] = current.workName
      assert.equal(
        canSendDirect(
          { ...request, selected: [current] },
          'selected',
          { ...preview, rows: [row] },
          0
        ),
        false
      )
    }
  })
  it('筛选行消失后保留交接范围，补录同号证书只影响原批次，补录后不会直接交接', async () => {
    const view = example()
    view.openHandoff(true)
    await view.fillIssue(issue)
    assert.equal(view.editing.value.playerName, '安妮')
    view.model.filtered.value.splice(0)
    view.model.selectedList.value = []
    view.editing.value.workName = '新作品'
    await view.saveEdit()
    assert.equal(view.changes[0][2], 'first')
    assert.equal(view.changes[0][1].missingWorkName, 0)
    assert.equal(view.handoff.value.direct, false)
    assert.equal(view.handoff.value.scope, 'selected')
    assert.equal(view.handoff.value.filtered.length, 1)
    assert.equal(view.handoff.value.selected.length, 1)
    assert.equal(view.editing.value, null)
  })
  it('取消不会写入，重新补录后仍是原始值', async () => {
    const view = example()
    view.openHandoff()
    await view.fillIssue(issue)
    view.editing.value.workName = '丢弃'
    view.closeEdit()
    await view.fillIssue(issue)
    assert.equal(view.editing.value.workName, '小河')
    assert.equal(view.changes.length, 0)
  })
  it('保存中不能取消或重复提交，失败时保留草稿', async () => {
    let complete
    let count = 0
    const view = example({
      updateCert: () =>
        new Promise(resolve => {
          count++
          complete = resolve
        })
    })
    view.openHandoff()
    await view.fillIssue(issue)
    view.editing.value.workName = '待重试'
    const pending = view.saveEdit()
    view.closeEdit()
    await view.saveEdit()
    assert.equal(count, 1)
    complete(null)
    await pending
    assert.equal(view.editing.value.workName, '待重试')
    assert.match(view.problems[0], /不存在/)
  })
  it('无编辑权限、跨批、越界或历史重号均不打开补录', async () => {
    const view = example()
    view.openHandoff()
    view.model.canEditCertificates.value = false
    await view.fillIssue(issue)
    assert.equal(view.editing.value, null)
    view.model.canEditCertificates.value = true
    await view.fillIssue({ ...issue, number: '999' })
    await view.fillIssue({ ...issue, column: 'sessionId' })
    view.model.activeSessionId.value = 'second'
    await view.fillIssue(issue)
    assert.equal(view.editing.value, null)
    view.model.activeSessionId.value = 'first'
    view.model.certificates.value.push({ ...record })
    await view.fillIssue(issue)
    assert.equal(view.editing.value, null)
    assert.match(view.problems.at(-1), /无法确定/)
  })
})
