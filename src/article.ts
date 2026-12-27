import type { Article, Body, Card, Chapter, Inquiry, Part, PartType, Run, Stamp, Version, FixItem } from '../shared/types'
import { uid } from './model'
import { scopeTitle } from './tabledesk'

/** 記事の中身を変える関数。画面にもブラウザにも頼らず、すべて新しい値を返す。 */

// 文 ---------------------------------------------------------------------

const same = (a: Run, b: Run) => !a.c && !b.c && a.b === b.b && a.a === b.a && a.g === b.g
/** 空の文をなくし、同じ飾りの文をつなぐ。同じ文なら必ず同じ形になる。 */
export function norm(runs: Run[]): Run[] {
  const out: Run[] = []
  for (const r of runs) {
    if (r.c ? !r.c.length : !r.t) continue
    const last = out.at(-1)
    if (last && same(last, r)) out[out.length - 1] = { ...last, t: last.t! + r.t! }
    else if (last?.c && r.c) out[out.length - 1] = { c: [...new Set([...last.c, ...r.c])] }
    else out.push(r.c ? { c: r.c } : { t: r.t, ...(r.b && { b: true as const }), ...(r.a && { a: r.a }), ...(r.g && { g: true as const }) })
  }
  return out
}
export const words = (t: string): Run[] => norm([{ t }])
export const plain = (runs: Run[] = []) => runs.map((r) => r.t ?? '').join('')
/** 番号の所は、長さ1として数える。 */
export const size = (runs: Run[] = []) => runs.reduce((n, r) => n + (r.c ? 1 : r.t!.length), 0)

export function slice(runs: Run[], from: number, to = Infinity): Run[] {
  let at = 0
  return norm(runs.flatMap((r) => {
    const start = at
    at += r.c ? 1 : r.t!.length
    if (at <= from || start >= to) return []
    return [r.c ? r : { ...r, t: r.t!.slice(Math.max(0, from - start), to - start) }]
  }))
}

export function mark(runs: Run[], from: number, to: number, patch: (r: Run) => Run): Run[] {
  return norm([...slice(runs, 0, from), ...slice(runs, from, to).map((r) => (r.c ? r : patch(r))), ...slice(runs, to)])
}

export const allBold = (runs: Run[]) => runs.some((r) => r.t) && runs.every((r) => r.c || r.b)
export const toggleBold = (runs: Run[], from: number, to: number) => {
  const on = !allBold(slice(runs, from, to))
  return mark(runs, from, to, ({ b: _, ...r }) => (on ? { ...r, b: true } : r))
}
export const setLink = (runs: Run[], from: number, to: number, href?: string) =>
  mark(runs, from, to, ({ a: _, ...r }) => (href ? { ...r, a: href } : r))

/** 押しても安全なリンク先だけを通す。 */
export function safeHref(raw: string | null | undefined): string | undefined {
  const t = (raw ?? '').trim()
  if (!/^(https?:\/\/|mailto:)\S+$/i.test(t)) return undefined
  try {
    return new URL(t).href
  } catch {
    return undefined
  }
}

// ブロック -----------------------------------------------------------------

export const TEXTUAL = new Set<PartType>(['p', 'h', 'quote'])
export const TYPE_NAME: Record<PartType, string> = { p: '文章', h: '見出し', table: '表', image: '画像', figure: '図', code: 'コード', quote: '引用', sources: '出典の一覧' }

export const cell = (t = ''): Run[] => words(t)
export function blank(type: PartType, level?: 2 | 3): Body {
  if (type === 'h') return { type, level: level ?? 2, text: [] }
  if (type === 'table') return { type, rows: Array.from({ length: 3 }, () => [[], [], []]) }
  if (type === 'code') return { type, code: '' }
  if (type === 'sources') return { type, text: words('出典') }
  return { type, text: [] }
}
export const bodyOf = ({ type, level, text, rows, code, imageId, html, look, cards }: Body): Body =>
  Object.fromEntries(Object.entries({ type, level, text, rows, code, imageId, html, look, cards }).filter(([, v]) => v !== undefined)) as unknown as Body

/** ブロックの中の文字だけを取り出す。 */
export function textOf(b: Body): string {
  if (b.type === 'code') return b.code ?? ''
  if (b.rows) return b.rows.map((r) => r.map(plain).join('　')).join('\n')
  return plain(b.text)
}
export const isEmpty = (b: Body) => b.type !== 'sources' && !textOf(b).trim() && !b.imageId && !b.html && !citesOf(b).length

