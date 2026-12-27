import type { Body, Run } from '../shared/types'
import { convert, norm, plain, safeHref, shortcut, slice, square, words, type Rows } from './article'

/** ほかのアプリから貼り付けた中身を、文字と形だけのブロックにする。 */

const table = (rows: Rows): Body => ({ type: 'table', rows: square(rows) })

/** 表計算の表（タブ区切り）か、Markdownの表。表でなければundefined */
export function readTable(text: string): Rows | undefined {
  const lines = text.replace(/\r/g, '').replace(/\n+$/, '').split('\n')
  if (lines.some((l) => l.includes('\t'))) {
    if (!lines.every((l) => l.includes('\t') || !l.trim())) return undefined
    return square(lines.filter((l) => l.trim()).map((l) => l.split('\t').map((c) => words(c.trim()))))
  }
  const md = lines.map((l) => l.trim()).filter(Boolean)
  if (md.length < 2 || !md.every((l) => l.includes('|')) || !/^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(md[1])) return undefined
  const cells = (l: string) => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replaceAll('\\|', '|')))
  return square([md[0], ...md.slice(2)].map(cells))
}

/** 太字とリンクだけを形にする。 */
export function inline(text: string): Run[] {
  return norm(text.split(/(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\))/g).map((t): Run => {
    if (/^\*\*[^*]+\*\*$/.test(t)) return { t: t.slice(2, -2), b: true }
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t)
    const href = link && safeHref(link[2])
    return href ? { t: link[1], a: href } : { t }
  }))
}

export function fromText(text: string): Body[] {
  const rows = readTable(text)
  if (rows) return [table(rows)]
  const out: Body[] = []
  // コードは、中の空行や表に見える行で切らないように先に分ける。
  for (const [i, part] of text.replace(/\r\n?/g, '\n').split(/^```[^\n]*\n([\s\S]*?)^```[ \t]*$/m).entries()) {
    if (i % 2) {
      out.push({ type: 'code', code: part.replace(/\n$/, '') })
      continue
    }
    for (const chunk of part.split(/\n\s*\n/)) {
      const md = readTable(chunk)
      if (md && chunk.includes('|')) {
        out.push(table(md))
        continue
      }
      let hold: string[] = []
      const flush = () => {
        if (hold.length) out.push({ type: 'p', text: inline(hold.join('\n')) })
        hold = []
      }
      for (const l of chunk.split('\n').map((x) => x.trimEnd()).filter((x) => x.trim())) {
        const as = shortcut(l)
        if (as && as.body.type !== 'code') {
          flush()
          const last = out.at(-1)
          const text = inline(l.slice(as.cut))
          if (as.body.type === 'quote' && last?.type === 'quote') last.text = norm([...last.text!, { t: '\n' }, ...text])
          else out.push({ ...as.body, text })
        } else hold.push(l.replace(/^\s*[-*]\s+/, '・'))
      }
      flush()
    }
  }
  return out.filter((b) => b.type === 'code' || b.rows || plain(b.text).trim())
}

const MEANING = 'table, h1, h2, h3, h4, h5, h6, p, blockquote, pre, li, a[href], b, strong'
const BLOCKS = 'table, h1, h2, h3, h4, h5, h6, p, blockquote, pre, li, div, ul, ol, section, article'

function runs(n: Node, f: Run = {}): Run[] {
  return [...n.childNodes].flatMap((c): Run[] => {
    if (c.nodeType === 3) return [{ ...f, t: (c.nodeValue ?? '').replace(/[\s\u00a0]+/g, ' ') }]
    if (c.nodeType !== 1) return []
    const e = c as HTMLElement
    if (/^(script|style|template|noscript|head|title|svg|math|button|input|textarea|select|iframe|object)$/i.test(e.tagName)) return []
    if (e.tagName === 'BR') return [{ t: '\n' }]
    const next = { ...f }
    const w = e.style?.fontWeight
    if (/^(B|STRONG)$/.test(e.tagName) ? w !== 'normal' && w !== '400' : w === 'bold' || Number(w) >= 600) next.b = true
    const href = e.tagName === 'A' ? safeHref(e.getAttribute('href')) : undefined
    if (href) next.a = href
    return [...(e.matches(BLOCKS) ? [{ t: '\n' }] : []), ...runs(e, next), ...(e.matches(BLOCKS) ? [{ t: '\n' }] : [])]
  })
}
/** 要素の境目で入れた余分な改行と、前後の空白を落とす。 */
function tidy(r: Run[]): Run[] {
  const all = norm(r)
  const t = plain(all)
  const from = t.length - t.trimStart().length
  const cut = slice(all, from, Math.max(from, t.trimEnd().length))
  return norm(cut.map((x) => ({ ...x, t: x.t!.replace(/ *\n[ \n]*/g, '\n') })))
}

export function fromHtml(html: string): Body[] | undefined {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc.body.querySelector(MEANING)) return undefined
  const out: Body[] = []
  let loose: Run[] = []
  const flush = () => {
    const text = tidy(loose)
    loose = []
    if (plain(text)) out.push({ type: 'p', text })
  }
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      const e = c.nodeType === 1 ? (c as HTMLElement) : undefined
      if (!e || !(e.matches(BLOCKS) || e.querySelector(BLOCKS))) {
        const box = doc.createElement('span')
        box.append(c.cloneNode(true))
        loose.push(...runs(box))
        continue
      }
      const name = e.tagName
      if (name === 'PRE') flush(), out.push({ type: 'code', code: (e.textContent ?? '').replace(/\n$/, '') })
      else if (name === 'TABLE') {
        flush()
        const rows = [...e.querySelectorAll('tr')].map((r) => [...r.querySelectorAll('td, th')].map((x) => tidy(runs(x)))).filter((r) => r.length)
        if (rows.length) out.push(table(rows))
      } else if (/^H[1-6]$/.test(name)) flush(), out.push(convert({ type: 'p', text: tidy(runs(e)) }, 'h', /^H[12]$/.test(name) ? 2 : 3))
      else if (name === 'BLOCKQUOTE') flush(), out.push({ type: 'quote', text: tidy(runs(e)) })
      else if (name === 'LI' && !e.querySelector('ul, ol, table')) flush(), out.push({ type: 'p', text: norm([{ t: '・' }, ...tidy(runs(e))]) })
      else {
        flush()
        walk(e)
        flush()
      }
    }
  }
  walk(doc.body)
  flush()
  const got = out.filter((b) => b.type === 'code' || b.rows || plain(b.text).trim())
  return got.length ? got : undefined
}

export const readPaste = (html: string, text: string): Body[] => (html && fromHtml(html)) || fromText(text)
