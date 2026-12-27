import { INBOX, type Inquiry, type Link, type Tint } from '../shared/types'
import * as cv from './canvas'
import { addLink, arrange, cardsOn, duplicate, findLink, flipLinks, idleOn, removeLinks, rootsOf, linksOn, setPos, settle, toChapter, unplacedSpot, updateLinks, W, type P } from './links'
import { addCards, updateCard } from './model'
import { boarding, CALM, commit, get, quiet, set, setView, toast, undo, unplaced, write } from './state'

/** 板で本人がすること。マウス、キー、メニューのどこから頼んでも、同じ関数を通す。 */

const now = () => ({ doc: get().doc!, q: boarding()! })

/** 重なった時だけ、近い空きへずらした置き場所を返す。 */
export function free(doc: Inquiry, q: string, pos: Record<string, P>, h?: number): Record<string, P> {
  const mine = Object.entries(pos).map(([id, p]) => ({ ...p, w: W, h: h ?? cv.H(id) }))
  const still = cardsOn(doc, q).filter((id) => !pos[id] && doc.boards?.[q]?.pos[id]).map(cv.boxOf)
  const d = settle(mine, still)
  return Object.fromEntries(Object.entries(pos).map(([id, p]) => [id, { x: p.x + d.x, y: p.y + d.y }]))
}

/** 置き場所がまだない材料を置く。初めて開いた板はつながりに合わせて並べ、足された分だけなら今の並びの下に置く。 */
export function fill(): 'all' | 'some' | null {
  const { doc, q } = now()
  const list = unplaced(doc, q)
  if (!list.length) return null
  const all = cardsOn(doc, q)
  if (list.length === all.length) {
    quiet(setPos(doc, q, arrange(doc, q, cv.H, { w: cv.area().w - 72, h: cv.area().h - 120 })))
    return 'all'
  }
  let next = doc
  for (const id of list) next = setPos(next, q, free(next, q, { [id]: unplacedSpot(cardsOn(next, q).filter((x) => next.boards?.[q]?.pos[x]).map(cv.boxOf)) }))
  quiet(next)
  return 'some'
}

export function pick(ids: string[], focus = ids.at(-1) ?? null) {
  set({ selected: ids, focus, ...CALM })
}
export const pickLines = (lines: string[]) => set({ ...CALM, lines, selected: [], editing: null })
export const clear = () => set({ selected: [], ...CALM })
export const pickAll = () => pick(cv.placed())

/** 考察を書く。選んだ材料があれば、その右に線をつないで置く。 */
export function think(from = get().selected, at?: P, text = '') {
  const { doc, q } = now()
  const [made, [id]] = addCards(doc, [{ kind: 'memo', text }], q)
  let next = made
  for (const a of from) next = { ...next, links: [...(next.links ?? []), { id: crypto.randomUUID(), a, b: id }] }
  let p = at
  if (!p && from.length) {
    const boxes = from.map(cv.boxOf)
    p = { x: Math.max(...boxes.map((b) => b.x + b.w)) + 104, y: (Math.min(...boxes.map((b) => b.y)) + Math.max(...boxes.map((b) => b.y + b.h))) / 2 - 75 }
  }
  if (!p) { const c = cv.middle(); p = { x: c.x - W / 2, y: c.y - 75 } }
  next = setPos(next, q, free(next, q, { [id]: p }, 150))
  commit(next, { ...CALM, selected: [], focus: id, editing: text ? null : id })
  cv.show([id])
}

/** 二つをつなぐ。もう線がある時は、その線を選ぶ。 */
export function join(from: string[], to: string) {
  const { doc } = now()
  let next = doc
  const made: string[] = []
  for (const a of from) {
    const [d, id] = addLink(next, a, to)
    next = d
    if (id) made.push(id)
  }
  if (!made.length) return set({ linking: null })
  commit(next, { ...CALM, lines: made, selected: [], focus: to })
}

/** Lキーと「つなぐ」。二つ選んでいればすぐつなぎ、それ以外は相手を選ぶのを待つ。 */
export function startJoin() {
  const { doc } = now()
  const s = get()
  if (s.linking) return set({ linking: null })
  const ids = s.selected.length ? s.selected : s.focus && doc.cards[s.focus] ? [s.focus] : []
  if (!ids.length) return toast('つなぐ材料を先に選んでください')
  if (ids.length === 2) {
    const old = findLink(doc, ids[0], ids[1])
    return old ? pickLines([old.id]) : join([ids[0]], ids[1])
  }
  set({ ...CALM, linking: ids, selected: ids })
}