/** そのブロックが根拠にしている材料。文中に出る順。 */
export function citesOf(b: Body): string[] {
  const runs = [...(b.rows?.flat(2) ?? []), ...(b.text ?? [])]
  return [...new Set([...runs.flatMap((r) => r.c ?? []), ...(b.cards ?? [])])]
}

/** 根拠の番号。保存せず、ブロックの並びからいつも計算する。 */
export function numbers(a: Article | undefined): Map<string, number> {
  const out = new Map<string, number>()
  for (const p of a?.parts ?? []) {
    if (p.draft) continue
    for (const id of citesOf(p)) if (!out.has(id)) out.set(id, out.size + 1)
  }
  return out
}

/** 出どころを確かめられない材料に付ける、短い断り書き */
export function caution(card: Card | undefined): string | undefined {
  if (!card) return '消した材料'
  if (card.kind === 'ai') return 'AIの回答'
  if (card.kind === 'memo') return 'メモ'
  return card.source ? undefined : '出典なし'
}

const list = (d: Inquiry) => d.article?.parts ?? []
export const withParts = (d: Inquiry, parts: Part[]): Inquiry => ({ ...d, article: { ...d.article!, parts } })
export const partOf = (d: Inquiry, id: string | null) => list(d).find((p) => p.id === id)
export const indexOf = (d: Inquiry, id: string) => list(d).findIndex((p) => p.id === id)

export const newArticle = (d: Inquiry, now = new Date().toISOString()): Article =>
  ({ title: scopeTitle(d, d.plan?.scope) || d.title, answer: '', checkedAt: now, parts: [], todos: [], from: {} })
export function patchArticle(d: Inquiry, patch: Partial<Article>, now = new Date().toISOString()): Inquiry {
  const a = d.article ?? newArticle(d)
  return { ...d, article: { ...a, ...patch, ...(patch.answer !== undefined && patch.answer !== a.answer && keepAnswer(a, patch.answer, now)) } }
}

/** 続けて書いている間は一つの答えとみなし、間が空いてから書き直した時だけ、前の答えを残す。 */
const BOUT = 10 * 60_000
export const PAST_MAX = 20
const core = (t: string) => t.replace(/[\s、。，．,.]/g, '')
function keepAnswer(a: Article, answer: string, now: string): Partial<Article> {
  const past = a.past ?? []
  // 書き直して元の答えに戻した時は、なかったことにする。
  if (past[0] && past[0].text === answer) return { past: past.slice(1), answerAt: past[0].at }
  const at = a.answerAt ?? a.checkedAt
  const fresh = Date.parse(now) - Date.parse(at) < BOUT && !!a.answerAt
  if (!core(a.answer) || fresh) return { answerAt: now }
  return { past: [{ at, text: a.answer }, ...past].slice(0, PAST_MAX), answerAt: now }
}
/** 句読点だけの違いは、移り変わりとして見せない。 */
export const pastOf = (a: Article) => (a.past ?? []).filter((x, i, l) => core(x.text) !== core(i ? l[i - 1].text : a.answer))

/** 本人が中身を変えた時に使う。清書したままの印が外れる。 */
export function editPart(d: Inquiry, id: string, patch: Partial<Body>): Inquiry {
  return withParts(d, list(d).map((p) => {
    if (p.id !== id) return p
    const { raw: _, ...rest } = p
    return { ...rest, ...patch }
  }))
}

/** 足したブロックは、上にあるブロックと同じ章に入る。 */
export function insertParts(d: Inquiry, bodies: (Body & { draft?: true })[], at: number): [Inquiry, string[]] {
  const parts = list(d)
  const chapterId = (parts[at - 1] ?? parts[at])?.chapterId
  const made: Part[] = bodies.map((b) => ({ ...b, id: uid(), ...(chapterId && { chapterId }) }))
  return [withParts(d, [...parts.slice(0, at), ...made, ...parts.slice(at)]), made.map((p) => p.id)]
}

export const removePart = (d: Inquiry, id: string) => withParts(d, list(d).filter((p) => p.id !== id))

