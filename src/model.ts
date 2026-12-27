import { INBOX, type Canvas, type Card, type Chapter, type Inquiry, type Outline, type Plan, type Resource } from '../shared/types'
import { inScope } from './tabledesk'

/** 机の中身を変える関数。すべて新しい値を返すので、前の値をそのまま取り消しに使える。 */

export const uid = () => crypto.randomUUID()

export const order = (d: Inquiry) => [...d.questions.map((q) => q.id), INBOX]

export function columnOf(d: Inquiry, cardId: string): string | undefined {
  return order(d).find((c) => d.columns[c]?.includes(cardId))
}

export function addCards(d: Inquiry, cards: Omit<Card, 'id' | 'createdAt'>[], col = INBOX, index?: number): [Inquiry, string[]] {
  const target = d.columns[col] ? col : INBOX
  const made: Card[] = cards.map((c) => ({ ...c, id: uid(), createdAt: new Date().toISOString() }))
  const ids = made.map((c) => c.id)
  const list = [...d.columns[target]]
  list.splice(index ?? list.length, 0, ...ids)
  return [
    { ...d, cards: { ...d.cards, ...Object.fromEntries(made.map((c) => [c.id, c])) }, columns: { ...d.columns, [target]: list } },
    ids,
  ]
}

/** indexは、動かす材料を抜いた後の並びでの位置。 */
export function moveCards(d: Inquiry, ids: string[], col: string, index?: number): Inquiry {
  if (!d.columns[col]) return d
  const set = new Set(ids)
  const columns = Object.fromEntries(Object.entries(d.columns).map(([k, v]) => [k, v.filter((id) => !set.has(id))]))
  const list = columns[col]
  list.splice(index ?? list.length, 0, ...ids)
  return { ...d, columns }
}

export function removeCards(d: Inquiry, ids: string[]): Inquiry {
  const set = new Set(ids)
  return {
    ...d,
    ...(d.links?.some((l) => set.has(l.a) || set.has(l.b)) && { links: d.links.filter((l) => !set.has(l.a) && !set.has(l.b)) }),
    ...(d.boards && { boards: Object.fromEntries(Object.entries(d.boards).map(([k, b]) => [k, dropFrom(b, set)])) }),
    cards: Object.fromEntries(Object.entries(d.cards).filter(([k]) => !set.has(k))),
    columns: Object.fromEntries(Object.entries(d.columns).map(([k, v]) => [k, v.filter((id) => !set.has(id))])),
    ...(d.plan && { plan: { ...d.plan, chapters: d.plan.chapters.map((c) => ({ ...c, cards: c.cards.filter((id) => !set.has(id)) })) } }),
  }
}

/** 板から材料を外す。何も変わらない板は、そのまま返す。 */
export function dropFrom(b: Canvas, ids: Set<string>): Canvas {
  if (![...ids].some((id) => b.pos[id] || b.guests?.includes(id))) return b
  return { ...b, pos: Object.fromEntries(Object.entries(b.pos).filter(([k]) => !ids.has(k))), ...(b.guests && { guests: b.guests.filter((id) => !ids.has(id)) }) }
}

export function updateCard(d: Inquiry, id: string, patch: Partial<Card>): Inquiry {
  return { ...d, cards: { ...d.cards, [id]: { ...d.cards[id], ...patch } } }
}

export function addQuestion(d: Inquiry, text: string): [Inquiry, string] {
  const id = uid()
  return [{ ...d, questions: [...d.questions, { id, text }], columns: { ...d.columns, [id]: [] } }, id]
}

/** 問いを消しても材料は失わず、未整理に戻す。 */
export function removeQuestion(d: Inquiry, id: string): Inquiry {
  const { [id]: orphans = [], ...columns } = d.columns
  const { [id]: _, ...boards } = d.boards ?? {}
  return { ...d, ...(d.boards && { boards }), questions: d.questions.filter((q) => q.id !== id), columns: { ...columns, [INBOX]: [...columns[INBOX], ...orphans] } }
}

