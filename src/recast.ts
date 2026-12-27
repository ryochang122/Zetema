import type { Article, Body, Card, Edition, Inquiry, Page, Part, Recast, RecastPlan, RecastSection, Run, Slot } from '../shared/types'
import { bodyOf, citesOf, isEmpty, numbers, patchArticle, plain, textOf, words } from './article'
import { uid } from './model'
import { digits } from './safehtml'

/** 記事全体の書き直しと、出典の一覧の計算。画面には頼らず、すべて新しい値を返す。 */

// まとまり -----------------------------------------------------------------

export const HEAD = 'head'
export const LEAD = 'lead'
export interface Section { key: string; parts: Part[] }

/** 大見出しと出典の一覧で、記事をまとまりに分ける。 */
export function sectionsOf(parts: Part[]): Section[] {
  const out: Section[] = []
  for (const p of parts) {
    if ((p.type === 'h' && p.level !== 3) || p.type === 'sources') out.push({ key: p.id, parts: [p] })
    else if (out.length) out.at(-1)!.parts.push(p)
    else out.push({ key: LEAD, parts: [p] })
  }
  return out
}
const isSources = (s: Section) => s.parts[0]?.type === 'sources'
export const nameOf = (parts: Part[]) => (parts[0]?.type === 'h' || parts[0]?.type === 'sources' ? textOf(parts[0]) : '') || '書き出し'

/** 中身の控え。長い文をそのまま持たないよう、短い印にする。 */
export const sign = (parts: Part[]) => stamp(JSON.stringify(parts.map((p) => [p.id, bodyOf(p)])))
export function stamp(s: string): string {
  let [a, b] = [5381, 52711]
  for (let i = 0; i < s.length; i++) {
    a = (a * 33) ^ s.charCodeAt(i)
    b = (b * 31) ^ s.charCodeAt(i)
  }
  return `${s.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`
}
const signHead = (a: Article) => `${a.title}\n${a.answer}`
export function baseOf(a: Article): Record<string, string> {
  return { [HEAD]: signHead(a), ...Object.fromEntries(sectionsOf(a.parts).map((s) => [s.key, sign(s.parts)])) }
}

// 案 ---------------------------------------------------------------------

/** 案と今の記事を合わせた、一つのまとまり */
export interface Piece {
  key: string
  sec?: RecastSection
  use: 'new' | 'now'
  /** 頼んだ後に、本人が変えたか消した */
  stale: boolean
  now: Part[]
  /** 書けていなければない */
  next?: Part[]
  parts: Part[]
}
const KEPT = new Set<Part['type']>(['image', 'figure', 'code'])