/** toは、動かすブロックを抜いた後の並びでの位置。 */
export function movePart(d: Inquiry, id: string, to: number): Inquiry {
  const from = indexOf(d, id)
  const rest = list(d).filter((p) => p.id !== id)
  if (from < 0 || to < 0 || to > rest.length || to === from) return d
  const part = list(d)[from]
  const chapterId = (rest[to - 1] ?? rest[to])?.chapterId
  // 章の見出しは、どこへ動かしてもその章のまま。ほかは、入った先の章のものになる。
  const { chapterId: _, ...free } = part
  const moved: Part = part.type === 'h' && part.level === 2 ? part : { ...free, ...(chapterId && { chapterId }) }
  return withParts(d, [...rest.slice(0, to), moved, ...rest.slice(to)])
}

export function duplicatePart(d: Inquiry, id: string): [Inquiry, string] {
  const i = indexOf(d, id)
  const [next, ids] = insertParts(d, [bodyOf(list(d)[i])], i + 1)
  return [next, ids[0]]
}

/** 種類を変える。文字は失わない。 */
export function convert(b: Body, type: PartType, level?: 2 | 3): Body {
  const runs = b.type === 'code' ? words(b.code ?? '') : b.rows ? norm(b.rows.flatMap((r, i) => [...(i ? [{ t: '\n' }] : []), ...r.flatMap((c, k) => [...(k ? [{ t: '　' }] : []), ...c])])) : b.text ?? []
  const lost = b.cards?.length ? [{ c: b.cards }] : []
  if (type === 'code') return { type, code: plain(runs), ...(citesOf(b).length && { cards: citesOf(b) }) }
  if (type === 'h') return { type, level: level ?? 2, text: norm([...runs, ...lost]).map(({ b: _, ...r }) => r) }
  if (type === 'table') {
    const lines = plain(runs).split('\n')
    const cites = citesOf(b)
    return { type, rows: [[runs.length ? norm([...words(lines[0]), ...(cites.length ? [{ c: cites }] : [])]) : [], []], ...lines.slice(1).map((l) => [words(l), []]), ...(lines.length < 2 ? [[[], []]] : [])] }
  }
  return { type, text: norm([...runs, ...lost]) }
}

/** カーソルの所で分ける。見出しと引用の次は、文章になる。 */
export function splitPart(d: Inquiry, id: string, from: number, to = from): [Inquiry, string] {
  const i = indexOf(d, id)
  const p = list(d)[i]
  const text = p.text ?? []
  // 見出しの頭でEnterを押した時は、見出しを残したまま上に段落を空ける。
  if (from === 0 && to === 0 && size(text) && p.type !== 'p') {
    const [next] = insertParts(d, [{ type: 'p', text: [] }], i)
    return [next, id]
  }
  const [next, [made]] = insertParts(editPart(d, id, { text: slice(text, 0, from) }), [{ type: 'p', text: slice(text, to) }], i + 1)
  return [next, made]
}

/** 前のブロックとつなぐ。返す数は、つないだ所の位置。つなげない時はundefined。 */
export function mergeBack(d: Inquiry, id: string): [Inquiry, string, number] | undefined {
  const i = indexOf(d, id)
  const [prev, p] = [list(d)[i - 1], list(d)[i]]
  if (!prev || !TEXTUAL.has(prev.type) || !TEXTUAL.has(p.type)) return undefined
  const at = size(prev.text)
  return [removePart(size(p.text) ? editPart(d, prev.id, { text: norm([...(prev.text ?? []), ...(p.text ?? [])]) }) : d, id), prev.id, at]
}

const FULL: Record<string, string> = { '＃': '#', '＞': '>', '｀': '`', '　': ' ' }
/** 行頭の「## 」「> 」「```」を、形に変える。日本語入力のまま打った全角も同じに扱う。 */
export function shortcut(text: string): { cut: number; body: Body } | undefined {
  const t = text.slice(0, 4).replace(/[＃＞｀　]/g, (c) => FULL[c])
  if (t.startsWith('### ')) return { cut: 4, body: { type: 'h', level: 3 } }
  if (t.startsWith('## ')) return { cut: 3, body: { type: 'h', level: 2 } }
  if (t.startsWith('# ')) return { cut: 2, body: { type: 'h', level: 2 } }
  if (t.startsWith('> ')) return { cut: 2, body: { type: 'quote' } }
  if (t.startsWith('```')) return { cut: 3, body: { type: 'code' } }
}

// 表 ---------------------------------------------------------------------