export function moveQuestion(d: Inquiry, id: string, to: number): Inquiry {
  const from = d.questions.findIndex((q) => q.id === id)
  if (from < 0 || to < 0 || to >= d.questions.length) return d
  const questions = [...d.questions]
  questions.splice(to, 0, ...questions.splice(from, 1))
  return { ...d, questions }
}

export function addResource(d: Inquiry, r: Resource): Inquiry {
  return { ...d, resources: [...d.resources, r] }
}

/** 切り出した材料に出る資料の題名も、一緒に変える。 */
export function renameResource(d: Inquiry, id: string, title: string): Inquiry {
  const t = title.trim()
  const r = d.resources.find((x) => x.id === id)
  if (!r || !t || t === r.title) return d
  return {
    ...d,
    resources: d.resources.map((x) => (x.id === id ? { ...x, title: t } : x)),
    cards: Object.fromEntries(Object.entries(d.cards).map(([k, c]) => [k, c.source?.resourceId === id ? { ...c, source: { ...c.source, title: t } } : c])),
  }
}

export type Dir = 'up' | 'down' | 'left' | 'right'

/** 未整理は問いの列の下に横へ並ぶ。矢印キーは、見た目の位置のとおりに動く。 */
export function neighbor(d: Inquiry, id: string | null, dir: Dir): string | undefined {
  const cols = d.questions.map((q) => q.id)
  const inbox = d.columns[INBOX]
  if (!id || !d.cards[id]) return cols.map((c) => d.columns[c][0]).find(Boolean) ?? inbox[0]
  const col = columnOf(d, id)!
  const list = d.columns[col]
  const i = list.indexOf(id)
  if (col === INBOX) {
    if (dir === 'left') return list[i - 1]
    if (dir === 'right') return list[i + 1]
    if (dir === 'up') return cols.map((c) => d.columns[c].at(-1)).find(Boolean)
    return undefined
  }
  if (dir === 'up') return list[i - 1]
  if (dir === 'down') return list[i + 1] ?? inbox[0]
  const step = dir === 'left' ? -1 : 1
  for (let c = cols.indexOf(col) + step; c >= 0 && c < cols.length; c += step) {
    const next = d.columns[cols[c]]
    if (next.length) return next[Math.min(i, next.length - 1)]
  }
  return undefined
}

export function nudge(d: Inquiry, id: string, dir: Dir): Inquiry {
  const cols = d.questions.map((q) => q.id)
  const col = columnOf(d, id)
  if (!col) return d
  const i = d.columns[col].indexOf(id)
  const last = d.columns[col].length - 1
  if (col === INBOX) {
    if (dir === 'left') return i > 0 ? moveCards(d, [id], col, i - 1) : d
    if (dir === 'right') return i < last ? moveCards(d, [id], col, i + 1) : d
    if (dir === 'up' && cols.length) return moveCards(d, [id], cols[0])
    return d
  }
  if (dir === 'up') return i > 0 ? moveCards(d, [id], col, i - 1) : d
  if (dir === 'down') return i < last ? moveCards(d, [id], col, i + 1) : moveCards(d, [id], INBOX, 0)
  const to = cols[cols.indexOf(col) + (dir === 'left' ? -1 : 1)]
  return to ? moveCards(d, [id], to, Math.min(i, d.columns[to].length)) : d
}

// 組み立てる -------------------------------------------------------------
// 章は机の並びとは別に持つので、ここで動かしても机は変わらない。

/** どの章にも入っていない材料の置き場。並びは机の順なので、保存しない。 */
export const UNUSED = 'unused'
/** 結論の欄も、材料と同じように矢印キーで止まる場所にする。 */
export const conclusionKey = (chapterId: string) => `c:${chapterId}`
export const chapterOfKey = (key: string | null) => (key?.startsWith('c:') ? key.slice(2) : undefined)

