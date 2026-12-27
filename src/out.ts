/** 書き出し用の記事の計算。元の記事には触れず、画面にも頼らない。 */
import type { Body, Dest, Inquiry, Out, OutEdit, Post, Run } from '../shared/types'
import { bodyOf, isEmpty, norm, plain, safeHref, slice, textOf } from './article'
import { uid } from './model'
import { sourcesOf, stamp, type SourceRow } from './recast'
import { digits, figureText } from './safehtml'
import { fits } from './xcount'

export const DESTS: Dest[] = ['html', 'md', 'note', 'x']
export const DEST_NAME: Record<Dest, string> = { html: 'HTML', md: 'Markdown', note: 'note', x: 'X' }
/** ほかの人が読む先 */
export const open = (d: Dest) => d === 'note' || d === 'x'

export const TITLE = 'title'
export const ANSWER = 'answer'
export const srcKey = (row: { key: string }) => `src:${stamp(row.key)}`

export interface OutBlock {
  key: string
  body: Body
  was: Body
  edited: boolean
  /** 手直しした後に、元の記事が変わった */
  stale: boolean
  off: boolean
}
export interface OutRow extends SourceRow {
  id: string
  /** 出典の番号。文中の番号も、これに合わせる。 */
  no: number
  off: boolean
  edited: boolean
}
export interface Line { key: string; text: string; was: string; edited: boolean; stale: boolean }
export interface View {
  dest: Dest
  title: Line
  answer: Line
  /** 外したものも含む。書き出すのはliveだけ。 */
  blocks: OutBlock[]
  live: OutBlock[]
  rows: OutRow[]
  heading: string
  /** 材料のidから、出典の番号へ */
  no: Map<string, number>
  quiet: boolean
}

export const outOf = (d: Inquiry, dest: Dest): Out => d.outs?.[dest] ?? { edits: {} }
export const withOut = (d: Inquiry, dest: Dest, patch: Partial<Out>): Inquiry => ({ ...d, outs: { ...d.outs, [dest]: { ...outOf(d, dest), ...patch } } })

const signBody = (b: Body) => stamp(JSON.stringify(bodyOf(b)))
/** 今の元の中身の控え */
export function signOf(d: Inquiry, key: string): string {
  const a = d.article!
  if (key === TITLE) return stamp(a.title)
  if (key === ANSWER) return stamp(a.answer)
  const p = a.parts.find((x) => x.id === key)
  if (p) return signBody(p)
  const row = sourcesOf(d).rows.find((r) => srcKey(r) === key)
  return row ? stamp(row.title) : ''
}

/** 書き出す先での中身。手直しを重ね、アプリの中だけの印を落とす。 */
export function viewOf(d: Inquiry, dest: Dest): View {
  const a = d.article!
  const { edits } = outOf(d, dest)
  const line = (key: string, was: string): Line => {
    const e = edits[key]
    return { key, was, text: e?.text ?? was, edited: e?.text !== undefined, stale: !!e && e.was !== stamp(was) }
  }
  const blocks = a.parts.filter((p) => !p.draft && p.type !== 'sources' && !isEmpty(p)).map((p): OutBlock => {
    const e = edits[p.id]
    const was = bodyOf(p)
    return { key: p.id, was, body: clean(e?.body ?? was), edited: !!e?.body, stale: !!e && e.was !== signBody(p), off: !!e?.off }
  })
  const live = blocks.filter((b) => !b.off && !isEmpty(b.body))
  const got = sourcesOf(d, { ...a, parts: live.map((b) => ({ ...b.body, id: b.key })) })
  let n = 0
  const rows = got.rows.map((r): OutRow => {
    const id = srcKey(r)
    const e = edits[id]
    return { ...r, id, title: e?.text ?? r.title, no: e?.off ? 0 : ++n, off: !!e?.off, edited: e?.text !== undefined }
  })
  const no = new Map(rows.filter((r) => !r.off).flatMap((r) => r.cards.map((c) => [c, r.no] as const)))
  const heading = plain(a.parts.find((p) => p.type === 'sources')?.text) || '出典'
  return { dest, title: line(TITLE, a.title || d.title), answer: line(ANSWER, a.answer), blocks, live, rows, heading, no, quiet: !!a.hideCites }
}
/** 一般論の印は、アプリの中だけのもの。 */
const bare = (runs: Run[]) => norm(runs.map((r) => (r.g ? { ...r, g: undefined } : r)))
const clean = (b: Body): Body => ({ ...b, ...(b.text && { text: bare(b.text) }), ...(b.rows && { rows: b.rows.map((r) => r.map(bare)) }) })

