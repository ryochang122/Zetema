/**
 * AIが書いた図のHTMLを、動かない安全なものにする。
 * 1) 許した要素と属性だけを写し取る  2) スクリプトを許さないiframeに隔離する  3) その中でも通信をCSPで断つ
 */

export const FIGURE_MAX = 60_000

const HTML = new Set('div span p h3 h4 ul ol li table thead tbody tr th td caption colgroup col br b strong em i u sup sub small header footer main article aside figure figcaption dl dt dd hr section style'.split(' '))
const SVG = new Set('svg g path rect circle ellipse line polyline polygon text tspan defs marker title desc'.split(' '))
/** 中身ごと落とすもの。ここにない知らない要素は、外側だけ外して中の文字を残す。 */
const DROP = new Set('script iframe frame object embed form input button select textarea meta link base foreignobject template noscript video audio source img picture canvas math image use animate animatetransform animatemotion set title'.split(' '))
const NS = 'http://www.w3.org/2000/svg'

const ATTR = new Set(('class id style role aria-label aria-hidden colspan rowspan scope '
  + 'viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points dx dy transform preserveAspectRatio '
  + 'fill fill-opacity fill-rule stroke stroke-width stroke-dasharray stroke-linecap stroke-linejoin stroke-opacity opacity '
  + 'font-size font-weight text-anchor dominant-baseline letter-spacing textLength lengthAdjust '
  + 'marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient').split(' '))

/** 外を読む書き方、隠す効果、動き、書体の指定を、宣言ごと落とす。色と影は figlook.ts で直す。 */
export function cleanCss(css: string): string {
  // 文字の番号での書き方（\75rl など）は、すり抜けに使えるので丸ごと断る。
  if (css.includes('\\')) return ''
  return css
    .replace(/\/\*[\s\S]*?(\*\/|$)/g, '')
    .replace(/</g, '')
    .replace(/@(import|charset|namespace)[^;{}]*(;|$)/gi, '')
    .replace(/@font-face\s*\{[^}]*(\}|$)/gi, '')
    .replace(/[^;{}]*(\burl|\bsrc|image-set|\bimage|\belement|expression|cross-fade|paint)\s*\([^;{}]*/gi, '')
    .replace(/(^|[;{\s])(-webkit-)?(filter|backdrop-filter|font-family|font|behavior|-moz-binding|animation[\w-]*|transition[\w-]*)\s*:[^;{}]*/gi, '$1')
    .replace(/(^|[;{\s])position\s*:\s*(fixed|sticky)[^;{}]*/gi, '$1')
}

const value = (name: string, v: string): string | undefined => {
  if (name === 'style') return cleanCss(v).trim() || undefined
  if (/^marker-/.test(name)) return /^url\(#[\w-]+\)$/.test(v.trim()) ? v.trim() : undefined
  return /url\s*\(|javascript:|&#|\\/i.test(v) ? undefined : v
}

export function cleanFigure(raw: string): string {
  if (typeof raw !== 'string' || raw.length > FIGURE_MAX) return ''
  const from = new DOMParser().parseFromString(raw, 'text/html')
  const to = document.implementation.createHTMLDocument('')
  let left = 4000
  const copy = (node: Node, into: Element, depth: number) => {
    for (const child of [...node.childNodes]) {
      if (left-- <= 0 || depth > 60) return
      if (child.nodeType === 3) {
        into.append(to.createTextNode(child.nodeValue ?? ''))
        continue
      }
      if (child.nodeType !== 1) continue
      const el = child as Element
      const svg = el.namespaceURI === NS
      const name = el.localName
      if (!(svg ? SVG : HTML).has(name)) {
        if (!DROP.has(name.toLowerCase())) copy(el, into, depth + 1)
        continue
      }
      if (name === 'style') {
        const css = cleanCss(el.textContent ?? '')
        const made = to.createElement('style')
        made.textContent = css
        if (css.trim()) into.append(made)
        continue
      }
      const made = svg ? to.createElementNS(NS, name) : to.createElement(name)
      for (const a of [...el.attributes]) {
        if (!ATTR.has(a.name)) continue
        const v = value(a.name, a.value)
        if (v !== undefined) made.setAttribute(a.name, v)
      }
      copy(el, made, depth + 1)
      into.append(made)
    }
  }
  // styleだけがheadに入ることがあるので、headから先に写す。
  copy(from.head, to.body, 0)
  copy(from.body, to.body, 0)
  return to.body.innerHTML
}

/** 図の中の文字だけ。中身があるかと、数字が材料にあるかを確かめるために使う。 */
export function figureText(raw: string): string {
  const doc = new DOMParser().parseFromString(cleanFigure(raw), 'text/html')
  doc.querySelectorAll('style').forEach((x) => x.remove())
  const out: string[] = []
  const walk = (n: Node) => n.childNodes.forEach((c) => (c.nodeType === 3 ? out.push(c.nodeValue ?? '') : walk(c)))
  walk(doc.body)
  return out.map((t) => t.trim()).filter(Boolean).join(' ')
}
export const usable = (raw: string) => !!figureText(raw)

export const digits = (s: string) => s.normalize('NFKC').replace(/(\d),(?=\d{3})/g, '$1').match(/\d+(\.\d+)?/g) ?? []
/** 材料の文に見当たらない数字。グラフの目盛りも出るので、本人に確かめてもらう目安として使う。 */
export function strangeNumbers(text: string, sources: string[]): string[] {
  const known = new Set(sources.flatMap(digits).map(Number))
  return [...new Set(digits(text))].filter((n) => !known.has(Number(n)))
}