const chaptersOf = (d: Inquiry) => d.plan?.chapters ?? []
const withChapters = (d: Inquiry, chapters: Chapter[]): Inquiry => ({ ...d, plan: { ...d.plan, chapters } })

/** 章と「まだ使っていない」を、机の列と同じ形にする。 */
export function planColumns(d: Inquiry): Record<string, string[]> {
  const chapters = chaptersOf(d).map((c) => [c.id, c.cards.filter((id) => d.cards[id])] as const)
  const used = new Set(chapters.flatMap(([, ids]) => ids))
  return { ...Object.fromEntries(chapters), [UNUSED]: order(d).flatMap((c) => d.columns[c] ?? []).filter((id) => !used.has(id) && inScope(d, id)) }
}

/** 今の問いの並びを、そのまま章にする。 */
export function planFromQuestions(d: Inquiry): Inquiry {
  return { ...d, plan: { chapters: d.questions.map((q) => ({ id: uid(), title: q.text, cards: [...(d.columns[q.id] ?? [])], conclusion: q.answer?.trim() ?? '', from: q.id })) } }
}

/** indexは、動かす材料を抜いた後の並びでの位置。 */
export function moveToChapter(d: Inquiry, ids: string[], to: string, index?: number): Inquiry {
  const set = new Set(ids)
  if (to !== UNUSED && !chaptersOf(d).some((c) => c.id === to)) return d
  return withChapters(d, chaptersOf(d).map((c) => {
    const cards = c.cards.filter((id) => !set.has(id))
    if (c.id === to) cards.splice(index ?? cards.length, 0, ...ids)
    return { ...c, cards }
  }))
}

export function addChapter(d: Inquiry, title = ''): [Inquiry, string] {
  const id = uid()
  return [withChapters(d, [...chaptersOf(d), { id, title, cards: [], conclusion: '' }]), id]
}

export function updateChapter(d: Inquiry, id: string, patch: Partial<Pick<Chapter, 'title' | 'conclusion'>>): Inquiry {
  return withChapters(d, chaptersOf(d).map((c) => (c.id === id ? { ...c, ...patch } : c)))
}

/** 章を消しても、材料は「まだ使っていない」に戻る。 */
export function removeChapter(d: Inquiry, id: string): Inquiry {
  return withChapters(d, chaptersOf(d).filter((c) => c.id !== id))
}

export function moveChapter(d: Inquiry, id: string, to: number): Inquiry {
  const from = chaptersOf(d).findIndex((c) => c.id === id)
  if (from < 0 || to < 0 || to >= chaptersOf(d).length || from === to) return d
  const chapters = [...chaptersOf(d)]
  chapters.splice(to, 0, ...chapters.splice(from, 1))
  return withChapters(d, chapters)
}

/**
 * 筋を選んで章立てを作り直す。書いた結論は、題名が同じか、材料の半分以上が重なる章へ引き継ぐ。
 * 合う章がない結論は、別の題名の下に入れて意味を変えてしまわないよう、元の章ごと最後に残す。
 */
export function applyOutline(d: Inquiry, o: Outline): Inquiry {
  const used = new Set<string>()
  const next: Chapter[] = o.chapters.map((c) => ({
    id: uid(), title: c.title, conclusion: '',
    cards: c.cards.filter((id) => d.cards[id] && !used.has(id) && used.add(id)),
  }))
  const taken = new Set<Chapter>()
  const kept: Chapter[] = []
  const written = chaptersOf(d).filter((c) => c.conclusion.trim())
  const same = (a: Chapter, b: Chapter) => {
    if (a.title === b.title) return 2
    const both = a.cards.filter((id) => b.cards.includes(id)).length
    return both / (new Set([...a.cards, ...b.cards]).size || 1)
  }
  for (const old of written) {
    const best = next.filter((c) => !taken.has(c)).sort((a, b) => same(old, b) - same(old, a))[0]
    if (best && same(old, best) >= 0.5) {
      taken.add(best)
      best.id = old.id
      best.conclusion = old.conclusion
      if (old.from) best.from = old.from
    } else kept.push({ ...old, cards: old.cards.filter((id) => d.cards[id] && !used.has(id)) })
  }
  const plan: Plan = { chapters: [...next, ...kept], outline: o.id, ...(d.plan?.scope && { scope: d.plan.scope }) }
  return { ...d, plan }
}

