import type { Card } from '../shared/types'

/** 画面の中の文や、ほかのアプリから机へ運ぶ時の形。材料カード同士の並べ替えはdnd-kitが受け持つ。 */
export const TYPE = 'application/x-tsukue-card'
export type Carry = Omit<Card, 'id' | 'createdAt'>

export function carry(e: DragEvent | React.DragEvent, card: Carry) {
  e.dataTransfer!.setData(TYPE, JSON.stringify(card))
  e.dataTransfer!.setData('text/plain', card.text)
  e.dataTransfer!.effectAllowed = 'copy'
}

export function read(e: React.DragEvent): { card?: Carry; files?: File[]; url?: string; text?: string } {
  const dt = e.dataTransfer
  const own = dt.getData(TYPE)
  if (own) return { card: JSON.parse(own) as Carry }
  if (dt.files.length) return { files: [...dt.files] }
  const url = dt.getData('text/uri-list').split('\n').find((l) => /^https?:/.test(l))
  if (url) return { url: url.trim() }
  const text = dt.getData('text/plain').trim()
  return text ? { text } : {}
}

export function indexAt(col: HTMLElement, x: number, y: number, row: boolean): number {
  const cards = [...col.querySelectorAll<HTMLElement>('[data-card]')]
  const i = cards.findIndex((c) => {
    const r = c.getBoundingClientRect()
    return row ? x < r.left + r.width / 2 : y < r.top + r.height / 2
  })
  return i < 0 ? cards.length : i
}
