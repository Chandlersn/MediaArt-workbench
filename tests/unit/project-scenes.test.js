import assert from 'node:assert/strict'
import { reactive, ref } from 'vue'
import { projectScenes, sceneFor, applySceneFields } from '../../src/utils/projectScenes.js'
import { fieldError, blankField } from '../../src/utils/extraFields.js'
import { stageListError } from '../../src/utils/stages.js'

describe('项目场景', () => {
  it('四种原项目类型均有可用阶段和选填字段，未知类型不套用', () => {
    assert.deepEqual(
      projectScenes.map(item => item.type),
      ['比赛活动', '培训活动', '艺术展演', '展览活动']
    )
    assert.equal(sceneFor('其他活动'), undefined)
    for (const scene of projectScenes) {
      assert.equal(stageListError(scene.stages), '')
      const { rows } = applySceneFields([], [], scene)
      assert.ok(rows.length > 0)
      rows.forEach((row, i) => {
        assert.equal(row.value, '')
        assert.equal(fieldError('projects', row, rows.slice(0, i)), '')
      })
    }
  })
  it('同名常用字段优先，切换及取消时保留已填写内容、用户改名的空字段和常用字段', () => {
    const saved = blankField({ name: '授课老师', type: 'select', options: ['周老师'] })
    const first = applySceneFields([saved], [], sceneFor('培训活动'))
    assert.equal(first.rows.length, 3)
    assert.equal(first.rows[0], saved)
    const custom = reactive({ rows: first.rows })
    const previous = ref(first.added)
    custom.rows[1] = { ...custom.rows[1], name: '校区' }
    custom.rows[2] = { ...custom.rows[2], value: '0' }
    const second = applySceneFields(custom.rows, previous.value, sceneFor('艺术展演'))
    const cleared = applySceneFields(reactive(second.rows), ref(second.added).value, undefined)
    assert.deepEqual(cleared.rows, [
      saved,
      { name: '校区', type: 'text', value: '' },
      { name: '总课时', type: 'number', value: '0' }
    ])
    assert.equal(sceneFor('培训活动').fields[1].name, '培训地点')
  })
  it('不突破表单上限，手动移除的字段不会随取消操作恢复', () => {
    const rows = Array.from({ length: 99 }, (_, i) =>
      blankField({ name: '字段' + i, type: 'text' })
    )
    const limited = applySceneFields(rows, [], sceneFor('展览活动'))
    assert.equal(limited.limited, true)
    assert.equal(limited.rows.length, 100)
    const cleared = applySceneFields(limited.rows.slice(1), limited.added, undefined)
    assert.deepEqual(cleared.rows, rows.slice(1))
  })
})