/** 左に「まだ使っていない」、右に章が縦に並ぶ。矢印キーは、見た目の位置のとおりに動く。 */
export function planNeighbor(d: Inquiry, key: string | null, dir: Dir): string | undefined {
  const cols = planColumns(d)
  const unused = cols[UNUSED]
  const seq = chaptersOf(d).flatMap((c) => [...cols[c.id], conclusionKey(c.id)])
  const i = key ? unused.indexOf(key) : -1
  if (i >= 0) return dir === 'up' ? unused[i - 1] : dir === 'down' ? unused[i + 1] : dir === 'right' ? seq[0] : undefined
  const j = key ? seq.indexOf(key) : -1
  if (j < 0) return seq[0] ?? unused[0]
  return dir === 'up' ? seq[j - 1] : dir === 'down' ? seq[j + 1] : dir === 'left' ? unused[0] : undefined
}

/** 結論の欄にいる時は章ごと動かす。材料は、章の端まで来たら隣の章へ渡す。 */
export function planNudge(d: Inquiry, key: string, dir: Dir): Inquiry {
  const chapters = chaptersOf(d)
  const own = chapterOfKey(key)
  const step = dir === 'up' ? -1 : dir === 'down' ? 1 : 0
  if (own) return step ? moveChapter(d, own, chapters.findIndex((c) => c.id === own) + step) : d
  const cols = planColumns(d)
  const at = chapters.findIndex((c) => cols[c.id].includes(key))
  if (at < 0) return dir === 'right' && chapters.length ? moveToChapter(d, [key], chapters[0].id) : d
  if (dir === 'left') return moveToChapter(d, [key], UNUSED)
  if (!step) return d
  const i = cols[chapters[at].id].indexOf(key) + step
  if (i >= 0 && i < cols[chapters[at].id].length) return moveToChapter(d, [key], chapters[at].id, i)
  const next = chapters[at + step]
  return next ? moveToChapter(d, [key], next.id, dir === 'down' ? 0 : undefined) : d
}

const CJK = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/

/** Macで作ったPDFは、空白が見えない制御文字として取り出されることがあるので、空白に戻す。 */
export const spaced = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')

/** PDFの行の折り返しで入る改行を取り、日本語の途中に空白を残さない。 */
export function cleanQuote(text: string): string {
  return spaced(text)
    .replace(/\s*\n\s*/g, (_m, i: number, all: string) => {
      const before = all.slice(0, i).trimEnd().at(-1) ?? ''
      const after = all.slice(i).trimStart()[0] ?? ''
      return CJK.test(before) || CJK.test(after) ? '' : ' '
    })
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** AIの返事から、「? 」で始まる次の観点を分ける。書きかけの行も観点として扱う。 */
export function splitAnswer(text: string): { paragraphs: string[]; ideas: string[] } {
  const ideas: string[] = []
  const rest = text
    .split('\n')
    .filter((l) => {
      const m = /^\s*[?？]\s+(.*)$/.exec(l)
      if (m?.[1].trim()) ideas.push(m[1].trim())
      return !m
    })
    .join('\n')
  return { paragraphs: rest.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean), ideas }
}

export function refsOf(text: string): { title: string; url: string }[] | undefined {
  const refs = [...text.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g)].map((m) => ({ title: m[1], url: m[2] }))
  return refs.length ? refs : undefined
}

export const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s.trim())
