/**
 * 図の見た目をアプリに揃える。
 * 色はstyles.cssの:rootの値を、字体はアプリが読み込んだものを使い、ここには値を持たない。
 * 1) 共通のスタイルと部品を図に入れる  2) 決まりにない色と飾りを、近い決まりの値に直す  3) 描いた後に、読めない濃さの文字を直す
 */
import type { Look } from '../shared/types'
import { cleanFigure } from './safehtml'

/** 図で使ってよい色。明るい順。 */
export const NEUTRAL = ['white', 'wash', 'gray', 'line', 'line-2', 'edge', 'sub', 'ink'] as const
export const ACCENT = ['teal-1', 'teal-2', 'teal', 'teal-8', 'teal-9'] as const
export type Tokens = Record<(typeof NEUTRAL)[number] | (typeof ACCENT)[number], string>
/** アプリの色を、そのまま読む。 */
export const tokensOf = (read: (name: string) => string): Tokens =>
  Object.fromEntries([...NEUTRAL, ...ACCENT].map((k) => [k, k === 'white' ? '#ffffff' : read(`--${k}`).trim()])) as Tokens

// 色 ---------------------------------------------------------------------

type Rgb = [number, number, number]
const NAMED: Record<string, string> = {
  black: '#000', white: '#fff', gray: '#808080', grey: '#808080', silver: '#c0c0c0', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', whitesmoke: '#f5f5f5', red: '#f00', crimson: '#dc143c', tomato: '#ff6347', orange: '#ffa500', gold: '#ffd700',
  yellow: '#ff0', green: '#008000', lime: '#0f0', teal: '#008080', cyan: '#0ff', blue: '#00f', navy: '#000080', skyblue: '#87ceeb', steelblue: '#4682b4', purple: '#800080', pink: '#ffc0cb', hotpink: '#ff69b4', brown: '#a52a2a', beige: '#f5f5dc', coral: '#ff7f50', salmon: '#fa8072', lightblue: '#add8e6', lightgreen: '#90ee90',
}
/** 透けた色は、白に重ねた色として読む。 */
export function readColor(raw: string): Rgb | undefined {
  const s = raw.trim().toLowerCase()
  const over = (c: number[], a: number) => c.map((x) => Math.round(255 + (x - 255) * a)) as Rgb
  const hex = /^#([0-9a-f]{3,8})$/.exec(NAMED[s] ?? s)?.[1]
  if (hex && hex.length !== 5 && hex.length !== 7) {
    const h = hex.length < 6 ? [...hex].map((c) => c + c).join('') : hex
    const n = [0, 2, 4, 6].map((i) => parseInt(h.slice(i, i + 2) || 'ff', 16))
    return over(n.slice(0, 3), n[3] / 255)
  }
  const m = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(s)
  const p = m?.[2].split(/[\s,/]+/).filter(Boolean) ?? []
  if (!m || p.length < 3) return undefined
  const n = p.map(parseFloat)
  if (n.some(Number.isNaN)) return undefined
  const a = n[3] === undefined ? 1 : p[3].endsWith('%') ? n[3] / 100 : n[3]
  if (m[1] === 'rgb') return over(n.slice(0, 3).map((x, i) => (p[i].endsWith('%') ? x * 2.55 : x)), a)
  const [l, k] = [n[2] / 100, (n[1] / 100) * Math.min(n[2] / 100, 1 - n[2] / 100)]
  return over([0, 8, 4].map((i) => { const t = (i + n[0] / 30) % 12; return 255 * (l - k * Math.max(-1, Math.min(t - 3, 9 - t, 1))) }), a)
}
export const luminance = (c: Rgb) => c.map((x) => x / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
export const contrast = (a: Rgb, b: Rgb) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
const hue = ([r, g, b]: Rgb) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI

/** 色を、アプリの決まりの色に置き換える関数を作る。一つの図の中で、違う色が同じ色に潰れないように覚えておく。 */
function painter(tokens: Tokens) {
  const known = new Map(Object.entries(tokens).map(([k, v]) => [String(readColor(v)), k]))
  const seen = new Map<string, string>()
  const hues = new Map<string, number>()
  const near = (c: Rgb, list: readonly (keyof Tokens)[]) => [...list].sort((a, b) => Math.abs(Math.sqrt(luminance(readColor(tokens[a])!)) - Math.sqrt(luminance(c))) - Math.abs(Math.sqrt(luminance(readColor(tokens[b])!)) - Math.sqrt(luminance(c))))[0]
  const name = (c: Rgb): string => {
    const id = String(c)
    const had = known.get(id) ?? seen.get(id)
    if (had) return had
    const vivid = Math.max(...c) - Math.min(...c) > 45
    let to = near(c, vivid ? ACCENT : NEUTRAL) as string
    // 濃い色が二つ以上ある時は、見分けが残るように別の決まりの色へ振る。
    if (vivid && luminance(c) < 0.6) {
      const h = hue(c)
      const taken = (k: string) => hues.has(k) && Math.abs(((h - hues.get(k)! + 540) % 360) - 180) > 40
      if (taken(to)) to = ['teal-8', 'teal-9', 'edge', 'teal'].find((k) => !hues.has(k)) ?? to
      if (!hues.has(to)) hues.set(to, h)
    }
    seen.set(id, to)
    return to
  }
  return (raw: string) => { const c = readColor(raw); return c && (name(c) === 'white' ? '#fff' : `var(--${name(c)})`) }
}

const TOKEN = new RegExp(`^--(${[...NEUTRAL, ...ACCENT, 'font', 'hand', 'serif'].join('|')})$`)
const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]*\)/gi
const PAINTED = /^(color|background|background-color|fill|stroke|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|text-decoration(-color)?|stop-color|column-rule(-color)?|accent-color|--[\w-]+)$/
const WORD = new RegExp(`(?<![\\w-])(${Object.keys(NAMED).join('|')})(?![\\w-])`, 'gi')
/** 図の中の文字の下限。SVGは幅に合わせて縮むので、少し大きくしておく。 */
const LEAST = { html: 12, svg: 14 }
const bigger = (v: string, least: number) => v.replace(/^(\s*)([\d.]+)(px)?(?=\s*(!important)?\s*$)/, (_, s, n, u = '') => `${s}${Math.max(Number(n), least)}${u}`)