/** 案を今の記事に重ねた形。画面に見せるものと、使った時に記事になるものは、必ず同じになる。 */
export function compose(a: Article, r: Recast): { head: 'new' | 'now'; staleHead: boolean; pieces: Piece[]; article: Article } {
  const cur = sectionsOf(a.parts)
  const byKey = new Map(cur.map((s) => [s.key, s]))
  const byId = new Map(a.parts.map((p) => [p.id, p]))
  const pieces = r.sections.map((sec): Piece => {
    const old = sec.from ? byKey.get(sec.from) : undefined
    const now = old?.parts ?? []
    const stale = !!sec.from && (!old || sign(now) !== r.base[sec.from])
    const use = !sec.slots ? 'now' : r.pick[sec.key] ?? (stale ? 'now' : 'new')
    const chapterId = now.find((p) => p.chapterId)?.chapterId
    const next = sec.slots?.flatMap((s): Part[] => {
      if (s.keep) return byId.has(s.keep) ? [byId.get(s.keep)!] : []
      return s.body && !s.off ? [{ ...s.body, id: s.id, ...(chapterId && { chapterId }), raw: true }] : []
    })
    // 作りかけの図は、案では触れないので後ろに残す。
    next?.push(...now.filter((p) => p.draft && !next.includes(p)))
    return { key: sec.key, sec, use, stale, now, next, parts: use === 'new' ? next! : now }
  })
  // 案が知らないまとまり（頼んだ後に足したもの、案から漏れた後に変えたもの、出典の一覧）は、前にあった所の後ろに残す。
  const known = new Set(r.sections.map((s) => s.from))
  cur.forEach((s, i) => {
    if (known.has(s.key)) return
    const piece: Piece = { key: s.key, use: 'now', stale: !isSources(s) && r.base[s.key] !== sign(s.parts), now: s.parts, parts: s.parts }
    const before = cur.slice(0, i).map((x) => x.key).reverse().map((k) => pieces.findIndex((x) => (x.sec ? x.sec.from : x.key) === k)).find((n) => n >= 0)
    pieces.splice(isSources(s) ? pieces.length : before === undefined ? 0 : before + 1, 0, piece)
  })
  if (r.sources !== undefined && !cur.some(isSources)) {
    const id = `${r.id}-sources`
    const now: Part[] = [{ id, type: 'sources', text: words(r.sources || '出典') }]
    pieces.push({ key: id, use: 'now', stale: false, now, parts: now })
  }
  // 別のまとまりへ移したブロックが、二重に出ないようにする。
  const seen = new Set<string>()
  for (const x of pieces) x.parts = x.parts.filter((p) => !seen.has(p.id) && seen.add(p.id))
  const staleHead = signHead(a) !== r.base[HEAD]
  const head = r.pick[HEAD] ?? (staleHead ? 'now' : 'new')
  const article = { ...a, ...(head === 'new' && { title: r.title, answer: r.answer }), hideCites: r.hideCites, parts: pieces.flatMap((x) => x.parts) }
  return { head, staleHead, pieces, article }
}

/** 使っていない案だけを、見せる相手にする。 */
export const openRecast = (d: Inquiry | null): Recast | undefined => {
  const r = d?.advice?.recast
  return r && d?.article && d.article.applied !== r.id ? r : undefined
}
export const pending = (r: Recast) => r.sections.filter((s) => !s.slots)
/** まだ描けていない、新しい図 */
export const undrawn = (r: Recast) => r.sections.flatMap((s) => s.slots ?? []).filter((x) => x.want && !x.body && !x.off)

/** AIに見せる形。図の中身は渡さない。出典の一覧と、作りかけの図は除く。 */
export function pageOf(a: Article, r?: Recast): { page: Page; from: (string | undefined)[]; keys: (string | undefined)[] } {
  const got = r && compose(a, r)
  const list = got ? got.pieces.map((x) => ({ key: x.key, from: x.sec ? x.sec.from : x.key, parts: x.parts })) : sectionsOf(a.parts).map((s) => ({ key: s.key, from: s.key, parts: s.parts }))
  const article = got?.article ?? a
  const use = list.filter((s) => s.parts.length && s.parts[0].type !== 'sources' && s.parts.some((p) => !p.draft && !isEmpty(p)))
  return {
    from: use.map((s) => s.from),
    keys: use.map((s) => s.key),
    page: {
      title: article.title, answer: article.answer, hideCites: !!article.hideCites, sources: article.parts.some((p) => p.type === 'sources'),
      sections: use.map((s) => {
        const chapterId = s.parts.find((p) => p.chapterId)?.chapterId
        return { ...(chapterId && { chapterId }), parts: s.parts.filter((p) => !p.draft && !isEmpty(p)).map((p) => ({ id: p.id, ...bodyOf(p), ...(p.html && { html: undefined }) })) }
      }),
    },
  }
}

