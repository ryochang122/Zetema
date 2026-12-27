import type { Card, Check, Inquiry, Question } from '../shared/types'
import { columnOf, moveCards, uid } from './model'

/** 確かめること。小さな問いに「何が分かれば答えられるか」を置き、材料で埋める。 */

export const questionOf = (d: Inquiry, q?: string | null): Question | undefined => d.questions.find((x) => x.id === q)

const patch = (d: Inquiry, q: string, f: (c: Check[]) => Check[]): Inquiry => ({
  ...d, questions: d.questions.map((x) => (x.id === q ? { ...x, checks: f(x.checks ?? []) } : x)),
})

/** 別の問いへ移した材料や、消した材料は数えない。戻せば、また当たった状態になる。 */
export const cardsFor = (d: Inquiry, q: string, c: Check) => c.cards.filter((id) => d.columns[q]?.includes(id))

export type CheckState = 'open' | 'found' | 'none'
export const stateOf = (d: Inquiry, q: string, c: Check): CheckState => (cardsFor(d, q, c).length ? 'found' : c.none ? 'none' : 'open')

export function progress(d: Inquiry, q: string) {
  const all = questionOf(d, q)?.checks ?? []
  const done = all.filter((c) => stateOf(d, q, c) !== 'open').length
  return { all: all.length, done, ready: all.length > 0 && done === all.length }
}

export function addChecks(d: Inquiry, q: string, texts: string[]): Inquiry {
  const had = new Set((questionOf(d, q)?.checks ?? []).map((c) => c.text))
  const add = [...new Set(texts.map((t) => t.trim()))].filter((t) => t && !had.has(t))
  return add.length ? patch(d, q, (l) => [...l, ...add.map((text) => ({ id: uid(), text, cards: [] }))]) : d
}
export const updateCheck = (d: Inquiry, q: string, id: string, p: Partial<Check>) => patch(d, q, (l) => l.map((c) => (c.id === id ? { ...c, ...p } : c)))
export const removeCheck = (d: Inquiry, q: string, id: string) => patch(d, q, (l) => l.filter((c) => c.id !== id))
export const moveCheck = (d: Inquiry, q: string, id: string, by: 1 | -1) => patch(d, q, (l) => {
  const i = l.findIndex((c) => c.id === id)
  const to = i + by
  if (i < 0 || to < 0 || to >= l.length) return l
  const n = [...l]
  n.splice(to, 0, ...n.splice(i, 1))
  return n
})

/** 材料を、確かめることに当てる。別の問いにある材料は、その問いへ移す。1枚は1つにだけ当てる。 */
export function assign(d: Inquiry, ids: string[], q: string, check: string | null): Inquiry {
  const away = ids.filter((id) => columnOf(d, id) !== q)
  const next = away.length ? moveCards(d, away, q) : d
  const set = new Set(ids)
  return patch(next, q, (l) => l.map((c) => {
    const cards = c.cards.filter((id) => !set.has(id))
    if (c.id !== check) return cards.length === c.cards.length ? c : { ...c, cards }
    const { none: _, ...rest } = c
    return { ...rest, cards: [...cards, ...ids] }
  }))
}

/** この材料が当たっている、確かめることとその番号 */
export function checkOf(d: Inquiry, card: string): { q: string; n: number; check: Check } | undefined {
  const q = columnOf(d, card)
  const all = questionOf(d, q)?.checks ?? []
  const n = all.findIndex((c) => c.cards.includes(card))
  return q && n >= 0 ? { q, n: n + 1, check: all[n] } : undefined
}

// 大きな問い ------------------------------------------------------------

/** 記事があれば、記事の「今の答え」と同じものを使う。答えが二つに分かれないようにする。 */
export const bigAnswer = (d: Inquiry) => (d.article ? d.article.answer : d.big?.answer) ?? ''
export const setBigAnswer = (d: Inquiry, answer: string, now = new Date().toISOString()): Inquiry =>
  d.article ? { ...d, article: { ...d.article, answer, answerAt: now } } : { ...d, big: { ...d.big, answer } }

/** 前の見直しの後に、答えが変わった小さな問い */
export const changed = (d: Inquiry) => d.questions.filter((q) => (q.answer?.trim() ?? '') && q.answer!.trim() !== (d.big?.seen?.[q.id] ?? ''))
export const markSeen = (d: Inquiry): Inquiry => ({ ...d, big: { ...d.big, seen: Object.fromEntries(d.questions.filter((q) => q.answer?.trim()).map((q) => [q.id, q.answer!.trim()])) } })

/** 訳した材料は、日本語と原文の両方を見せる。 */
export const original = (c: Card) => (c.ja ? c.source?.quote : undefined)