/** 宣言を一つずつ直す。本人が見た目を指定した図では、色と飾りには触れず、文字の下限だけを守る。 */
function alignCss(css: string, paint: ((c: string) => string | undefined) | undefined, svg = false): string {
  return css.replace(/([\w-]+)(\s*:\s*)([^;{}]*)(?=[;}]|$)/g, (all, prop: string, sep: string, v: string) => {
    const p = prop.toLowerCase()
    if (p === 'font-size') return `${prop}${sep}${bigger(v, svg ? LEAST.svg : LEAST.html)}`
    if (!paint) return all
    // アプリの色そのものを差し替える書き方は、見た目を指定した図だけのもの。
    if (/shadow$/.test(p) || TOKEN.test(p)) return ''
    if (/gradient\s*\(/i.test(v)) {
      // グラデーションは、はじめの色の面にする。
      const first = (v.match(COLOR) ?? v.match(WORD) ?? [])[0]
      return first && /^background/.test(p) ? `background:${paint(first) ?? 'none'}` : ''
    }
    if (!PAINTED.test(p)) return all
    return `${prop}${sep}${v.replace(COLOR, (c) => paint(c) ?? c).replace(WORD, (c, _g, at: number, s: string) => (/var\(\s*--[\w-]*$/.test(s.slice(0, at)) ? c : paint(c) ?? c))}`
  })
}

/** 掃除を済ませた図を、アプリの見た目に直す。ownは、本人が見た目を指定した図。 */
export function alignFigure(raw: string, tokens: Tokens, own = false): string {
  // 読み直す時に、先頭のstyleがheadへ移らないようにする。
  const doc = document.implementation.createHTMLDocument('')
  doc.body.innerHTML = cleanFigure(raw)
  const paint = own ? undefined : painter(tokens)
  for (const el of doc.body.querySelectorAll('*')) {
    const svg = el.namespaceURI !== 'http://www.w3.org/1999/xhtml'
    if (el.localName === 'style') {
      el.textContent = alignCss(el.textContent ?? '', paint)
      continue
    }
    const style = el.getAttribute('style')
    if (style) el.setAttribute('style', alignCss(style, paint, svg))
    if (el.hasAttribute('font-size')) el.setAttribute('font-size', bigger(el.getAttribute('font-size')!, LEAST.svg))
    if (!paint) continue
    for (const a of ['fill', 'stroke']) if (el.hasAttribute(a)) el.setAttribute(a, paint(el.getAttribute(a)!) ?? el.getAttribute(a)!)
    // 書体の指定は、本人が頼んだ時だけ効かせる。
    el.classList.remove('f-hand', 'f-serif')
  }
  return doc.body.innerHTML
}

