import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import type { Report } from './harness'

/**
 * PD-90: creating a sticker must produce a REAL 512 x 512 transparent WebP of at most 100 KB, with no photo metadata,
 * in every browser. This fails if a browser cannot produce WebP (Safari used to answer a PNG, the bug this guards).
 *
 * The page is served with Admin Web's real Content-Security-Policy, read from the nginx template, so a policy that
 * blocks the WebAssembly encoder fails here too.
 */

function adminWebPolicy(): string {
  const template = readFileSync(new URL('../infra-nginx/default.conf.template', import.meta.url), 'utf8')
  const line = template.split('\n').find((l) => /^\s*default\s+"default-src/.test(l))
  if (!line) throw new Error('Admin Web policy not found in the nginx template')
  const policy = line.slice(line.indexOf('"') + 1, line.lastIndexOf('"'))
  return policy.replace(/\$\{[A-Z_]+\}/g, 'http://127.0.0.1:1')
}

test.beforeEach(async ({ page }) => {
  const csp = adminWebPolicy()
  // Exactly the production policy; only connect-src also names the dev server's own websocket.
  const policy = csp.replace(/connect-src [^;]*/, "connect-src 'self' ws://127.0.0.1:5199")
  expect(csp).toContain("'wasm-unsafe-eval'")
  await page.route('**/e2e/harness.html', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } })
  })
  const csps: string[] = []
  page.on('console', (m) => m.type() === 'error' && csps.push(m.text()))
  await page.goto('/e2e/harness.html')
  await page.waitForFunction(() => document.title === 'ready')
})

const run = <T>(page: Page, fn: string, ...args: unknown[]) =>
  page.evaluate(([f, a]) => (window as any).stickerHarness[f as string](...(a as unknown[])), [fn, args] as const) as Promise<T>

function expectValidSticker(r: Report) {
  expect(r.ok, `export failed: ${r.reason}`).toBe(true)
  expect(r.type).toBe('image/webp')
  // "RIFF" .... "WEBP"
  expect(String.fromCharCode(...r.bytes!.slice(0, 4))).toBe('RIFF')
  expect(String.fromCharCode(...r.bytes!.slice(8, 12))).toBe('WEBP')
  expect(r.size!).toBeGreaterThan(0)
  expect(r.size!).toBeLessThanOrEqual(100 * 1024)
  expect([r.decodedWidth, r.decodedHeight]).toEqual([512, 512])
  // Nothing about the photo travels with the picture: no EXIF (camera, location) and no XMP. (Chrome's own encoder adds
  // its standard sRGB colour-profile chunk, ICCP; that is the canvas's profile, not anything from the photo.)
  for (const bad of ['EXIF', 'XMP ']) expect(r.chunks).not.toContain(bad)
  console.log(`  ${r.nativeWebp ? 'native' : 'bundled'} encoder: ${r.size} bytes, chunks ${r.chunks!.join(',')}`)
}

test('the browser ends up able to make WebP (its own encoder, or the bundled one)', async ({ page }) => {
  const r = await run<Report>(page, 'words', 'مرحبا')
  expectValidSticker(r)
  // The bundled encoder is what Safari / iPhone use; the browser's own is used wherever it really works.
  console.log(`native canvas WebP in this browser: ${r.nativeWebp}`)
})

test('words, short (Arabic) is a transparent WebP', async ({ page }) => {
  const r = await run<Report>(page, 'words', 'جَوِّد')
  expectValidSticker(r)
  expect(r.cornerAlpha).toBe(0) // outside the shape stays transparent
  expect(r.centreAlpha).toBeGreaterThan(0)
})

test('words, long (Arabic, several lines) fits and stays within 100 KB', async ({ page }) => {
  const text = 'السلام عليكم ورحمة الله وبركاته، نتمنى لكم يومًا سعيدًا مليئًا بالخير والبركة وأن يتقبل الله منا ومنكم صالح الأعمال'
  expectValidSticker(await run<Report>(page, 'words', text, 1, 'amiri'))
})

test('words, English, both plain shapes', async ({ page }) => {
  expectValidSticker(await run<Report>(page, 'words', 'Good luck today!', 0))
  expectValidSticker(await run<Report>(page, 'words', 'Well done, you did it. We are very proud of you', 1))
})

test('a photo (with words) is a 512 x 512 WebP within 100 KB', async ({ page }) => {
  expectValidSticker(await run<Report>(page, 'photo', 'ما شاء الله'))
})

test('a photo without words', async ({ page }) => {
  expectValidSticker(await run<Report>(page, 'photo', ''))
})