/** 文中に出す番号。出典の一覧にないものは出さない。 */
export const nums = (v: View, ids: string[] = []) => (v.quiet ? [] : [...new Set(ids.flatMap((id) => v.no.get(id) ?? []))].sort((a, b) => a - b))
export const liveRows = (v: View) => v.rows.filter((r) => !r.off)
/** ローカルのファイルの場所は、外に出す先では落とす。 */
export const aboutRow = (v: View, r: OutRow) =>
  [r.site !== r.title && r.site, ...r.who, ...r.places.filter((p) => !open(v.dest) || r.url || /ページ$/.test(p)), r.url && r.addedAt && `${new Date(r.addedAt).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' })}に確認`].filter((x): x is string => !!x)

// 手直し -----------------------------------------------------------------

/** 元の中身に戻った手直しは、なかったことにする。 */
export function edit(d: Inquiry, dest: Dest, key: string, patch: Partial<OutEdit>): Inquiry {
  const out = outOf(d, dest)
  const now: OutEdit = { ...out.edits[key], was: signOf(d, key), ...patch }
  const p = d.article!.parts.find((x) => x.id === key)
  if (now.body && p && signBody(clean(bodyOf(now.body))) === signBody(clean(bodyOf(p)))) delete now.body
  if (now.text !== undefined && stamp(now.text) === signOf(d, key)) delete now.text
  if (!now.off) delete now.off
  const { [key]: _, ...rest } = out.edits
  return withOut(d, dest, { edits: now.body || now.text !== undefined || now.off ? { ...rest, [key]: now } : rest })
}
export const revert = (d: Inquiry, dest: Dest, key: string): Inquiry => {
  const { [key]: _, ...edits } = outOf(d, dest).edits
  return withOut(d, dest, { edits })
}
/** 元の記事が変わったのを見た上で、手直しを使い続ける。 */
export const keepEdit = (d: Inquiry, dest: Dest, key: string) => edit(d, dest, key, {})

const HOLE = '\uFFFC'
/** 番号の所を1文字の穴にした文。位置が、文の一続きの数え方と揃う。 */
export const flat = (runs: Run[] = []) => runs.map((r) => (r.c ? HOLE : r.t)).join('')
export function swapRuns(runs: Run[], find: string, to: string): Run[] {
  if (!find) return runs
  let out = norm(runs)
  let from = 0
  for (;;) {
    const at = flat(out).indexOf(find, from)
    if (at < 0) return out
    const first = slice(out, at, at + 1)[0] ?? {}
    out = norm([...slice(out, 0, at), { ...first, t: to }, ...slice(out, at + find.length)])
    from = at + to.length
  }
}
/** 図は、文字の所と読み上げ用の説明だけを替える。タグや見た目の指定には触れない。 */
function swapHtml(html: string, find: string, to: string): string {
  const doc = document.implementation.createHTMLDocument('')
  doc.body.innerHTML = html
  const walk = (n: Node) => n.childNodes.forEach((c) => {
    if (c.nodeType === 3 && (c.parentNode as Element).localName !== 'style') c.nodeValue = c.nodeValue!.replaceAll(find, to)
    else walk(c)
  })
  walk(doc.body)
  doc.body.querySelectorAll('[aria-label]').forEach((e) => e.setAttribute('aria-label', e.getAttribute('aria-label')!.replaceAll(find, to)))
  return doc.body.innerHTML
}
export const swapBody = (b: Body, find: string, to: string): Body => ({
  ...b,
  ...(b.text && { text: swapRuns(b.text, find, to) }),
  ...(b.rows && { rows: b.rows.map((r) => r.map((c) => swapRuns(c, find, to))) }),
  ...(b.code !== undefined && { code: b.code.replaceAll(find, to) }),
  ...(b.html !== undefined && { html: swapHtml(b.html, find, to) }),
})
/** 書き出し用の中だけで、言葉を言い換える。投稿の文も一緒に直す。 */
export function rephrase(d: Inquiry, dest: Dest, keys: string[], finds: string[], to: string): Inquiry {
  let next = d
  for (const key of keys) {
    const v = viewOf(next, dest)
    const swap = (t: string) => finds.reduce((s, f) => (f ? s.replaceAll(f, to) : s), t)
    if (key.startsWith(POST)) {
      next = withOut(next, dest, { posts: outOf(next, dest).posts?.map((p) => (POST + p.id === key ? { ...p, text: swap(p.text) } : p)) })
      continue
    }
    if (key === TITLE || key === ANSWER) next = edit(next, dest, key, { text: swap(key === TITLE ? v.title.text : v.answer.text) })
    else if (key.startsWith('src:')) next = edit(next, dest, key, { text: swap(v.rows.find((r) => r.id === key)?.title ?? '') })
    else {
      const b = v.blocks.find((x) => x.key === key)
      if (b) next = edit(next, dest, key, { body: finds.reduce((s, f) => swapBody(s, f, to), b.body) })
    }
  }
  return next
}

