import { reactive } from 'vue'
import * as dataService from '../services/dataService.js'
import { blankField, fieldError, fieldScopes } from '../utils/extraFields.js'

export async function loadDefaultFields(scope) {
  const key = fieldScopes[scope].section
  await dataService.load([key])
  const fields = dataService.getData(key)?.fields
  if (!dataService.getRevision(key) || !Array.isArray(fields)) throw new Error('无法读取常用字段，请刷新后重试')
  return fields
}

export function useExtraFields(scope) {
  const key = fieldScopes[scope].section
  let revision, initial
  const editor = reactive({
    rows: [],
    defaults: [],
    async prepare(record) {
      const fields = await loadDefaultFields(scope)
      revision = dataService.getRevision(key)
      initial = JSON.stringify(fields)
      editor.defaults = fields
      // Existing records are snapshots. Only new records receive empty defaults.
      if (record) editor.rows = JSON.parse(JSON.stringify(record.extraFields ?? []))
      else editor.rows = fields.map(blankField)
    },
    collect() {
      const checked = []
      for (const row of editor.rows) {
        const msg = fieldError(scope, row, checked)
        if (msg) throw new Error('「' + row.name + '」' + msg)
        checked.push(row)
      }
      const fields = JSON.parse(JSON.stringify(editor.rows))
      const defaults = JSON.stringify(editor.defaults) === initial ? undefined : {
        key, revision, value: { fields: JSON.parse(JSON.stringify(editor.defaults)) }
      }
      return { fields, defaults }
    }
  })
  return editor
}