/** 決まった方針から、案の入れ物を作る。文を変えない頼みなら、その場で埋まる。 */
export function startRecast(d: Inquiry, plan: RecastPlan, asked: string[], base: Record<string, string>, seen: ReturnType<typeof pageOf>, was?: Recast): Recast {
  const sections = plan.sections.map((s): RecastSection => {
    const i = s.of
    const parts = i === undefined ? [] : seen.page.sections[i].parts
    const sec: RecastSection = { key: (i !== undefined && seen.keys[i]) || uid(), heading: s.heading, brief: s.brief, ...(s.figure && { figure: s.figure }), ...(i !== undefined && seen.from[i] && { from: seen.from[i] }) }
    if (plan.rewrite || i === undefined) return sec
    // 文を変えない頼みでも、図だけは足せる。
    const cards = [...new Set(parts.flatMap(citesOf))].filter((id) => d.cards[id])
    const figure: Slot[] = s.figure && cards.length ? [{ id: uid(), want: { kind: 'auto', title: s.figure, why: s.figure, cards } }] : []
    return { ...sec, ...(s.figure && !cards.length && { note: '図にできる材料が足りないので、図は足していません。' }), slots: [...withHeading(sec, parts.map((p) => ({ id: uid(), ...hold(d, p, was) })), parts), ...figure] }
  })
  return {
    id: uid(), asked, ...(was && { was: was.id }), tone: plan.tone, title: plan.title, answer: d.article!.answer.trim() ? plan.answer : '', note: plan.note || undefined, sections, base,
    ...(plan.sources !== undefined && { sources: plan.sources }), hideCites: plan.hideCites ?? seen.page.hideCites ?? false,
    pick: Object.fromEntries(Object.entries(was?.pick ?? {}).filter(([k, v]) => v === 'now' && (k === HEAD || sections.some((s) => s.key === k)))),
  }
}

/** 記事にあるブロックは印だけを持つ。案の中だけにあるものは、中身を写す。 */
function hold(d: Inquiry, p: Body & { id: string }, was?: Recast): Omit<Slot, 'id'> {
  if (d.article!.parts.some((x) => x.id === p.id)) return { keep: p.id }
  return { body: was?.sections.flatMap((s) => s.slots ?? []).find((s) => s.id === p.id)?.body ?? bodyOf(p) }
}
function withHeading(sec: RecastSection, slots: Slot[], parts: (Body & { id: string })[]): Slot[] {
  const first = parts[0]?.type === 'h' && parts[0].level !== 3 ? parts[0] : undefined
  const rest = first ? slots.filter((s, i) => s.keep !== first.id && !(i === 0 && s.body?.type === 'h' && s.body.level !== 3)) : slots
  const title = sec.heading.trim()
  if (!title) return rest
  if (first && textOf(first) === title && slots.some((s) => s.keep === first.id)) return [slots.find((s) => s.keep === first.id)!, ...rest]
  return [{ id: uid(), body: { type: 'h', level: 2, text: words(title) } }, ...rest]
}

/** 届いた一つのまとまりを、案に入れる。画像、図、コードは、AIが置き忘れても必ず残す。 */
export function fillRecast(d: Inquiry, r: Recast, key: string, got: Omit<Slot, 'id'>[], conclusion: string | undefined, parts: (Body & { id: string })[], was?: Recast, note?: string): Recast {
  const real = got.flatMap((s): Slot[] => {
    const p = s.keep ? parts.find((x) => x.id === s.keep) : undefined
    if (s.keep) return p ? [{ id: uid(), ...hold(d, p, was) }] : []
    return [{ id: uid(), ...(s.body && { body: s.body }), ...(s.want && { want: s.want }) }]
  })
  const has = new Set(got.map((s) => s.keep))
  const lost = parts.filter((p) => KEPT.has(p.type) && !has.has(p.id)).map((p): Slot => ({ id: uid(), ...hold(d, p, was) }))
  const first = parts[0]?.type === 'h' && parts[0].level !== 3 ? [{ id: uid(), ...hold(d, parts[0], was) }] : []
  return { ...r, sections: r.sections.map((s) => (s.key === key ? { ...s, slots: withHeading(s, [...first, ...real, ...lost], parts), ...(conclusion && { conclusion }), ...(note && { note }) } : s)) }
}

// 使う、戻す ----------------------------------------------------------------