// 画像にするもの ------------------------------------------------------------

/** その先では画像にするブロック */
export function pictured(dest: Dest, b: Body): boolean {
  if (b.type === 'image' || b.type === 'figure') return true
  if (b.type === 'table') return dest === 'note' || dest === 'x'
  return b.type === 'code' && dest === 'x'
}
const cut = (s: string, n: number) => ([...s].length > n ? `${[...s].slice(0, n - 1).join('')}…` : s)
/** 画像の代わりに読まれる説明。中身から作るので、点検した文と同じ言葉になる。 */
export function altOf(b: Body): string {
  const said = plain(b.text).trim()
  if (said) return cut(said, 120)
  if (b.type === 'figure') return cut(`図：${figureText(b.html ?? '')}`, 120)
  if (b.type === 'table') return cut(`表：${(b.rows?.[0] ?? []).map(plain).filter(Boolean).join('、')}`, 120)
  return b.type === 'code' ? 'コード' : '写真'
}

// 文字だけにする ------------------------------------------------------------

/** 点検とAIに見せる文。図の中の字と、読み上げ用の説明も入れる。 */
export function readable(b: Body): string {
  if (b.type === 'figure') return [plain(b.text), figureText(b.html ?? ''), ...[...(b.html ?? '').matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1])].filter(Boolean).join('\n')
  return textOf(b)
}
export const NAME: Record<string, string> = { p: '文章', h: '見出し', table: '表', image: '写真', figure: '図', code: 'コード', quote: '引用', title: '題名', answer: '今の答え', src: '出典', post: '投稿' }
export const POST = 'post:'
/** 外に出る文字のすべて。Xの続ける投稿では、投稿の文と、付ける画像だけが出る。 */
export function outgoing(d: Inquiry, v: View): { key: string; type: string; text: string }[] {
  const out = outOf(d, v.dest)
  const rows = liveRows(v).map((r) => ({ key: r.id, type: 'src', text: [r.title, ...aboutRow(v, r)].join('　') }))
  if (v.dest === 'x' && out.form !== 'long' && out.posts) {
    const used = new Set(out.posts.flatMap((p) => p.images.map((i) => i.split('#')[0])))
    return [...out.posts.map((p) => ({ key: POST + p.id, type: 'post', text: p.text })), ...v.live.filter((b) => used.has(b.key)).map((b) => ({ key: b.key, type: b.body.type, text: readable(b.body) }))]
  }
  return [
    { key: TITLE, type: 'title', text: v.title.text }, ...(v.answer.text.trim() ? [{ key: ANSWER, type: 'answer', text: v.answer.text }] : []),
    ...v.live.map((b) => ({ key: b.key, type: b.body.type, text: readable(b.body) })), ...rows,
  ]
}
export const signOut = (d: Inquiry, v: View) => stamp(JSON.stringify(outgoing(d, v)))

