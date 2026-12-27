import type { Inquiry, Piece } from '../shared/types'
import { scopeName } from './tabledesk'

/**
 * 1つの問いから作る、何本かの記事。いま開いている1本は今までと同じ所（plan、articleなど）に置き、残りは others にしまう。
 * だから、組み立てる、清書する、書き出すは、記事が何本あっても同じ動きをする。
 */

const SEP = '--'
/** 記事の一覧と場所の欄で使う名前。最初の記事は問いのidのままなので、前からある記事とリンクは変わらない。 */
export const artId = (d: Pick<Inquiry, 'id' | 'slot'>) => (d.slot ? `${d.id}${SEP}${d.slot}` : d.id)
export const splitId = (id: string): [string, string] => { const i = id.indexOf(SEP); return i < 0 ? [id, ''] : [id.slice(0, i), id.slice(i + SEP.length)] }

const own = (d: Inquiry): Piece => ({
  id: d.slot ?? '', ...(d.plan && { plan: d.plan }), ...(d.article && { article: d.article }), ...(d.outs && { outs: d.outs }), ...(d.sent && { sent: d.sent }), ...(d.advice && { advice: d.advice }),
})
const blank = (s: Piece) => !s.article && !s.plan?.chapters.length

/** 作った順。いま開いている記事も含む。 */
export const slotsOf = (d: Inquiry): Piece[] => {
  const now = own(d)
  const all = d.others ?? []
  return [now, ...all].sort((a, b) => (a.id < b.id ? -1 : 1))
}

/** 別の記事を開く。なければ、空の記事として開く。中身のない記事は、しまわずになくす。 */
export function openSlot(d: Inquiry, id: string): Inquiry {
  const now = own(d)
  if (now.id === id) return d
  const to = d.others?.find((s) => s.id === id)
  const others = [...(d.others ?? []).filter((s) => s.id !== id), ...(blank(now) ? [] : [now])]
  const { plan: _p, article: _a, outs: _o, sent: _s, advice: _v, slot: _i, others: _t, ...rest } = d
  const { id: _, ...body } = to ?? { id }
  return { ...rest, ...body, ...(id && { slot: id }), ...(others.length && { others }) } as Inquiry
}

/** idは作った時刻から付けるので、並べると作った順になる。 */
export const newSlotId = (now = Date.now()) => now.toString(36).padStart(9, '0')

/** 開いている記事をやめて、残りの新しい記事を開く。 */
export function dropSlot(d: Inquiry): Inquiry {
  const last = [...(d.others ?? [])].sort((a, b) => (a.id < b.id ? -1 : 1)).at(-1)
  const { plan: _p, article: _a, outs: _o, sent: _s, advice: _v, ...rest } = d
  return last ? openSlot(rest as Inquiry, last.id) : (rest as Inquiry)
}

export const slotName = (d: Inquiry, s: Piece) => scopeName(d, s.plan?.scope) || (s.article?.title.trim() !== d.title && s.article?.title.trim()) || (blank(s) ? '新しい記事' : '全体の記事')
