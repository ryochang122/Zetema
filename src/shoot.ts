/**
 * 図、表、コード、写真を、持ち出せる画像にする。
 * 図の隔離はそのままにする。掃除した図をスクリプトの動かないiframeで描き、その中身を画像として描き直す。
 */
import type { Body, Look, Run } from '../shared/types'
import { api } from './api'
import { plain } from './article'
import { covers, dressOf, faults, FACES, figureDoc, readable } from './figlook'

export interface Pic {
  blob: Blob
  url: string
  /** 画面での大きさ。画像の中身は、図と表ではこの倍ある。 */
  w: number
  h: number
}
export const WIDTH = 720
const PAD = 20
const SCALE = 2
/** 表を分ける高さ。記事の幅に置いた時に、一画面で読める大きさ。 */
const TALL = 900
const COLS = 6

const xml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** XMLに入れられない制御文字を落とす。 */
// eslint-disable-next-line no-control-regex
const legal = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')

// 字体 -------------------------------------------------------------------

const files = new Map<string, Promise<string>>()
export const dataUrl = (b: Blob) => new Promise<string>((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(r.result as string)
  r.onerror = () => no(r.error)
  r.readAsDataURL(b)
})
/** アプリの字体のファイルを、書類の中に入れられる形にする。 */
export async function embed(css: string): Promise<string> {
  const urls = [...new Set([...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]))].filter((u) => u.startsWith(`${location.origin}/assets/`))
  const got = await Promise.all(urls.map((u) => {
    if (!files.has(u)) files.set(u, fetch(u).then((r) => r.blob()).then((b) => dataUrl(new Blob([b], { type: 'font/woff2' }))))
    return files.get(u)!
  }))
  return urls.reduce((s, u, i) => s.replaceAll(u, got[i]), css)
}

// 図 ---------------------------------------------------------------------

/** 見えない所で描く。スクリプトは許さない。allow-scriptsは決して足さない。 */
async function stage(src: string, width: number): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:600px;border:0;opacity:0;pointer-events:none;z-index:-1`
  frame.srcdoc = src
  const ready = new Promise((ok) => frame.addEventListener('load', ok, { once: true }))
  document.body.append(frame)
  await ready
  await frame.contentDocument!.fonts.ready
  return frame
}

/** 画面で見ている図と同じ決まりで描く。揃えると字が重なる古い図は、元の見た目にする。 */
export async function drawn<T>(html: string, look: Look | undefined, use: (doc: Document) => Promise<T> | T, width = WIDTH): Promise<T> {
  const dress = dressOf()
  let frame = await stage(figureDoc(html, dress, look), width)
  try {
    let doc = frame.contentDocument!
    readable(doc, dress.tokens)
    const bad = look ? 0 : faults(doc)
    if (bad) {
      const old = await stage(figureDoc(html, dress, look, true), width)
      if (faults(old.contentDocument!) < bad) [frame, doc] = (frame.remove(), [old, old.contentDocument!])
      else old.remove()
    }
    return await use(doc)
  } finally {
    frame.remove()
  }
}

const heightOf = (doc: Document) => Math.min(6000, Math.ceil(Math.max(doc.body.getBoundingClientRect().height, doc.body.scrollHeight)))

export class CannotDraw extends Error {}

async function photo(doc: Document, width: number): Promise<Pic> {
  const h = heightOf(doc)
  const root = doc.documentElement.cloneNode(true) as HTMLElement
  root.querySelectorAll('meta').forEach((x) => x.remove())
  for (const s of root.querySelectorAll('style')) s.textContent = await embed(s.textContent ?? '')
  const inner = legal(new XMLSerializer().serializeToString(root))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}"><foreignObject x="0" y="0" width="${width}" height="${h}">${inner}</foreignObject></svg>`
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const [w2, h2] = [width + PAD * 2, h + PAD * 2]
  const canvas = document.createElement('canvas')
  canvas.width = w2 * SCALE
  canvas.height = h2 * SCALE
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.scale(SCALE, SCALE)
  const paint = () => {
    c.fillRect(0, 0, w2, h2)
    c.drawImage(img, PAD, PAD, width, h)
    return sum(c, canvas)
  }
  let blob: Blob | null
  try {
    // 画像の中の字体は、一度目に間に合わないことがある。続けて二度、同じ絵になるまで描き直す。
    let was = paint()
    for (let i = 0; i < 12; i++) {
      await new Promise((ok) => setTimeout(ok, i < 2 ? 40 : 120))
      const now = paint()
      if (i && now && now === was) break
      was = now
    }
    if (!was) throw new CannotDraw('図を画像にできませんでした')
    blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))
  } catch (e) {
    if (e instanceof CannotDraw) throw e
    throw new CannotDraw('このブラウザでは、図と表を画像にできません。Google Chromeで開いてください')
  }
  if (!blob) throw new CannotDraw('図が大きすぎて、画像にできませんでした')
  return { blob, url: URL.createObjectURL(blob), w: w2, h: h2 }
}
/** 絵の控え。真っ白なら0 */
function sum(c: CanvasRenderingContext2D, k: HTMLCanvasElement): number {
  const d = new Uint32Array(c.getImageData(0, 0, k.width, k.height).data.buffer)
  let n = 0
  for (let i = 0; i < d.length; i++) if (d[i] !== 0xffffffff) n = (Math.imul(n ^ d[i], 16777619) ^ i) | 0
  return n
}

// 1つのファイルのHTML ----------------------------------------------------------