export type Rows = Run[][][]
export const square = (rows: Rows): Rows => {
  const w = Math.max(1, ...rows.map((r) => r.length))
  return rows.map((r) => [...r, ...Array.from({ length: w - r.length }, () => [] as Run[])])
}
export const setCell = (rows: Rows, r: number, c: number, runs: Run[]): Rows => rows.map((row, i) => (i === r ? row.map((x, k) => (k === c ? runs : x)) : row))
export const addRow = (rows: Rows, at: number): Rows => [...rows.slice(0, at), rows[0].map(() => []), ...rows.slice(at)]
export const addCol = (rows: Rows, at: number): Rows => rows.map((r) => [...r.slice(0, at), [], ...r.slice(at)])
export const dropRow = (rows: Rows, at: number): Rows => (rows.length > 1 ? rows.filter((_, i) => i !== at) : rows)
export const dropCol = (rows: Rows, at: number): Rows => (rows[0].length > 1 ? rows.map((r) => r.filter((_, i) => i !== at)) : rows)
const swap = <T,>(l: T[], i: number, k: number) => (k < 0 || k >= l.length ? l : l.map((x, n) => (n === i ? l[k] : n === k ? l[i] : x)))
export const moveRow = (rows: Rows, at: number, to: number): Rows => swap(rows, at, to)
export const moveCol = (rows: Rows, at: number, to: number): Rows => (to < 0 || to >= rows[0].length ? rows : rows.map((r) => swap(r, at, to)))
/** 貼り付けた表を、カーソルのあるマスから埋める。足りない行と列は足す。 */
export function fill(rows: Rows, r: number, c: number, more: Rows): Rows {
  let out = rows
  while (out.length < r + more.length) out = addRow(out, out.length)
  while (out[0].length < c + Math.max(...more.map((x) => x.length))) out = addCol(out, out[0].length)
  more.forEach((row, i) => row.forEach((x, k) => (out = setCell(out, r + i, c + k, x))))
  return out
}

// 版 ---------------------------------------------------------------------

/** 一つのブロックに残す版の数と、記事全体で版に使ってよい大きさ。保存が重くならないようにする。 */
export const KEEP = 8
export const VERSIONS_MAX = 400_000

export const version = (body: Body, why: string): Version => ({ at: new Date().toISOString(), why, body: bodyOf(body) })

/** 新しい版が前にくる。上限を超えた時は、記事全体で古い版から落とす。 */
export function trimVersions(parts: Part[]): Part[] {
  const all = parts.flatMap((p) => (p.versions ?? []).slice(0, KEEP).map((v) => ({ p: p.id, v, n: JSON.stringify(v).length }))).sort((a, b) => b.v.at.localeCompare(a.v.at))
  let total = 0
  const keep = new Set(all.filter((x) => (total += x.n) <= VERSIONS_MAX).map((x) => x.v))
  return parts.map((p) => {
    if (!p.versions || p.versions.every((v) => keep.has(v))) return p
    const versions = p.versions.filter((v) => keep.has(v))
    const { versions: _, ...rest } = p
    return versions.length ? { ...rest, versions } : rest
  })
}

/** 中身を差し替え、前の中身を版に残す。作りかけの図は、ここで記事に入る。 */
export function replaceBody(d: Inquiry, id: string, body: Body, why: string, more: Version[] = []): Inquiry {
  return withParts(d, trimVersions(list(d).map((p) => {
    if (p.id !== id) return p
    const old = isEmpty(p) || p.draft ? [] : [version(p, why)]
    return { id, ...(p.chapterId && { chapterId: p.chapterId }), ...bodyOf(body), versions: [...old, ...more, ...(p.versions ?? [])].slice(0, KEEP) }
  })))
}

// 清書 -------------------------------------------------------------------

/**
 * 複数のブロックに分かれた案を入れる。文章などは今のブロックと置き換え、図は並びの所に足す。
 * 図だけを選んだ時は、今のブロックを残してその後ろに足す。
 */