// Xに続ける投稿 --------------------------------------------------------------

export const IMAGES = 4
const spoken = (runs: Run[] = []) => runs.map((r) => (safeHref(r.a) && r.t && !r.t.includes(r.a!) ? `${r.t}（${r.a}）` : r.t ?? '')).join('')
const sentences = (t: string) => t.split(/(?<=[。！？!?\n])/).filter((s) => s.trim())
/** 一文でも入らない時は、読点か、文字の切れ目で分ける。 */
function chop(t: string): string[] {
  if (fits(t)) return [t]
  const bits = t.split(/(?<=[、，,])/)
  const units = bits.length > 1 && bits.every(fits) ? bits : [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(t)].map((s) => s.segment)
  const out: string[] = []
  for (const u of units) {
    if (out.length && fits(out.at(-1)! + u)) out[out.length - 1] += u
    else out.push(u)
  }
  return out
}
const glue = (a: string, b: string, gap: string) => (a ? `${a}${gap}${b}` : b)

/** 段落の切れ目を大切にしながら、280に収まる投稿に分ける。文は変えない。 */
export function cutPosts(d: Inquiry, v: View, pics: (key: string) => number = () => 1): Post[] {
  const posts: Post[] = []
  let now: Post | undefined
  const fresh = (): Post => {
    const p: Post = { id: uid(), text: '', images: [], from: {} }
    posts.push(p)
    now = p
    return p
  }
  const put = (key: string, text: string, gap = '\n\n') => {
    sentences(text).flatMap(chop).forEach((s, i) => {
      const t = s.replace(/\n+$/, '')
      if (!now || (now.text && !fits(glue(now.text, t, i ? '' : gap)))) fresh()
      now!.text = glue(now!.text, t, now!.text ? (i && now!.from[key] ? '' : gap) : '')
      now!.from[key] = signOf(d, key)
    })
  }
  put(TITLE, v.title.text)
  if (v.answer.text.trim()) put(ANSWER, v.answer.text)
  now = undefined
  for (const { key, body } of v.live) {
    if (body.type === 'h') {
      now = undefined
      put(key, plain(body.text))
    } else if (pictured('x', body)) {
      const list = Array.from({ length: pics(key) }, (_, i) => `${key}#${i}`)
      const said = plain(body.text).trim()
      const had = now as Post | undefined
      const to = had && had.images.length + list.length <= IMAGES ? had : fresh()
      if (said && !to.text) put(key, said)
      to.images.push(...list.slice(0, IMAGES))
      to.from[key] = signOf(d, key)
    } else put(key, body.type === 'quote' ? `「${spoken(body.text).trim().replace(/^「|」$/g, '')}」` : spoken(body.text), '\n')
  }
  const rows = liveRows(v)
  if (rows.length) {
    now = undefined
    put('sources', v.heading)
    for (const r of rows) {
      const t = `・${r.title}${r.url ? `\n${r.url}` : ''}`
      if (!fits(glue(now!.text, t, '\n'))) fresh()
      now!.text = glue(now!.text, t, now!.text ? '\n' : '')
      now!.from.sources = ''
    }
  }
  // 題名だけ、見出しだけの投稿は、次と合わせられる時は合わせる。
  return posts.filter((p) => p.text.trim() || p.images.length).reduce<Post[]>((out, p) => {
    const last = out.at(-1)
    const lone = last && Object.keys(last.from).length === 1 && v.blocks.some((b) => b.key in last.from && b.body.type === 'h')
    if (lone && fits(glue(last.text, p.text, '\n')) && last.images.length + p.images.length <= IMAGES) out[out.length - 1] = { ...last, text: glue(last.text, p.text, '\n'), images: [...last.images, ...p.images], from: { ...last.from, ...p.from } }
    else out.push(p)
    return out
  }, [])
}

