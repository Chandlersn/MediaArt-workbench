import fs from 'node:fs'
import assert from 'node:assert/strict'
import { computed, ref, watch } from 'vue'

function execute(file, exports, env) {
  const source = fs.readFileSync(new URL(`../../src/${file}`, import.meta.url), 'utf8')
  const js = source.match(/<script setup>([\s\S]*?)<\/script>/)?.[1] ?? source
  const body = js.replace(/^import .*$/mg, '').replace(/^export /mg, '')
  return new Function(...Object.keys(env), `${body}\nreturn { ${exports} }`)(...Object.values(env))
}

describe('Dashboard and cold entity navigation', () => {
  it('shares only concurrent dashboard reads for the same account', async () => {
    let token = 'first'
    let calls = 0
    const { loadDashboard } = execute('services/dashboard.js', 'loadDashboard', {
      getAccessToken: () => token,
      get: async url => {
        assert.equal(url, '/api/data/dashboard')
        return { success: true, data: { playerCount: ++calls } }
      }
    })
    const first = loadDashboard()
    assert.equal(loadDashboard(), first)
    token = 'second'
    const second = loadDashboard()
    assert.deepEqual(await first, { playerCount: 1 })
    assert.deepEqual(await second, { playerCount: 2 })
    assert.deepEqual(await loadDashboard(), { playerCount: 3 })
  })

  for (const [view, kind, section] of [
    ['Project', 'project', 'projects'], ['Organization', 'org', 'organizations']
  ]) {
    it(`${view} details wait for the owner, then scan files without a write`, async () => {
      const requests = []
      const store = {
        loaded: false,
        loadProjects: async () => { store.loaded = true },
        loadOrganizations: async () => { store.loaded = true },
        getProjectById: () => ({ name: 'A & B' }),
        getOrgById: () => ({ name: 'A & B' })
      }
      const { useEntityMaterials } = execute('composables/useEntityMaterials.js', 'useEntityMaterials', {
        ref,
        get: async url => {
          requests.push(url)
          return { success: true, materials: [{ file_name: 'photo.jpg', type: 'Photo' }] }
        },
        dataService: {
          load: async keys => { requests.push(keys) },
          getData: key => key === 'archiveConfig' && { [section]: { materialTypes: ['Photo'] } }
        }
      })
      const { materialOptions, materials } = execute(`views/${view}DetailView.vue`, 'materialOptions, materials', {
        computed, ref, watch, useEntityMaterials,
        useUserStore: () => ({ loadPermissions: async () => {}, can: () => false }),
        useToast: () => ({}), useConfirmDialog: () => ({}),
        useRoute: () => ({ name: `${view}Detail`, params: { id: 'fixture' } }),
        useRouter: () => ({}), useProjectStore: () => store, useOrganizationStore: () => store,
        usePlayerStore: () => ({ loadPlayers: async () => {} }),
        useCertificateStore: () => ({ loadCertificates: async () => {} })
      })
      await new Promise(resolve => setImmediate(resolve))
      assert.deepEqual(requests, [['archiveConfig'], `/api/scan-${kind}-files?name=A%20%26%20B`])
      assert.deepEqual(materialOptions.value, [{ value: 'Photo', label: 'Photo' }])
      assert.deepEqual(materials.value, [{ name: 'photo.jpg', type: 'Photo', uploadDate: '' }])
    })
  }
})