export const EDITIONS = 5
export const EDITIONS_MAX = 400_000
const edition = (a: Article, why: string): Edition => ({
  at: new Date().toISOString(), why, title: a.title, answer: a.answer, ...(a.hideCites && { hideCites: true }), ...(a.asked && { asked: a.asked }),
  parts: a.parts.map(({ versions: _, ...p }) => p),
})
/** 数と大きさに上限を設け、古いものから落とす。直前のものは、大きくても残す。 */
export function trimEditions(list: Edition[]): Edition[] {
  let total = 0
  return list.slice(0, EDITIONS).filter((e, i) => (total += JSON.stringify(e).length) <= EDITIONS_MAX || i === 0)
}

export function applyRecast(d: Inquiry, r: Recast): Inquiry {
  const a = d.article!
  const { article } = compose(a, r)
  return patchArticle(d, { ...article, applied: r.id, asked: r.asked, olds: trimEditions([edition(a, r.asked.at(-1)!), ...(a.olds ?? [])]) })
}
export function applyEdition(d: Inquiry, at: number): Inquiry {
  const a = d.article!
  const e = a.olds?.[at]
  if (!e) return d
  const versions = new Map(a.parts.map((p) => [p.id, p.versions]))
  return patchArticle(d, {
    title: e.title, answer: e.answer, hideCites: e.hideCites, asked: e.asked,
    parts: e.parts.map((p) => (versions.get(p.id) ? { ...p, versions: versions.get(p.id) } : p)),
    olds: trimEditions([edition(a, '前の版に戻す前'), ...a.olds!.filter((x) => x !== e)]),
  })
}

// 前と後の確かめ ---------------------------------------------------------------

const cut = (s: string, n = 36) => (s.length > n ? `${s.slice(0, n)}…` : s)
const flat = (s: string) => s.normalize('NFKC').replace(/\s+/g, '')
const all = (parts: Part[]) => parts.map(textOf).join('\n')

/** その材料を根拠にしていた、直前の一文 */
export function said(parts: Part[], id: string): string {
  for (const p of parts) {
    for (const runs of [p.text ?? [], ...(p.rows ?? []).map((r) => r.flat())]) {
      const i = runs.findIndex((r) => r.c?.includes(id))
      if (i < 0) continue
      const before = runs.slice(0, i).filter((r) => r.t).map((r) => r.t).join('')
      return before.split(/(?<=。)/).filter((s) => s.trim()).at(-1)?.trim() ?? ''
    }
  }
  return ''
}

/** 書き直しで変わってはいけないものを、プログラムで比べる。本人が確かめる所だけを、短い文で返す。 */
export function compare(d: Inquiry, old: Part[], next: Part[], more: { asked?: string[]; conclusion?: string; answer?: boolean } = {}): string[] {
  const out: string[] = []
  const [a, b] = [all(old), all(next)]
  const [ca, cb] = [new Set(old.flatMap(citesOf)), new Set(next.flatMap(citesOf))]
  for (const id of ca) if (!cb.has(id)) out.push(`根拠が外れました：「${cut(said(old, id) || d.cards[id]?.text || '消した材料')}」`)
  for (const id of cb) {
    const who = d.cards[id]?.who
    if (d.cards[id]?.kind === 'view' && who && ca.has(id) && a.includes(who) && !b.includes(who)) out.push(`誰の見解かが消えました：${who}`)
  }
  // 「3つに分けて」のような数え方は、数字の変化に入れない。
  const figures = (t: string) => new Set(digits(t.replace(/[0-9０-９]+つ/g, '')).map(Number))
  const [na, nb] = [figures(a), figures(b)]
  const cards = new Set([...digits([...cb].map((id) => d.cards[id]?.text ?? '').join(' ')), ...digits([...(more.asked ?? []), ...d.premises].join(' '))].map(Number))
  const added = [...nb].filter((n) => !na.has(n) && !cards.has(n))
  const gone = [...na].filter((n) => !nb.has(n))
  if (added.length) out.push(`前の文にも材料にもない数字：${added.slice(0, 8).join('、')}`)
  if (gone.length) out.push(`なくなった数字：${gone.slice(0, 8).join('、')}`)
  for (const q of old.filter((p) => p.type === 'quote')) if (!next.some((p) => p.type === 'quote' && flat(textOf(p)) === flat(textOf(q)))) out.push(`引用が外れました：「${cut(textOf(q))}」`)
  return out
}
export const handmade = (parts: Part[]) => parts.some((p) => !p.raw && p.type !== 'sources' && !isEmpty(p))

