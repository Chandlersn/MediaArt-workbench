import assert from 'node:assert/strict'
import { parseCsv } from '../../src/utils/importCsv.js'
import { useResourceCategories } from '../../src/components/settings/useResourceCategories.js'
import { buildFields, configurable, exportCSV } from '../../src/components/settings/dataExport.js'

describe('设置 · 数据导出', () => {
  it('字段取全部记录的并集，优先显示已知标签，保留逗号、点号和嵌套数据', async () => {
    const rows = [
      { id: 'A', name: '甲\n乙', createdAt: 'private', customFields: { a: 1 } },
      { id: 'B', name: '姓名,"别称"', 'x.z': 0, updatedAt: 'other', 'c,d': false }
    ]
    const fields = buildFields(rows, configurable.find(s => s.key === 'players').labels)
    assert.deepEqual(fields.map(f => f.key), ['name', 'customFields', 'id', 'c,d', 'x.z'])
    const csv = await exportCSV({
      load: async keys => assert.deepEqual(keys, ['players']),
      getData: key => { assert.equal(key, 'players'); return rows }
    }, { players: true }, { players: fields.map(f => f.key) })
    assert.equal(csv.charCodeAt(0), 0xfeff)
    const matrix = parseCsv(csv, { matrix: true })
    assert.deepEqual(matrix[1], ['姓名', '报名信息（作品与指导老师等）', 'ID', 'c,d', 'x.z'])
    assert.deepEqual(matrix[2], ['甲\n乙', '{"a":1}', 'A', '', ''])
    assert.deepEqual(matrix[3], ['姓名,"别称"', '', 'B', 'false', '0'])
    assert.doesNotMatch(csv, /private|other/)
  })

  it('财务导出只读取一次关联表，未选的数据层不输出', async () => {
    const data = {
      projects: [{ id: 'p', name: '夏季,决赛' }],
      organizations: [{ id: 'o', name: '甲"校', note: '内部备注' }],
      finances: [{ id: 'f', projectId: 'p', orgId: 'o', category: '交通,出行', amount: 0, note: '车\n票' }]
    }
    const reads = []
    const csv = await exportCSV({
      load: async keys => assert.deepEqual(keys, Object.keys(data)),
      getData: key => { reads.push(key); return data[key] }
    }, { projects: true, finances: true }, { projects: ['name'] })
    assert.deepEqual(reads.sort(), Object.keys(data).sort())
    assert.doesNotMatch(csv, /机构数据|内部备注/)
    assert.deepEqual(parseCsv(csv, { matrix: true })[6], ['f', '', '交通,出行', '0', '', '甲"校', '夏季,决赛', '', '车\n票'])
  })

  it('没有选择时不触发请求，当前授权读取失败时不会使用旧缓存', async () => {
    const service = {
      load: async () => { throw new Error('permission denied') },
      getData: () => { throw new Error('unexpected cached data') }
    }
    assert.equal(await exportCSV(service, {}), '')
    await assert.rejects(exportCSV(service, { players: true }, { players: ['id'] }), /permission denied/)
  })
})

describe('设置 · 资源分类', () => {
  it('保留隐藏归档分类，陈旧编辑不能覆盖新记录，中文目录可分别添加', async () => {
    const reserved = { id: 'project', name: '项目', folder: 'projects' }
    let config = { preserved: 'yes', resourceCategories: [reserved, { id: 'a', name: 'A', folder: 'a' }] }
    let version = 0
    const errors = []
    const service = {
      load: async () => {},
      getData: () => structuredClone(config),
      getRevision: () => 'v' + version,
      setData(key, value, revision) {
        assert.equal(key, 'config')
        assert.equal(revision, 'v' + version)
        config = structuredClone(value)
      },
      save: async () => ({ _revisions: { config: 'v' + ++version } })
    }
    const editor = useResourceCategories(service, message => errors.push(message))
    await editor.loadResourceCategories()
    assert.equal(editor.resourceCategories.value.length, 1)
    editor.editCategory(editor.resourceCategories.value[0])
    await editor.removeCategory(editor.resourceCategories.value[0])
    await editor.saveCategory()
    assert.equal(errors.length, 1)
    assert.equal(version, 1)
    for (const folder of ['练习', '获奖', '练习']) {
      editor.editCategory()
      editor.newCategory.value = { name: folder, folder }
      await editor.saveCategory()
    }
    assert.equal(errors.length, 2)
    assert.equal(version, 3)
    assert.equal(config.preserved, 'yes')
    assert.equal(editor.showCategoryModal.value, true)
    assert.deepEqual(config.resourceCategories[0], reserved)
    assert.deepEqual(config.resourceCategories.map(c => c.folder), ['projects', '练习', '获奖'])
  })
})