// 図に入れるもの ---------------------------------------------------------------

/** どの図にも入れる既定の見た目 */
const BASE = `*{box-sizing:border-box}
html{overflow:hidden}
body{margin:0;padding:1px;color:var(--ink);background:#fff;font-family:var(--font);font-size:14px;line-height:1.65;font-feature-settings:'palt';letter-spacing:.02em;overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
p,ul,ol,dl,dd,figure,h3,h4{margin:0;padding:0}
ul,ol{padding-left:1.3em}
h3,h4{font-size:15px;font-weight:600;line-height:1.45}
b,strong{font-weight:600}
table{width:100%;border-collapse:collapse;line-height:1.7}
th,td{border:1px solid var(--line-2);padding:8px 12px;text-align:left;vertical-align:top}
th{background:var(--wash);font-weight:600}
svg{display:block;width:100%;height:auto;fill:var(--ink)}
svg text{font-family:inherit;letter-spacing:0}`

/** AIに組ませる部品。使い方は server/article.ts のFIGUREに書いてある。 */
const PARTS = `.f-sub{color:var(--sub);font-size:13px}
.f-big{font-size:20px;font-weight:600;line-height:1.4}
.f-nw{white-space:nowrap}
.f-tag{display:inline-block;max-width:100%;padding:2px 10px;border-radius:14px;background:var(--gray);color:var(--ink);font-size:13px;font-weight:600}
.f-tag+.f-sub{margin-top:4px}
.f-box>.f-tag+div{margin-top:6px}
.f-stack>.f-tag{justify-self:start}
.f-tag.f-key{background:var(--teal-1);color:var(--teal-9);border:0}
.f-note{margin-top:12px;color:var(--sub);font-size:13px}
.f-box{min-width:0;padding:12px 16px;border:1px solid var(--line-2);border-radius:8px;background:#fff}
.f-box.f-soft{background:var(--wash)}
.f-box.f-key{background:var(--teal-1);border-color:var(--teal-8)}
.f-box.f-strong{background:var(--teal-8);border-color:var(--teal-8);color:#fff}
.f-strong .f-sub{color:inherit}
.f-row{display:flex;flex-wrap:wrap;gap:12px}
.f-row>*{flex:1 1 180px;min-width:0}
.f-stack{display:grid;gap:12px}
.f-time{list-style:none;padding:0}
.f-time>li{position:relative;display:grid;grid-template-columns:minmax(104px,max-content) minmax(0,1fr);gap:0 44px;padding-bottom:18px}
.f-time>li:last-child{padding-bottom:0}
.f-time>li>:first-child{font-weight:600;text-align:right;width:var(--when,112px)}
.f-time>li>:nth-child(n+2){grid-column:2}
.f-time>li::before{content:'';position:absolute;left:calc(var(--when,112px) + 16px);top:7px;width:12px;height:12px;border-radius:50%;background:#fff;border:3px solid var(--teal-8)}
.f-time>li.f-key::before{background:var(--teal-8)}
.f-time>li:not(:last-child)::after{content:'';position:absolute;left:calc(var(--when,112px) + 21px);top:22px;bottom:-4px;width:2px;background:var(--line-2)}
.f-flow{display:grid;justify-items:stretch}
.f-flow>*+*{position:relative;margin-top:36px}
.f-flow>*+*::before{content:'';position:absolute;left:50%;top:-34px;height:26px;border-left:2px solid var(--edge)}
.f-flow>*+*::after{content:'';position:absolute;left:calc(50% - 5px);top:-12px;border:6px solid transparent;border-top:9px solid var(--edge);border-bottom:0}
.f-flow>*+*>.f-by{position:absolute;left:calc(50% + 14px);top:-32px;font-size:13px;color:var(--sub);background:none;line-height:1.6}
.f-flow>.f-strong>.f-by{color:var(--sub)}
.f-branch{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:16px}
.f-flow>.f-branch::before{height:16px}
.f-flow>.f-branch::after{display:none}
.f-branch>*{position:relative;display:grid;align-content:start;gap:12px;padding-top:26px;min-width:0}
.f-branch>*::before{content:'';position:absolute;top:-18px;left:calc(-8px - 1px);right:-9px;border-top:2px solid var(--edge)}
.f-branch>:first-child::before{left:50%}
.f-branch>:last-child::before{right:50%}
.f-branch>*::after{content:'';position:absolute;top:-18px;left:50%;height:36px;border-left:2px solid var(--edge)}
.f-branch>*>.f-tag:first-child{justify-self:center;position:relative;z-index:1;margin-top:-20px;white-space:normal;text-align:center}
.f-bars{--name:132px;--val:88px;position:relative;display:grid;gap:12px;padding-top:2px}
.f-bars.f-marked{padding-top:26px}
.f-bar{display:grid;grid-template-columns:var(--name) minmax(0,1fr);gap:0 12px;align-items:center}
.f-bar>:first-child{line-height:1.45}
.f-bar>.f-v{position:relative;z-index:2;-webkit-text-stroke:6px #fff;paint-order:stroke fill;display:flex;align-items:center;gap:8px;padding-right:var(--val);font-weight:600;white-space:nowrap}
.f-bar>.f-v::before{content:'';flex:none;width:calc(100%*var(--n)/var(--max,100));min-width:2px;height:28px;border-radius:0 4px 4px 0;background:var(--teal-8)}
.f-bar.f-before>.f-v::before{background:var(--line-2)}
.f-bar.f-alt>.f-v::before{background:repeating-linear-gradient(135deg,var(--teal-9) 0 6px,var(--edge) 6px 8px)}
.f-group{font-weight:600;margin-top:6px}
.f-mark{position:absolute;z-index:1;top:0;bottom:0;left:calc(var(--name) + 12px + (100% - var(--name) - 12px - var(--val))*var(--n)/var(--max,100));font-size:13px;line-height:20px;font-weight:600;color:var(--teal-9)}
.f-mark>*{display:block;transform:translateX(-50%);white-space:nowrap}
.f-mark::after{content:'';position:absolute;left:0;top:22px;bottom:0;border-left:2px dashed var(--teal-9)}
.f-hand{font-family:var(--hand);font-weight:600}
.f-hand .f-sub,.f-hand .f-note{color:var(--ink)}
.f-serif{font-family:var(--serif)}
.f-hand .f-box{border-width:2px;border-radius:18px 8px 20px 10px/10px 18px 8px 20px}`