export const setPosts = (d: Inquiry, posts: Post[] | undefined): Inquiry => {
  const { posts: _, ...rest } = outOf(d, 'x')
  return { ...d, outs: { ...d.outs, x: { ...rest, ...(posts && { posts }) } } }
}
export function splitPost(posts: Post[], id: string, at: number): [Post[], string] {
  const i = posts.findIndex((p) => p.id === id)
  const p = posts[i]
  const next: Post = { id: uid(), text: p.text.slice(at).replace(/^\s+/, ''), images: [], from: p.from }
  return [[...posts.slice(0, i), { ...p, text: p.text.slice(0, at).trimEnd() }, next, ...posts.slice(i + 1)], next.id]
}
/** 前の投稿とつなぐ。画像が4枚を超える時は、つながない。 */
export function joinPost(posts: Post[], id: string): [Post[], string, number] | undefined {
  const i = posts.findIndex((p) => p.id === id)
  const [a, b] = [posts[i - 1], posts[i]]
  if (!a || !b || a.images.length + b.images.length > IMAGES) return undefined
  const gap = a.text && b.text ? '\n' : ''
  return [[...posts.slice(0, i - 1), { ...a, text: a.text + gap + b.text, images: [...a.images, ...b.images], from: { ...b.from, ...a.from } }, ...posts.slice(i + 1)], a.id, a.text.length + gap.length]
}
export function movePost(posts: Post[], id: string, to: number): Post[] {
  const i = posts.findIndex((p) => p.id === id)
  if (i < 0 || to < 0 || to >= posts.length || to === i) return posts
  const rest = posts.filter((p) => p.id !== id)
  return [...rest.slice(0, to), posts[i], ...rest.slice(to)]
}

/** 断定を避けている言い方。分けた時に落ちていないかを見る。 */
const SOFT = /かもしれ|可能性|とみられ|と見られ|とみて|思われ|考えられ|と考え(?!られ)|だろう|でしょう|らしい|ようだ|おそらく|推定|推測|見込み|目安|ほど|およそ|約(?=\s*[\d０-９一二三四五六七八九十])|くらい|ぐらい|程度|傾向|やすい|によると|によれば|としている|と主張|まだ|分かっていない|わかっていない|確かめていない/g
export function checkPost(d: Inquiry, v: View, p: Post): string[] {
  const src = Object.keys(p.from).map((k) => (k === TITLE ? v.title.text : k === ANSWER ? v.answer.text : v.live.filter((b) => b.key === k).map((b) => readable(b.body)).join(''))).join('\n')
  const out: string[] = []
  if (!fits(p.text)) out.push('長すぎて、このままでは投稿できません')
  if (Object.keys(p.from).includes('sources')) return out
  const known = new Set(digits(src).map(Number))
  const odd = [...new Set(digits(p.text.replace(/https?:\S+/g, '')))].filter((n) => !known.has(Number(n)))
  if (Object.keys(p.from).length && odd.length) out.push(`元の文にない数字：${odd.join('、')}`)
  return out
}
/** 投稿の全体で、記事にあった断りの言葉が減っていないか */
export function lostSoft(v: View, posts: Post[]): string[] {
  const count = (t: string) => new Set(t.match(SOFT) ?? [])
  const has = count(posts.map((p) => p.text).join('\n'))
  const whole: Record<string, string> = { かもしれ: 'かもしれない', とみられ: 'とみられる', と見られ: 'と見られる', 思われ: '思われる', 考えられ: '考えられる', と考え: 'と考える' }
  return [...count([v.answer.text, ...v.live.filter((b) => b.body.type === 'p').map((b) => textOf(b.body))].join('\n'))].filter((w) => !has.has(w)).map((w) => whole[w] ?? w)
}
/** 投稿を作った後に、元の記事が変わったもの */
export const stalePost = (d: Inquiry, p: Post) => Object.entries(p.from).some(([k, s]) => s && signOf(d, k) !== s)

// 名前 -------------------------------------------------------------------

/** 題名から、どのパソコンでも使えるファイル名を作る。 */
export function fileName(title: string): string {
  // eslint-disable-next-line no-control-regex
  let t = title.normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/[\\/:*?"<>|#%]+/g, ' ').replace(/\s+/g, ' ').trim()
  t = [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(t)].map((s) => s.segment).slice(0, 60).join('').replace(/^[.\s]+|[.\s]+$/g, '')
  return !t || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(t) ? `記事${t ? ` ${t}` : ''}` : t
}
