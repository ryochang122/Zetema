// 本物のブラウザで通すテストの、共通の道具。一時の場所に保存し、本物のClaude Codeは呼ばない。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { demo } from './demo.mjs'
import { seed } from './seed.mjs'

export const PORT = Number(process.env.PORT ?? 4799)
const dir = mkdtempSync(join(tmpdir(), 'desk-ui-'))
/** この通しだけの、一時の保存場所 */
export const data = join(dir, 'data')
// 記事が並んだ状態から始める通しは、読み込む前に数を決めておく。
if (process.env.DEMO) demo(data)
if (process.env.SEED) seed(data, Number(process.env.SEED), { themes: process.env.THEMES === '1' })
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/main.ts'], {
  env: { ...process.env, PORT, DATA_DIR: data, NO_OPEN: '1', CLAUDE_BIN: join(process.cwd(), 'tests/fake-claude.mjs'), OCR_BIN: join(process.cwd(), 'tests/fake-ocr.mjs') },
  stdio: ['ignore', 'pipe', 'inherit'],
})
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('http') && r()))
const browser = await chromium.launch({ executablePath: process.env.CHROME })
export const ctx = await browser.newContext({ viewport: { width: Number(process.env.W ?? 1440), height: 900 }, deviceScaleFactor: Number(process.env.DPR ?? 1), locale: 'ja-JP' })
export const p = await ctx.newPage()
p.setDefaultTimeout(4000)
export const errors = []
p.on('pageerror', (e) => errors.push(String(e)))
p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

let n = 0
const problems = new Set()
/** 文字の濃さ、文字と押せる範囲の大きさ、画面からのはみ出しを、撮った画面ごとに測る。 */
const audit = () =>
  p.evaluate(() => {
    const rgb = (c) => (c.match(/[\d.]+/g) ?? [0, 0, 0, 0]).map(Number)
    const lum = ([r, g, b]) => [r, g, b].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
    const out = []
    const say = (kind, el, v) => out.push(`${kind} ${v}「${(el.innerText || el.getAttribute('aria-label') || el.className).trim().slice(0, 24)}」`)
    for (const el of document.querySelectorAll('body *')) {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || s.visibility !== 'visible' || el.closest('[aria-hidden=true], [inert], .textLayer, :disabled, .hole, canvas')) continue
      if (r.right < 1 || r.left > innerWidth - 1) continue
      if ([...el.childNodes].some((c) => c.nodeType === 3 && c.data.trim())) {
        let bg = [255, 255, 255]
        for (let e = el; e; e = e.parentElement) {
          const c = rgb(getComputedStyle(e).backgroundColor)
          if (c.length < 4 || c[3] > 0.9) { bg = c; break }
        }
        const [a, b] = [lum(rgb(s.color)), lum(bg)].sort((x, y) => y - x)
        const ratio = (a + 0.05) / (b + 0.05)
        if (ratio < (parseFloat(s.fontSize) >= 24 ? 3 : 4.5)) say('濃さ', el, ratio.toFixed(2))
        // 0pxは、狭い画面で文字を隠して絵だけにした所
        if (parseFloat(s.fontSize) < 12 && parseFloat(s.fontSize) > 0) say('文字', el, s.fontSize)
      }
      if (el.matches('button, input, textarea, a') && !el.matches('.link, .take, .cite, .rich a, .reading .part a, .sources a, label input, .switch input, .answer a, .editor *, .q-input, .world .card *, .world .word') && r.height < 43.5) say('押せる範囲', el, Math.round(r.height))
    }
    if (document.documentElement.scrollWidth > innerWidth) out.push(`横にはみ出しています：${[...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map((e) => e.className || e.tagName).join('、')}`)
    return out
  })
export const shot = async (name) => {
  for (const x of await audit()) problems.add(x)
  if (shots) await p.screenshot({ path: join(shots, `${String(++n).padStart(2, '0')}-${name}.png`) })
}
export const step = async (name, f) => {
  try {
    await f()
    console.log(`✓ ${name}`)
  } catch (e) {
    console.log(`✗ ${name}`)
    await shot('失敗')
    throw e
  }
}
export const settle = () => p.waitForTimeout(700)
export const col = (name) => p.locator(`section[data-col][aria-label="${name}"]`)
export const texts = (name) => col(name).locator('.card-text').allInnerTexts()
export const center = async (l) => {
  const b = await l.boundingBox()
  return [b.x + b.width / 2, b.y + b.height / 2]
}
export const drag = async (from, to, dy = 0, mid) => {
  const [x, y] = await center(from)
  const [a, b] = await center(to)
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + 12, y + 8, { steps: 3 })
  await p.mouse.move(a, b + dy, { steps: 14 })
  await p.waitForTimeout(260)
  if (mid) await mid()
  await p.mouse.up()
  await settle()
}

export const W = Number(process.env.W ?? 1440)
export const width = (sel) => p.locator(sel).evaluate((el) => Math.round(el.getBoundingClientRect().width))
export const edge = (name) => p.getByRole('separator', { name })
export const pull = async (name, dx, mid) => {
  const [x, y] = await center(edge(name))
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + dx, y + 30, { steps: 12 })
  if (mid) await mid()
  await p.mouse.up()
  await settle()
}

/** 通しの操作を実行し、最後に測った結果と、画面で起きたエラーを確かめる。 */
export async function run(steps) {
  try {
    await steps()
    console.log('測って見つけた点', [...problems])
    assert.deepEqual([...problems], [])
    assert.deepEqual(errors, [])
    console.log('すべて通りました')
  } catch (e) {
    console.error(e.message, errors)
    process.exitCode = 1
  } finally {
    await browser.close()
    server.kill()
  }
}