/** 図の中のスタイルを、ほかの文に効かない囲いの中で使える形に直す。 */
function scoped(rules: CSSRuleList): string {
  return [...rules].map((r) => {
    if ('selectorText' in r) {
      const s = r as CSSStyleRule
      return `${s.selectorText.replace(/(^|[\s,>+~(])(html|body|:root)(?![\w-])/g, '$1.b')}{${s.style.cssText}}`
    }
    if ('cssRules' in r && 'conditionText' in r) {
      const g = r as CSSConditionRule
      return `${g.cssText.startsWith('@container') ? '@container' : g.cssText.startsWith('@supports') ? '@supports' : '@media'} ${g.conditionText}{${scoped(g.cssRules)}}`
    }
    return ''
  }).join('')
}
/** 掃除と見た目の直しを済ませた図の中身。スクリプトも、外を読む書き方も入らない。 */
export const inlined = (html: string, look?: Look): Promise<string> => drawn(html, look, (doc) => {
  const css = [...doc.styleSheets].map((s) => scoped(s.cssRules)).join('').replace(/</g, '')
  const body = doc.body.cloneNode(true) as HTMLElement
  body.querySelectorAll('style').forEach((x) => x.remove())
  return `<style>${css}</style><div class="b">${body.innerHTML}</div>`
})
/** 使っている字だけの字体と、色の値 */
export async function clothes(text: string): Promise<{ vars: string; faces: string }> {
  const dress = dressOf()
  const codes = new Set([...`${text} 0123456789[]`].map((c) => c.codePointAt(0)!))
  return {
    faces: await embed(dress.faces.filter((f) => covers(f.range, codes)).map((f) => f.css).join('')),
    vars: `${Object.entries(dress.tokens).map(([k, v]) => `--${k}:${v}`).join(';')};--font:${dress.font};${FACES}`,
  }
}

// 表とコード ---------------------------------------------------------------

const cellHtml = (runs: Run[]) => runs.filter((r) => r.t).map((r) => (r.b ? `<b>${xml(r.t!)}</b>` : xml(r.t!))).join('').replace(/\n/g, '<br>')
const tableHtml = (rows: Run[][][]) => {
  const [head, ...rest] = rows
  return `<style>table{table-layout:auto}th,td{min-width:64px}</style><div><table style="width:100%"><thead><tr>${head.map((c) => `<th>${cellHtml(c)}</th>`).join('')}</tr></thead><tbody>${rest.map((r) => `<tr>${r.map((c) => `<td>${cellHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
const codeHtml = (code: string) => `<style>.c{white-space:pre-wrap;font-size:13px;line-height:1.7;background:var(--gray);border-radius:8px;padding:16px 20px}</style><div class="c">${xml(code)}</div>`

/** 列が多い表は、先頭の列を残して横に分ける。 */
export function columns(rows: Run[][][]): Run[][][][] {
  const n = rows[0]?.length ?? 0
  if (n <= COLS) return [rows]
  const step = COLS - 1
  return Array.from({ length: Math.ceil((n - 1) / step) }, (_, i) => rows.map((r) => [r[0], ...r.slice(1 + i * step, 1 + (i + 1) * step)]))
}
/** 高さの決まりに収まるように、行を分ける。どの画像にも見出しの行を付ける。 */
export function pages(heights: number[], max = TALL): [number, number][] {
  const [head, ...rows] = heights
  const out: [number, number][] = []
  let from = 0
  let h = head
  rows.forEach((x, i) => {
    if (i > from && h + x > max) {
      out.push([from, i])
      from = i
      h = head
    }
    h += x
  })
  return [...out, [from, rows.length]]
}
async function table(rows: Run[][][]): Promise<Pic[]> {
  const out: Pic[] = []
  for (const part of columns(rows)) {
    const heights = await drawn(tableHtml(part), 'own', (doc) => [...doc.querySelectorAll('tr')].map((r) => r.getBoundingClientRect().height))
    for (const [a, b] of pages(heights)) out.push(await drawn(tableHtml([part[0], ...part.slice(1).slice(a, b)]), 'own', (doc) => photo(doc, WIDTH)))
  }
  return out
}

// 写真 -------------------------------------------------------------------

const LONG = 2400
/** 必ず描き直す。撮影場所や機種などの、画像に付いた情報は残らない。 */
export async function redraw(from: Blob): Promise<Pic> {
  const bmp = await createImageBitmap(from, { imageOrientation: 'from-image' })
  const k = Math.min(1, LONG / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bmp.width * k))
  canvas.height = Math.max(1, Math.round(bmp.height * k))
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  const type = from.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, 0.92))
  if (!blob) throw new CannotDraw('写真を描き直せませんでした')
  return { blob, url: URL.createObjectURL(blob), w: canvas.width, h: canvas.height }
}

const made = new Map<string, Promise<Pic[]>>()
const keyOf = (b: Body) => JSON.stringify([b.type, b.html, b.look, b.rows, b.code, b.imageId])
/** 同じ中身なら、前に作った画像を使う。 */
export function shoot(b: Body): Promise<Pic[]> {
  const key = keyOf(b)
  const had = made.get(key)
  if (had) return had
  const job = (async (): Promise<Pic[]> => {
    if (b.type === 'figure') return [await drawn(b.html ?? '', b.look, (doc) => photo(doc, WIDTH))]
    if (b.type === 'table') return table(b.rows ?? [])
    if (b.type === 'code') return [await drawn(codeHtml(b.code ?? ''), 'own', (doc) => photo(doc, WIDTH))]
    const res = await fetch(api.raw(b.imageId!))
    if (!res.ok) throw new CannotDraw('元の画像が見つかりません')
    return [await redraw(await res.blob())]
  })()
  made.set(key, job)
  job.catch(() => made.delete(key))
  if (made.size > 200) made.delete(made.keys().next().value!)
  return job
}
export const headOf = (rows: Run[][][] = []) => (rows[0] ?? []).map(plain).filter(Boolean).join('、')
