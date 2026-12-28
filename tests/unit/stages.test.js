import assert from 'node:assert/strict'
import { defaultStages, stagesFor, stageListError, withHistory, nextStage } from '../../src/utils/stages.js'
import { previewRegistration, readSheet } from '../../src/utils/registration.js'
import { useCertificateIntake } from '../../src/composables/useCertificateIntake.js'

describe('Competition stages', () => {
  it('keeps retired names visible without promoting into them or wrapping at the end', () => {
    const common = ['征集', '展映']
    const names = ['校选', '联演', '汇演']
    assert.equal(stagesFor({}, []), defaultStages)
    assert.equal(stagesFor({ stageNames: [] }, common), common)
    assert.equal(stagesFor({ stageNames: names }, common), names)
    assert.deepEqual(withHistory(names, ['', '初赛', '校选', '初赛']), [...names, '初赛'])
    assert.equal(nextStage(names, '校选'), '联演')
    assert.equal(nextStage(names, '汇演'), '')
    assert.equal(nextStage(names, '初赛'), '')
  })

  it('rejects duplicate, unsafe and oversized lists', () => {
    for (const list of [[], ['Ａ', 'a'], ['A/B'], ['通用资料'], ['__proto__'], ['NUL.txt'],
      ['场'.repeat(51)], Array.from({ length: 51 }, (_, i) => String(i))]) {
      assert.ok(stageListError(list))
    }
    assert.equal(stageListError(['合唱 A 组', '台前评审', '秋季展演']), '')
  })

  it('defaults every spreadsheet row independently and retains explicit stages', () => {
    const projects = [{ id: 'a', name: '春季', stageNames: ['校选', '联演'] },
      { id: 'b', name: '夏季', stageNames: ['区选', '联演'] }, { id: 'c', name: '冬季' }]
    const context = { projects, organizations: [], players: [], commonStages: ['征集', '展映'] }
    const { rows } = readSheet([['姓名', '项目', '阶段'],
      ['甲', '春季'], ['乙', '夏季'], ['丙', '冬季'], ['丁', '夏季', '特邀'], ['戊', '春季', '../非法']], '名单.csv')
    const result = previewRegistration(rows, context)
    assert.deepEqual(result.slice(0, 4).map(r => r.player.stage), ['校选', '区选', '征集', '特邀'])
    assert.ok(result.slice(0, 4).every(r => r.checked))
    assert.ok(!result[4].checked && result[4].error)
    const scoped = previewRegistration(rows, context, { project: 'a', stage: '联演' })
    assert.equal(scoped[0].player.stage, '联演')
    assert.equal(scoped[1].player.stage, '区选')
    assert.ok(scoped[1].review && !scoped[1].checked)
  })

  it('scopes certificate sync by project and optionally by current stage', async () => {
    const players = [{ id: 1, projectId: 'a', stage: '校选' }, { id: 2, projectId: 'a', stage: '联演' },
      { id: 3, projectId: 'b', stage: '联演' }]
    const calls = []
    const warnings = []
    const intake = useCertificateIntake({
      playerStore: { loaded: true, players }, orgStore: { loaded: true },
      certStore: { syncFromPlayers: async (list, orgs, options) => {
        calls.push([list.map(p => p.id), options.certRound])
        return { created: list.length, updated: 0 }
      } },
      warning: message => warnings.push(message), success: () => {}, toastError: assert.fail
    })
    intake.syncProjectId.value = 'a'
    intake.syncRound.value = '联演'
    assert.equal(intake.syncCount.value, 2)
    intake.matchStage.value = true
    assert.equal(intake.syncCount.value, 1)
    await intake.runSync()
    intake.syncRound.value = '已结束'
    await intake.runSync()
    assert.deepEqual(calls, [[[2], '联演']])
    assert.match(warnings[0], /没有可同步/)
  })

  it('summarizes all awards by stage in Excel without reimporting summary rows', async () => {
    const { buildCertificateWorkbook } = await import('../../src/services/certificateExport.js')
    const { parseCertificateFile } = await import('../../src/services/certificateImport.js')
    const { write, utils } = await import('xlsx')
    const source = ['校选', '校选', '联演', '省级展演', '全国展演'].map((certRound, index) => ({
      certNumber: 'M' + index, playerName: '参演者' + index, award: '金奖', certRound, orgName: '艺术团'
    }))
    const { workbook } = buildCertificateWorkbook(source)
    const table = utils.sheet_to_json(workbook.Sheets['③ 赛事阶段统计'], { header: 1 })
    assert.deepEqual(table.find(r => r[0] === '校选').slice(2), ['艺术团', '金奖', 2])
    assert.equal(table.at(-1)[4], 5)
    const bytes = write(workbook, { type: 'array', bookType: 'xlsx' })
    const { rows, preview } = await parseCertificateFile({
      name: '名单.xlsx', size: bytes.byteLength, arrayBuffer: async () => bytes
    })
    assert.equal(preview.byRound['校选'], 2)
    assert.deepEqual(rows.map(r => r.certRound).sort(), source.map(r => r.certRound).sort())
  })
})
