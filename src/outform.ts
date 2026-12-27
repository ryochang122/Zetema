/** 書き出す形を作る。Markdown、貼り付け用のHTML、1つのファイルのHTML。 */
import type { Body, Run } from '../shared/types'
import { safeHref } from './article'
import { aboutRow, altOf, liveRows, nums, pictured, type View } from './out'

export const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Markdown ---------------------------------------------------------------

const PUNCT = /[\p{P}\p{S}]/u
/** 記号を文字のまま出す。lineは行の頭から始まる文 */
export function mdText(t: string, line = false, inTable = false): string {
  let s = t.replace(/[\\`*_[\]<>~|$]/g, '\\$&').replace(/&(?=#?\w+;)/g, '\\&').replace(/!(?=\\\[)/g, '\\!')
  const start = (x: string) => x.replace(/^(\s*)(#{1,6}|[-+=])(?=\s|$|[-=])/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2').replace(/^[ \t\u00a0]+/, (w) => '&nbsp;'.repeat(w.length))
  if (inTable) return s.replace(/\s*\n\s*/g, '<br>')
  s = s.split('\n').map((x, i) => (line || i ? start(x) : x)).join('  \n')
  return s
}
const mdLink = (u: string) => (/[()\s<>]/.test(u) ? `<${u.replace(/[<>]/g, encodeURIComponent)}>` : u)
/**
 * 日本語では、句読点やかっこに接した ** が太字にならないことがある。効かない所だけ<strong>で書く。
 */
function mdBold(inner: string, raw: string, before: string, after: string): string {
  const [lead, core, tail] = [/^\s*/.exec(inner)![0], inner.trim(), /\s*$/.exec(inner)![0]]
  if (!core) return inner
  const [a, z] = [raw.trim()[0], raw.trim().at(-1)!]
  const free = (c: string) => !c || /\s/.test(c) || PUNCT.test(c)
  const ok = (!PUNCT.test(a) || free(lead ? ' ' : before)) && (!PUNCT.test(z) || free(tail ? ' ' : after)) && !core.includes('\n')
  return `${lead}${ok ? `**${core}**` : `<strong>${core}</strong>`}${tail}`
}
export function mdRuns(v: View, runs: Run[] = [], line = true, inTable = false): string {
  const flat = runs.map((r) => r.t ?? '')
  return runs.map((r, i) => {
    if (r.c) return nums(v, r.c).map((n) => `\\[${n}\\]`).join('')
    const t = mdText(r.t!, line && i === 0, inTable)
    const href = safeHref(r.a)
    const linked = href ? `[${t}](${mdLink(href)})` : t
    const next = runs[i + 1]?.c ? '[' : flat.slice(i + 1).join('')[0] ?? ''
    return r.b ? mdBold(linked, href ? '[]' : r.t!, flat.slice(0, i).join('').at(-1) ?? '', next) : linked
  }).join('')
}
export interface Shot { key: string; name: string; alt: string }

export function toMarkdown(v: View, shots: Shot[]): string {
  const out = [`# ${mdText(v.title.text.replace(/\n/g, ' '))}`]
  if (v.answer.text.trim()) out.push(`**今の答え：** ${mdText(v.answer.text.trim())}`)
  for (const { key, body } of v.live) {
    const text = () => mdRuns(v, body.text)
    if (pictured('md', body)) {
      for (const s of shots.filter((x) => x.key === key)) out.push(`![${mdText(s.alt.replace(/\n/g, ' '))}](${mdLink(s.name)})`)
      const said = `${mdRuns(v, body.text)}${nums(v, body.cards).map((n) => `\\[${n}\\]`).join('')}`
      if (said) out.push(said)
    } else if (body.type === 'h') out.push(`${body.level === 3 ? '###' : '##'} ${mdRuns(v, body.text, false).replace(/\s*\n\s*/g, ' ')}`)
    else if (body.type === 'quote') out.push(text().split('\n').map((l) => `> ${l}`).join('\n'))
    else if (body.type === 'code') {
      const fence = '`'.repeat(Math.max(3, ...[...(body.code ?? '').matchAll(/`+/g)].map((m) => m[0].length + 1)))
      out.push(`${fence}\n${(body.code ?? '').replace(/\n$/, '')}\n${fence}`)
      const n = nums(v, body.cards)
      if (n.length) out.push(n.map((x) => `\\[${x}\\]`).join(''))
    } else if (body.type === 'table') {
      const rows = (body.rows ?? []).map((r) => `| ${r.map((c) => mdRuns(v, c, false, true)).join(' | ')} |`)
      out.push([rows[0], `|${(body.rows?.[0] ?? []).map(() => ' --- |').join('')}`, ...rows.slice(1)].join('\n'))
    } else out.push(text())
  }
  const rows = liveRows(v)
  if (rows.length) {
    out.push(`## ${mdText(v.heading)}`)
    out.push(rows.map((r) => `${v.quiet ? '-' : `${r.no}.`} ${[r.url ? `[${mdText(r.title)}](${mdLink(r.url)})` : mdText(r.title), ...aboutRow(v, r).map((x) => mdText(x))].join('　')}`).join('\n'))
  }
  return `${out.filter((x) => x.trim()).join('\n\n')}\n`
}

// HTML -------------------------------------------------------------------

const br = (t: string) => esc(t).replace(/\n/g, '<br>')
/** pasteは、ほかの編集画面に貼る形。番号はただの文字にする。 */
function htmlRuns(v: View, runs: Run[] = [], paste = false): string {
  return runs.map((r) => {
    if (r.c) return citeHtml(v, r.c, paste)
    const href = safeHref(r.a)
    const t = href ? `<a href="${esc(href)}"${paste ? '' : ' rel="noreferrer"'}>${br(r.t!)}</a>` : br(r.t!)
    return r.b ? `<strong>${t}</strong>` : t
  }).join('')
}
const citeHtml = (v: View, ids: string[] | undefined, paste: boolean) =>
  nums(v, ids).map((n) => (paste ? `[${n}]` : `<sup><a href="#s${n}">[${n}]</a></sup>`)).join('')

/** 「ここに画像1」の印。画像を入れたら消してもらう。 */
export const marker = (n: number) => `【ここに画像${n}】`

/** noteとXの長文の記事に貼る形。見出しは大小の2段階だけを使う。 */
export function toPaste(v: View, shots: Shot[]): { html: string; text: string } {
  const html: string[] = []
  const text: string[] = []
  const add = (h: string, t: string) => (html.push(h), text.push(t))
  const said = (runs: Run[] = []) => runs.map((r) => (r.c ? nums(v, r.c).map((n) => `[${n}]`).join('') : r.t)).join('')
  if (v.answer.text.trim()) add(`<p><strong>今の答え</strong><br>${br(v.answer.text.trim())}</p>`, `今の答え\n${v.answer.text.trim()}`)
  for (const { key, body } of v.live) {
    if (pictured(v.dest, body)) {
      shots.forEach((s, i) => s.key === key && add(`<p>${marker(i + 1)}</p>`, marker(i + 1)))
      const cites = nums(v, body.cards).map((n) => `[${n}]`).join('')
      const words = body.type === 'table' ? [...new Set((body.rows ?? []).flat(2).flatMap((r) => nums(v, r.c)))].sort((a, b) => a - b).map((n) => `[${n}]`).join('') : ''
      if (body.text?.length || cites || words) add(`<p>${htmlRuns(v, body.text, true)}${cites}${words && `表の出典：${words}`}</p>`, `${said(body.text)}${cites}${words && `表の出典：${words}`}`)
    } else if (body.type === 'h') add(`<h${body.level === 3 ? 3 : 2}>${htmlRuns(v, body.text, true)}</h${body.level === 3 ? 3 : 2}>`, said(body.text))
    else if (body.type === 'quote') v.dest === 'x' ? add(`<p>「${htmlRuns(v, body.text, true)}」</p>`, `「${said(body.text)}」`) : add(`<blockquote><p>${htmlRuns(v, body.text, true)}</p></blockquote>`, `「${said(body.text)}」`)
    else if (body.type === 'code') add(`<pre><code>${esc(body.code ?? '')}</code></pre>`, body.code ?? '')
    else add(`<p>${htmlRuns(v, body.text, true)}</p>`, said(body.text))
  }
  const rows = liveRows(v)
  if (rows.length) {
    const one = (r: (typeof rows)[number], title: string) => `${v.quiet ? '' : `[${r.no}] `}${[title, ...aboutRow(v, r).map(esc)].join('　')}`
    add(`<h2>${esc(v.heading)}</h2>`, v.heading)
    add(`<ul>${rows.map((r) => `<li>${one(r, r.url ? `<a href="${esc(r.url)}">${esc(r.title)}</a>` : esc(r.title))}</li>`).join('')}</ul>`,
      rows.map((r) => `・${v.quiet ? '' : `[${r.no}] `}${[r.title, ...aboutRow(v, r)].join('　')}${r.url ? `\n${r.url}` : ''}`).join('\n'))
  }
  return { html: html.join('\n'), text: text.join('\n\n') }
}

/** 1つのファイルのHTMLに入れる、記事の見た目。色と字体はアプリから受け取る。 */
const PAGE = `*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;color:var(--ink);background:#fff;font-family:var(--font);font-size:16px;line-height:1.9;font-feature-settings:'palt';letter-spacing:.02em;overflow-wrap:anywhere;-webkit-font-smoothing:antialiased}
main{max-width:720px;margin:0 auto;padding:56px 24px 80px}
h1{font-size:28px;line-height:1.45;font-weight:600;margin:0 0 20px}
h2{font-size:22px;line-height:1.5;font-weight:600;margin:48px 0 12px}
h3{font-size:18px;line-height:1.55;font-weight:600;margin:32px 0 8px}
p{margin:0 0 16px}
a{color:var(--teal-9)}
strong{font-weight:600}
sup{font-size:12px;line-height:1;vertical-align:super}
sup a{text-decoration:none}
.answer{background:var(--teal-1);border-radius:12px;padding:20px 24px;margin:0 0 16px}
.answer b{display:block;font-size:14px;font-weight:600;color:var(--teal-9)}
.answer p{margin:4px 0 0;font-size:18px;font-weight:600;line-height:1.7}
.meta{font-size:14px;color:var(--sub)}
blockquote{margin:0 0 16px;padding:4px 0 4px 20px;border-left:3px solid var(--teal-2)}
pre{margin:0 0 16px;padding:16px 20px;border-radius:8px;background:var(--gray);font-size:13px;line-height:1.7;white-space:pre-wrap}
.wide{overflow-x:auto;margin:0 0 16px}
table{width:100%;border-collapse:collapse;font-size:14px;line-height:1.7}
th,td{border:1px solid var(--line-2);padding:8px 12px;text-align:left;vertical-align:top;min-width:80px}
th{background:var(--wash);font-weight:600}
figure{margin:24px 0}
figure img{display:block;max-width:100%;height:auto;border-radius:8px}
figure .fig{display:block;contain:paint;overflow-x:auto}
figcaption{margin-top:8px;font-size:14px;color:var(--sub)}
.src{padding-left:1.6em;font-size:14px}
.src li{margin-bottom:10px}
.url{display:block;color:var(--sub);overflow-wrap:anywhere}
@media print{main{max-width:none;padding:0}body{font-size:11pt}h2,h3{break-after:avoid}figure,table,pre,blockquote,.answer{break-inside:avoid}.url{color:var(--ink)}a{color:inherit}.answer,.fig,.fig *,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}}`

export interface Dressed {
  /** 色と字体の値 */
  vars: string
  /** 中に入れた字体 */
  faces: string
  /** ブロックごとの、中身。図は掃除して揃えたHTML、写真は描き直したデータ */
  inside: Map<string, { html?: string; img?: string }>
}
/** 外と通信せず、スクリプトも動かない1つのファイル。図は、ほかの文に影響しない囲いの中に入れる。 */
export function toHtml(v: View, dress: Dressed, checked: string): string {
  const out: string[] = [`<h1>${esc(v.title.text)}</h1>`]
  if (v.answer.text.trim()) out.push(`<div class="answer"><b>今の答え</b><p>${br(v.answer.text.trim())}</p></div>`)
  out.push(`<p class="meta">確かめた日　${esc(checked)}</p>`)
  const about = (b: Body) => `${htmlRuns(v, b.text)}${citeHtml(v, b.cards, false)}`
  for (const { key, body } of v.live) {
    const got = dress.inside.get(key)
    if (body.type === 'h') out.push(`<h${body.level === 3 ? 3 : 2}>${htmlRuns(v, body.text)}</h${body.level === 3 ? 3 : 2}>`)
    else if (body.type === 'quote') out.push(`<blockquote>${htmlRuns(v, body.text)}</blockquote>`)
    else if (body.type === 'code') out.push(`<pre><code>${esc(body.code ?? '')}</code></pre>${body.cards?.length ? `<p class="meta">${citeHtml(v, body.cards, false)}</p>` : ''}`)
    else if (body.type === 'table') {
      const [head, ...rows] = body.rows ?? [[]]
      out.push(`<div class="wide"><table><thead><tr>${head.map((c) => `<th>${htmlRuns(v, c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${htmlRuns(v, c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
    } else if (body.type === 'figure') out.push(`<figure><div class="fig" role="img" aria-label="${esc(altOf(body))}"><template shadowrootmode="open">${got?.html ?? ''}</template></div>${about(body) ? `<figcaption>${about(body)}</figcaption>` : ''}</figure>`)
    else if (body.type === 'image') out.push(`<figure><img src="${got?.img ?? ''}" alt="${esc(altOf(body))}">${about(body) ? `<figcaption>${about(body)}</figcaption>` : ''}</figure>`)
    else out.push(`<p>${htmlRuns(v, body.text)}</p>`)
  }
  const rows = liveRows(v)
  if (rows.length) {
    const tag = v.quiet ? 'ul' : 'ol'
    out.push(`<h2>${esc(v.heading)}</h2><${tag} class="src">${rows.map((r) => `<li id="s${r.no}">${r.url ? `<a href="${esc(r.url)}" rel="noreferrer">${esc(r.title)}</a>` : esc(r.title)} <span class="meta">${aboutRow(v, r).map(esc).join('　')}</span>${r.url ? `<span class="url">${esc(r.url)}</span>` : ''}</li>`).join('')}</${tag}>`)
  }
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(v.title.text)}</title>
<style>${dress.faces}:root{${dress.vars}}
${PAGE}</style>
</head>
<body>
<main>
${out.join('\n')}
</main>
</body>
</html>
`
}