/** 部品で作った図は、記事の幅に合わせて伸び縮みさせる。前に作った図の幅には触れない。 */
const WIDE = 'body>*{width:auto!important;min-width:0!important;max-width:720px!important}body>style+*{margin-top:0}body>:not(style)+:not(style){margin-top:12px}'

/** 図で使ってよい字体。Macに入っているものとアプリのものだけで、外からは読まない。 */
export const FACES = `--hand:Klee,'Klee One','YuKyokasho Yoko','Hiragino Maru Gothic ProN',var(--font);--serif:'Hiragino Mincho ProN','Yu Mincho',serif`

export interface Dress { tokens: Tokens; font: string; faces: { range: [number, number][]; css: string }[]; fonts: string }
export const covers = (range: [number, number][], codes: Set<number>) => !range.length || [...codes].some((c) => range.some(([a, b]) => c >= a && c <= b))
export const readRange = (s: string): [number, number][] => [...s.matchAll(/U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/gi)].map((m) => [parseInt(m[1].replace(/\?/g, '0'), 16), parseInt(m[2] ?? m[1].replace(/\?/g, 'f'), 16)])

/** 外との通信は、アプリの字体のファイルだけを許して、ほかはすべて断つ。 */
export const policy = (fonts: string) => `default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src ${fonts || "'none'"}`

/** iframeに渡す中身。保存してあった図も、必ずここを通して掃除し直す。plainは、前に作った図を崩さないよう、部品も色の直しも当てない時。 */
export function figureDoc(raw: string, dress: Dress, look?: Look, plain = false): string {
  const html = plain ? cleanFigure(raw) : alignFigure(raw, dress.tokens, look === 'own')
  const codes = new Set([...`${html} 0123456789`].map((c) => c.codePointAt(0)!))
  const faces = plain ? '' : dress.faces.filter((f) => covers(f.range, codes)).map((f) => f.css).join('')
  const vars = `:root{${Object.entries(dress.tokens).map(([k, v]) => `--${k}:${v}`).join(';')};--font:${plain ? "'Hiragino Sans',Meiryo,sans-serif" : dress.font};${FACES}}`
  return `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy(dress.fonts)}"><style>${faces}${vars}${BASE}${plain ? 'body{letter-spacing:0}' : PARTS}${look ? WIDE : ''}</style></head><body>${html}</body></html>`
}

