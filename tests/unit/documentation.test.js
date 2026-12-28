import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const read = path => readFileSync(path, 'utf8')
const guides = ['README.md', 'README.en.md', 'BUILD_README.md', 'CHANGELOG.md', 'CONTRIBUTING.md',
  'tests/README.md', 'branding/README.md',
  ...readdirSync(join(root, 'docs'), { recursive: true }).filter(f => f.endsWith('.md')).map(f => join('docs', f))]

function anchors(source) {
  const titles = source.matchAll(/^#{1,6}\s+(.+)$/gm)
  return new Set([...titles].map(([, title]) =>
    title.trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-')))
}

describe('项目文档', () => {
  it('手册、目录与开发指南的相对链接、图片和章节均可访问', () => {
    const headings = new Map()
    for (const name of guides) {
      const file = resolve(root, name)
      for (const match of read(file).matchAll(/\]\(([^)\n]+)\)|(?:src|srcset)="([^"]+)"/g)) {
        const href = match[1] || match[2]
        if (/^[a-z]+:|^\/\//i.test(href)) continue
        const [path, anchor] = href.split('#')
        const target = path ? resolve(dirname(file), decodeURIComponent(path.split('?')[0])) : file
        assert.ok(!relative(root, target).startsWith('..') && existsSync(target), name + ' → ' + href)
        if (!anchor || !target.endsWith('.md')) continue
        if (!headings.has(target)) headings.set(target, anchors(read(target)))
        assert.ok(headings.get(target).has(decodeURIComponent(anchor)), name + ' → ' + href)
      }
    }
  })

  it('接口文档、两个首页与安装说明使用当前版本号', () => {
    const { version } = JSON.parse(read(join(root, 'package.json')))
    const spec = read(join(root, 'server/swagger/openapi.yaml'))
    assert.equal(spec.match(/^  version: (.+)$/m)?.[1], version)
    for (const name of ['README.md', 'README.en.md', 'BUILD_README.md']) {
      assert.ok(read(join(root, name)).includes('MediaArt-Workbench-' + version + '-win-x64.exe'), name)
    }
  })
})
