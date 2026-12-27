import type { Body, FileChange, Inquiry, Seg, SegKind, ShelfItem, Source, Summary } from '../shared/types'
import { stepLine } from '../src/next'
import { artId, openSlot } from '../src/slots'
import { citesOf, isEmpty, textOf } from '../src/article'

/** 問いのファイル一つから、一覧と検索に要る分だけを取り出したもの。元のファイルが変わるまで使い回す。 */
export interface Digest {
  summary: Summary
  item?: ShelfItem
  segs: Seg[]
  /** 縮小版に使う図 */
  figure?: Pick<Body, 'html' | 'look'>
  /** 根拠にしているローカルのファイルの箇所 */
  files: { card: string; source: Source }[]
  /** 同じ問いの、ほかの記事 */
  more?: Digest[]
}

const KIND: Partial<Record<Body['type'], SegKind>> = { h: 'h', p: 'p', quote: 'quote', table: 'table', code: 'code', image: 'caption', figure: 'caption' }
const bare = (url: string) => url.replace(/#.*$/, '').replace(/\/$/, '')

export function digest(d: Inquiry): Digest {
  const now = one(d)
  const more = (d.others ?? []).map((s) => one(openSlot(d, s.id))).filter((x) => x.item)
  if (!more.length) return now
  // 開いている記事がまだ空でも、ほかに記事があれば、一覧で「記事あり」と分かるようにする。
  return { ...now, summary: { ...now.summary, article: now.summary.article ?? more[0].summary.article }, more }
}

function one(d: Inquiry): Digest {
  const summary: Summary = {
    id: d.id, title: d.title, questions: d.questions.map((q) => q.text), cards: Object.keys(d.cards).length, resources: d.resources.length, chapters: d.plan?.chapters.length ?? 0, updatedAt: d.updatedAt,
  }
  const next = stepLine(d)
  if (next) summary.next = next
  const a = d.article
  const parts = a?.parts.filter((p) => !p.draft && !isEmpty(p)) ?? []
  if (!a || (!parts.length && !a.answer.trim())) return { summary, segs: [], files: [] }

  const title = a.title.trim() || d.title
  summary.article = title
  const id = artId(d)
  const segs: Seg[] = [{ id, part: 'title', kind: 'title', text: title }]
  if (a.answer.trim()) segs.push({ id, part: 'answer', kind: 'answer', text: a.answer })
  let under: string | undefined
  for (const p of parts) {
    const kind = KIND[p.type]
    const text = textOf(p).trim()
    if (p.type === 'h') under = text
    if (kind && text) segs.push({ id, part: p.id, kind, text: text.slice(0, 4000), ...(under && p.type !== 'h' && { under }) })
  }

  const used = [...new Set(parts.flatMap(citesOf))].flatMap((id) => (d.cards[id]?.source ? [{ card: id, source: d.cards[id].source! }] : []))
  const res = new Map(d.resources.map((r) => [r.id, r]))
  const sources = new Map<string, string>()
  const files: Digest['files'] = []
  for (const { card, source } of used) {
    const r = res.get(source.resourceId)
    const local = source.file ?? r?.path
    const key = source.url ? bare(source.url) : r?.url ? bare(r.url) : r?.path ? `${r.path}\n${source.file ?? ''}` : source.resourceId
    if (key) sources.set(key, source.file?.split('/').at(-1) ?? r?.title ?? source.title)
    if (local && source.quote?.trim()) files.push({ card, source })
  }
  const pic = parts.find((p) => (p.type === 'figure' && p.html) || (p.type === 'image' && p.imageId))
  return {
    summary, segs, files,
    ...(pic?.type === 'figure' && { figure: { html: pic.html, look: pic.look } }),
    item: {
      id, title, answer: a.answer, checkedAt: a.checkedAt, updatedAt: d.updatedAt,
      todos: a.todos.filter((t) => !t.done).map((t) => t.text), sources: [...sources].slice(0, 40).map(([key, title]) => ({ key, title })),
      ...(!a.answer.trim() && { lead: segs.filter((s) => s.kind === 'h').slice(0, 4).map((s) => s.text).join('、') }),
      ...(files.length && { local: true as const }), ...(a.seen?.length && { seen: a.seen }),
      ...(pic && { thumb: pic.type === 'figure' ? { type: 'figure' as const, part: pic.id } : { type: 'image' as const, part: pic.id, imageId: pic.imageId! } }),
    },
  }
}

// 根拠のファイルの変化 ----------------------------------------------------------

/** 空白と改行の違いは、変わったことに数えない。 */
const flat = (s: string) => s.replace(/[\s\u200b]+/g, ' ').trim()
const pairs = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)))
const alike = (a: Set<string>, b: Set<string>) => (a.size + b.size ? (2 * [...a].filter((x) => b.has(x)).length) / (a.size + b.size) : 0)

/** 切り出した箇所が、今のファイルのどこかに残っていれば変わっていない。残っていなければ、一番近い箇所を返す。 */
export function diffQuote(text: string, quote: string, line?: number): { same: true } | { same: false; now?: string } {
  const q = flat(quote)
  if (!q || flat(text).includes(q)) return { same: true }
  const lines = text.split('\n')
  const n = Math.max(1, quote.trim().split('\n').length)
  const want = pairs(q.slice(0, 600))
  let best = { score: 0.35, at: -1 }
  for (let i = 0; i < Math.min(lines.length, 20_000); i++) {
    const w = flat(lines.slice(i, i + n).join('\n')).slice(0, 600)
    if (!w) continue
    // 同じくらい似ていれば、元の行に近い方を選ぶ。
    const score = alike(want, pairs(w)) - (line ? Math.min(0.05, Math.abs(i + 1 - line) / 100_000) : 0)
    if (score > best.score) best = { score, at: i }
  }
  return { same: false, ...(best.at >= 0 && { now: lines.slice(best.at, best.at + n).join('\n').trim() }) }
}

const hash = (s: string) => {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i)
  return (h >>> 0).toString(36)
}

/** 変わった箇所の中身ごとに違う印を付ける。同じ変化は二度知らせず、また変わったら知らせる。 */
export async function checkFiles(
  list: Digest['files'], where: (s: Source) => Promise<string>, io: { mark: (root: string, file?: string) => Promise<string | undefined>; read: (root: string, file?: string) => Promise<string> },
  known: Map<string, FileChange | null>,
): Promise<FileChange[]> {
  const texts = new Map<string, Promise<string>>()
  const out: FileChange[] = []
  for (const { card, source } of list) {
    const name = source.file ?? source.title
    const say = (state: FileChange['state'], now?: string): FileChange => ({ key: `${card}:${state}:${hash(now ?? '')}`, state, file: name, card, was: source.quote!.trim().slice(0, 600), ...(now && { now: now.slice(0, 600) }) })
    try {
      const root = await where(source)
      const mark = await io.mark(root, source.file)
      if (!mark) { out.push(say('gone')); continue }
      const id = `${root}\n${source.file ?? ''}\n${mark}\n${card}\n${hash(source.quote!)}`
      if (!known.has(id)) {
        const at = `${root}\n${source.file ?? ''}`
        if (!texts.has(at)) texts.set(at, io.read(root, source.file))
        const got = diffQuote(await texts.get(at)!, source.quote!, source.line)
        known.set(id, got.same ? null : say('changed', got.now))
      }
      const had = known.get(id)
      if (had) out.push(had)
    } catch {
      out.push(say('unreadable'))
    }
  }
  return out
}
