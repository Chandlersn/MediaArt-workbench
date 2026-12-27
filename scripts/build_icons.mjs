/** Encode the transparent master as a multi-resolution Windows ICO and runtime PNG.
 * Uses the same local, headless browser as the acceptance tests. No uploads. */
import { chromium } from '@playwright/test'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const source = await readFile(new URL('branding/mediaart.png', root))
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
const browser = await chromium.launch({
  channel: process.env.WORKBENCH_TEST_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true
})
try {
  const page = await browser.newPage({ offline: true })
  const encoded = await page.evaluate(async ({ png, sizes }) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    if (image.width !== image.height || image.width < 256) throw new Error('Expected a square PNG at least 256px wide')
    return sizes.map(size => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(image, 0, 0, size, size)
      return canvas.toDataURL('image/png').split(',')[1]
    })
  }, { png: source.toString('base64'), sizes })

  const frames = encoded.map(value => Buffer.from(value, 'base64'))
  const directory = Buffer.alloc(6 + 16 * sizes.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  let offset = directory.length
  for (const [i, frame] of frames.entries()) {
    const start = 6 + 16 * i
    directory[start] = directory[start + 1] = sizes[i] % 256
    directory.writeUInt16LE(1, start + 4)
    directory.writeUInt16LE(32, start + 6)
    directory.writeUInt32LE(frame.length, start + 8)
    directory.writeUInt32LE(offset, start + 12)
    offset += frame.length
  }
  await mkdir(new URL('public/images/', root), { recursive: true })
  await writeFile(new URL('public/images/mediaart.png', root), frames[sizes.indexOf(128)])
  await writeFile(new URL('favicon.ico', root), Buffer.concat([directory, ...frames]))
  console.log('MediaArt icon sizes', sizes.join(', '))
} finally {
  await browser.close()
}