let worn: Dress | undefined
/** 今のアプリから、色と字体を読み取る。 */
export function dressOf(): Dress {
  if (worn) return worn
  const root = getComputedStyle(document.documentElement)
  const faces = [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r): r is CSSFontFaceRule => r instanceof CSSFontFaceRule)
    // 別の書類に写すので、字体の場所を全部書いた形にする。
    .map((r) => ({ range: readRange(r.style.getPropertyValue('unicode-range')), css: r.cssText.replace(/url\((["']?)([^"')]+)\1\)/g, (_, _q, u: string) => `url("${new URL(u, location.href).href}")`) }))
  const got = { tokens: tokensOf((n) => root.getPropertyValue(n)), font: getComputedStyle(document.body).fontFamily, faces, fonts: `${location.origin}/assets/` }
  if (got.tokens.ink) worn = got
  return got
}

// 描いた後の確かめ -------------------------------------------------------------

const rgb = (s: string) => readColor(s) ?? [255, 255, 255]
const clear = (s: string) => /^(transparent|none|rgba\([^)]*, 0\))$/.test(s)

/** 文字の後ろの色を、重なりの順にたどって読む。 */
function behind(doc: Document, el: Element): Rgb {
  const win = doc.defaultView!
  const r = el.getBoundingClientRect()
  const stack = doc.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  const at = stack.indexOf(el)
  for (const e of at < 0 ? [] : stack.slice(at)) {
    const s = win.getComputedStyle(e)
    if (!clear(s.backgroundColor)) return rgb(s.backgroundColor)
    if (/^(rect|circle|ellipse|path|polygon)$/.test(e.localName) && !clear(s.fill)) return rgb(s.fill)
  }
  return [255, 255, 255]
}
const words = (doc: Document) => [...doc.body.querySelectorAll<HTMLElement | SVGElement>('*')].filter((e) => e.localName !== 'style' && [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()))

/** 濃さが4.5:1に届かない文字を墨色か白にし、縮んだSVGの字も12pxを下回らないようにする。 */
export function readable(doc: Document, tokens: Tokens) {
  for (const el of words(doc)) {
    const s = doc.defaultView!.getComputedStyle(el)
    const svg = el instanceof doc.defaultView!.SVGElement
    if (svg && el instanceof doc.defaultView!.SVGGraphicsElement) {
      // 図は一番狭い時に560pxになる。その幅での大きさで確かめる。
      const scale = ((el.getScreenCTM()?.a || 1) * 560) / Math.max(560, doc.documentElement.clientWidth)
      if (parseFloat(s.fontSize) * scale < LEAST.html) el.style.setProperty('font-size', `${Math.ceil((LEAST.html / scale) * 10) / 10}px`, 'important')
    }
    const key = svg ? 'fill' : 'color'
    const back = behind(doc, el)
    if (contrast(rgb(s[key]), back) >= 4.5) continue
    const ink = readColor(tokens.ink)!
    el.style.setProperty(key, contrast(ink, back) >= contrast([255, 255, 255], back) ? tokens.ink : '#fff', 'important')
  }
}

/** 重なった字、はみ出した字の数。 */
export function faults(doc: Document): number {
  const wide = doc.documentElement.clientWidth
  const boxes = words(doc).flatMap((e) => {
    const range = doc.createRange()
    return [...e.childNodes].filter((n) => n.nodeType === 3 && n.nodeValue!.trim()).flatMap((n) => { range.selectNodeContents(n); return [...range.getClientRects()] })
  }).filter((r) => r.width > 1)
  let n = doc.documentElement.scrollWidth > wide + 1 ? 1 : 0
  boxes.forEach((a, i) => {
    if (a.right > wide + 2 || a.left < -2) n++
    for (const b of boxes.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 3 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(a.height, b.height) * 0.4) n++
  })
  return n
}