// 出典 -------------------------------------------------------------------

export interface SourceRow {
  key: string
  title: string
  site?: string
  url?: string
  /** 「3ページ」「app.ts 88行目」 */
  places: string[]
  addedAt?: string
  who: string[]
  numbers: number[]
  cards: string[]
}
export const base = (s: string) => s.split(/[\\/]/).filter(Boolean).at(-1) ?? s
/** このパソコンの中の場所は出さず、名前だけにする。 */
const safe = (t: string) => (/^(file:|~?[\\/]|[A-Za-z]:[\\/])/.test(t.trim()) ? base(t.trim()) : t.trim())
const web = (u?: string) => {
  try {
    const x = new URL(u ?? '')
    return /^https?:$/.test(x.protocol) ? x : undefined
  } catch {
    return undefined
  }
}
/** 同じページの中の位置を除く。 */
const bare = (u: string) => u.replace(/#.*$/, '')
const add = <T,>(l: T[], x: T | undefined) => x !== undefined && x !== '' && !l.includes(x) && l.push(x)

/** 記事で実際に使っている材料から、出典の一覧を作る。同じ資料はまとめる。AIには書かせない。 */
export function sourcesOf(d: Inquiry, a: Article | undefined = d.article): { rows: SourceRow[]; unread: { title: string; url: string }[]; without: Card[] } {
  const rows = new Map<string, SourceRow>()
  const unread = new Map<string, { title: string; url: string }>()
  const without: Card[] = []
  for (const [id, n] of numbers(a)) {
    const c = d.cards[id]
    if (!c) continue
    const s = c.source
    if (!s) {
      without.push(c)
      for (const r of c.refs ?? []) if (web(r.url) && !unread.has(bare(r.url))) unread.set(bare(web(r.url)!.href), { title: safe(r.title) || web(r.url)!.hostname, url: web(r.url)!.href })
      continue
    }
    const r = d.resources.find((x) => x.id === s.resourceId)
    const url = web(s.url ?? r?.url)
    const key = url ? bare(url.href) : r?.id ?? `${s.resourceId}:${safe(s.title)}`
    const row = rows.get(key) ?? {
      key, title: safe(r?.title ?? s.title) || url?.hostname || '名前のない資料', ...((r?.site || url) && { site: r?.site || url!.hostname }), ...(url && { url: url.href }),
      ...(r && { addedAt: r.addedAt }), places: [], who: [], numbers: [], cards: [],
    }
    add(row.places, s.file ? `${base(s.file)}${s.line ? ` ${s.line}行目` : ''}` : s.page ? `${s.page}ページ` : s.line ? `${s.line}行目` : undefined)
    add(row.who, c.who && c.who !== row.title && c.who !== row.site ? c.who : undefined)
    row.numbers.push(n)
    row.cards.push(id)
    rows.set(key, row)
  }
  // 自分で読んで使ったページは、確かめていない方には出さない。
  for (const r of rows.values()) if (r.url) unread.delete(bare(r.url))
  return { rows: [...rows.values()], unread: [...unread.values()], without }
}
export const hasSources = (a?: Article) => !!a?.parts.some((p) => p.type === 'sources')
export const addSources = (d: Inquiry, title = '出典'): Inquiry =>
  hasSources(d.article) ? d : patchArticle(d, { parts: [...d.article!.parts, { id: uid(), type: 'sources', text: words(title) }] })

/** 結論の文が、案の中に本当にあるか */
export const contains = (parts: Part[], text: string) => flat(parts.map((p) => plain(p.text as Run[])).join('')).includes(flat(text))