export function placeFix(d: Inquiry, id: string, items: FixItem[], more: Version[] = []): Inquiry {
  const part = partOf(d, id)!
  const on = items.filter((x) => x.body && !x.off)
  if (!on.length) return d
  const own = on.filter((x) => x.body!.type !== 'figure')
  const main = own.find((x) => x.body!.type === part.type) ?? own[0]
  const same = !main || JSON.stringify(bodyOf(main.body!)) === JSON.stringify(bodyOf(part))
  const next = same ? d : replaceBody(d, id, main.body!, 'AIで直す前', more)
  const now = partOf(next, id)!
  const add = (x: FixItem): Part => ({ ...bodyOf(x.body!), id: uid(), ...(part.chapterId && { chapterId: part.chapterId }) })
  const group = main ? on.map((x) => (x === main ? now : add(x))) : [now, ...on.map(add)]
  return withParts(next, list(next).flatMap((p) => (p.id === id ? group : [p])))
}

export const stampOf = (d: Inquiry, c: Chapter): Stamp => ({
  title: c.title, conclusion: c.conclusion.trim(), premises: d.premises.join('\n'),
  cards: JSON.stringify(c.cards.filter((id) => d.cards[id]).map((id) => [id, d.cards[id].kind, d.cards[id].text])),
})

const WHAT: Record<keyof Stamp, string> = { title: '見出し', conclusion: '結論', cards: '材料', premises: '前提' }
/** 清書した後に、組み立てる側で変わったところ */
export function changed(d: Inquiry, chapterId: string): string[] {
  const c = d.plan?.chapters.find((x) => x.id === chapterId)
  const was = d.article?.from[chapterId]
  if (!c || !was) return []
  const now = stampOf(d, c)
  return (Object.keys(WHAT) as (keyof Stamp)[]).filter((k) => was[k] !== now[k]).map((k) => WHAT[k])
}

export const ready = (d: Inquiry) => (d.plan?.chapters ?? []).filter((c) => c.conclusion.trim())
/** 結論はあるのに、まだ記事にない章 */
export const unwritten = (d: Inquiry) => ready(d).filter((c) => !list(d).some((p) => p.chapterId === c.id))

/** 章の題名と本人の結論は、AIを通さずにそのまま置く。 */
export const head = (s: Stamp): Body[] => [
  { type: 'h', level: 2, text: words(s.title || '名前のない章') },
  { type: 'p', text: norm([{ t: s.conclusion, b: true }]) },
]

/** 清書した章を、章立ての順になる所へ入れる。 */
export function placeChapter(d: Inquiry, id: string, bodies: Body[], stamp: Stamp): Inquiry {
  const base = d.article ? d : { ...d, article: newArticle(d) }
  const order = (d.plan?.chapters ?? []).map((c) => c.id)
  const at = order.indexOf(id)
  const parts = list(base)
  const before = parts.findLastIndex((p) => p.chapterId && order.indexOf(p.chapterId) >= 0 && order.indexOf(p.chapterId) < at)
  const after = parts.findIndex((p) => p.chapterId && order.indexOf(p.chapterId) > at)
  const i = before >= 0 ? before + 1 : after >= 0 ? after : parts.length
  const made: Part[] = [...head(stamp), ...bodies].map((b) => ({ ...b, id: uid(), chapterId: id, raw: true }))
  return patchArticle(base, { parts: [...parts.slice(0, i), ...made, ...parts.slice(i)], from: { ...base.article!.from, [id]: stamp } })
}

/** 清書し直した案のうち選んだものと、残すと決めた今のブロックを合わせる。残すものは、今の順番の所に置く。 */
export function mixChapter(d: Inquiry, id: string, keep: Set<string>, bodies: Body[], stamp: Stamp): Inquiry {
  const parts = list(d)
  const old = parts.filter((p) => p.chapterId === id)
  const mixed: Part[] = bodies.map((b) => ({ ...b, id: uid(), chapterId: id, raw: true }))
  old.forEach((p, i) => keep.has(p.id) && mixed.splice(Math.min(i, mixed.length), 0, p))
  const first = parts.findIndex((p) => p.chapterId === id)
  const at = parts.slice(0, first).length
  const rest = parts.filter((p) => p.chapterId !== id)
  return patchArticle(d, { parts: [...rest.slice(0, at), ...mixed, ...rest.slice(at)], from: { ...d.article!.from, [id]: stamp } })
}

/** 変わったことを見た上で、記事はこのままにすると決めた時。 */
export function acceptAsIs(d: Inquiry, id: string): Inquiry {
  const c = d.plan?.chapters.find((x) => x.id === id)
  return c ? patchArticle(d, { from: { ...d.article!.from, [id]: stampOf(d, c) } }) : d
}