export const styleLines = (patch: Partial<Link>, ids = get().lines) => commit(updateLinks(now().doc, ids, patch))
export const turnLines = (ids = get().lines) => commit(flipLinks(now().doc, ids))
export function cutLines(ids = get().lines) {
  if (!ids.length) return
  commit(removeLinks(now().doc, ids), { ...CALM })
  toast(ids.length > 1 ? `線を${ids.length}本消しました` : '線を消しました', { undo })
}
export function nameLine(id: string, text: string) {
  const { doc } = now()
  const label = text.trim() || undefined
  const old = doc.links?.find((l) => l.id === id)
  if (old && old.label !== label) commit(updateLinks(doc, [id], { label }), { labeling: null })
  else set({ labeling: null })
}

export function paint(tint: Tint | undefined, ids = get().selected) {
  let doc = now().doc
  for (const id of ids) doc = updateCard(doc, id, { tint })
  commit(doc)
}

export function copy(ids = get().selected, dx = 28, dy = 28) {
  const { doc, q } = now()
  if (!ids.length) return
  const [next, made] = duplicate(doc, q, ids, dx, dy)
  commit(next, { ...CALM, selected: Object.values(made), focus: Object.values(made)[0] })
  cv.show(Object.values(made))
}

export function nudge(dx: number, dy: number) {
  const { doc, q } = now()
  const ids = get().selected
  write(setPos(doc, q, Object.fromEntries(ids.map((id) => { const b = cv.boxOf(id); return [id, { x: b.x + dx, y: b.y + dy }] }))), 'nudge')
  cv.show(ids)
}

/** 本人が頼んだ時だけ、つながりに合わせて並べ直す。 */
export function tidy() {
  const { doc, q } = now()
  if (!cardsOn(doc, q).length) return
  commit(setPos(doc, q, arrange(doc, q, cv.H, { w: cv.area().w - 72, h: cv.area().h - 120 })), { ...CALM })
  cv.look()
  toast('つながりに合わせて並べました', { undo })
}

export function follow(id: string) {
  const { doc, q } = now()
  if (get().trace === id) return set({ trace: null })
  set({ ...CALM, trace: id, selected: [], focus: id })
  cv.show([id, ...rootsOf(linksOn(doc, q), id)])
}

export function showIdle() {
  const { doc, q } = now()
  const ids = idleOn(doc, q)
  pick(ids)
  cv.look(ids, 0.4)
}

/** 板の考察を章にして、組み立てる画面で見せる。 */
export function makeChapter() {
  const { doc, q } = now()
  const { doc: next, id, left, replaced } = toChapter(doc, q)
  commit(next)
  setView('plan', { focus: null, selected: [] })
  requestAnimationFrame(() => document.querySelector(`[data-flip="q:${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  toast(`章にしました${replaced ? '。結論は、今の答えに置き換えました' : ''}${left ? `。${left}枚は、ほかの章で使っているので動かしていません` : ''}`, { undo })
}

/** ほかの問いに、今の板を離れずにメモを置く。 */
export function park(col: string, text: string) {
  const { doc } = now()
  commit(addCards(doc, [{ kind: 'memo', text }], col)[0])
  toast(`${col === INBOX ? '「未整理」' : `「${doc.questions.find((x) => x.id === col)?.text}」`}にメモを置きました`, { undo })
}

let copied: { text: string; ids: string[]; times: number } | null = null
/** 選んだ材料を写し取る。ほかのアプリへは、文として貼り付けられる。 */
export function copyOut() {
  const { doc } = now()
  const ids = get().selected
  if (!ids.length) return
  const text = ids.map((id) => doc.cards[id].text).join('\n\n')
  copied = { text: text.trim(), ids, times: 0 }
  navigator.clipboard?.writeText(text).catch(() => {})
  toast(ids.length > 1 ? `${ids.length}枚をコピーしました` : 'コピーしました')
}
/** 板でコピーした材料なら、種類と線を保ったまま写しを置く。 */
export function pasteIn(text: string): boolean {
  const { doc } = now()
  const ids = copied && copied.text === text ? copied.ids.filter((id) => doc.cards[id]) : []
  if (!copied || !ids.length) return false
  copied.times++
  copy(ids, 28 * copied.times, 28 * copied.times)
  return true
}
