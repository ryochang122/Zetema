import { INBOX, type Canvas, type Inquiry, type Link } from '../shared/types'
import { addChapter, columnOf, dropFrom, moveCards, uid } from './model'

/**
 * 小さな問いの板の中身を変える関数。model.tsと同じく、いつも新しい値を返す。
 * 考察は「ほかの材料から線が届いているメモ」のこと。種類としては増やさない。
 */

export interface P { x: number; y: number }
export interface Box extends P { w: number; h: number }
/** 板に置く材料の幅 */
export const W = 300

const EMPTY: Canvas = { pos: {} }
export const boardOf = (d: Inquiry, q: string): Canvas => d.boards?.[q] ?? EMPTY
const withBoard = (d: Inquiry, q: string, b: Canvas): Inquiry => ({ ...d, boards: { ...d.boards, [q]: b } })

/** ほかの問いから、この板にも出している材料 */
export const guestsOf = (d: Inquiry, q: string) => (boardOf(d, q).guests ?? []).filter((id) => d.cards[id] && !d.columns[q]?.includes(id))
/** 板に出ている材料。並びは机の列の順で、考察の番号と読む順にもなる。 */
export const cardsOn = (d: Inquiry, q: string) => [...(d.columns[q] ?? []).filter((id) => d.cards[id]), ...guestsOf(d, q)]

export function linksOn(d: Inquiry, q: string): Link[] {
  const on = new Set(cardsOn(d, q))
  return (d.links ?? []).filter((l) => on.has(l.a) && on.has(l.b))
}

export const differs = (l: Link) => /食い違|反対|矛盾/.test(l.label ?? '')
/** 矢印を付けない線は、関係だけを表すので、根拠には数えない。 */
export const basisOf = (links: Link[], id: string) => links.filter((l) => l.b === id && l.heads !== 'none')
export const isIdea = (d: Inquiry, links: Link[], id: string) => d.cards[id]?.kind === 'memo' && basisOf(links, id).length > 0
export const ideasOn = (d: Inquiry, q: string, links = linksOn(d, q)) => cardsOn(d, q).filter((id) => isIdea(d, links, id))

/** この材料が基づいている材料を、線をさかのぼって全部集める。 */
export function rootsOf(links: Link[], id: string, seen = new Set<string>()): Set<string> {
  for (const l of basisOf(links, id)) if (!seen.has(l.a)) { seen.add(l.a); rootsOf(links, l.a, seen) }
  return seen
}

/** 根拠の材料から、例や要約として伸びた線。先の材料は根拠ではないが、使っている材料に数える。 */
export function extrasOf(d: Inquiry, q: string): Link[] {
  const links = linksOn(d, q)
  const base = new Set(ideasOn(d, q, links).flatMap((id) => [id, ...rootsOf(links, id)]))
  const out: Link[] = []
  const reach = [...base].filter((id) => !isIdea(d, links, id))
  const seen = new Set(base)
  for (const id of reach) for (const l of links) if (l.a === id && !base.has(l.b)) {
    out.push(l)
    if (!seen.has(l.b)) { seen.add(l.b); reach.push(l.b) }
  }
  return out
}

/** どの考察の根拠にもなっていない材料 */
export function idleOn(d: Inquiry, q: string): string[] {
  const links = linksOn(d, q)
  const ideas = ideasOn(d, q, links)
  const used = new Set([...ideas.flatMap((id) => [id, ...rootsOf(links, id)]), ...extrasOf(d, q).map((l) => l.b)])
  return cardsOn(d, q).filter((id) => !used.has(id))
}

export const findLink = (d: Inquiry, a: string, b: string) => d.links?.find((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))

/** 自分の文と材料をつなぐ時は、どちらから引いても「材料から考察へ」にする。もう線がある時は、その線を返す。 */
export function addLink(d: Inquiry, a: string, b: string, patch: Partial<Link> = {}): [Inquiry, string | null] {
  if (a === b || !d.cards[a] || !d.cards[b]) return [d, null]
  const old = findLink(d, a, b)
  if (old) return [d, old.id]
  if (d.cards[a].kind === 'memo' && d.cards[b].kind !== 'memo') [a, b] = [b, a]
  const link: Link = { ...patch, id: uid(), a, b }
  return [{ ...d, links: [...(d.links ?? []), link] }, link.id]
}

export function updateLinks(d: Inquiry, ids: string[], patch: Partial<Link>): Inquiry {
  const set = new Set(ids)
  return {
    ...d,
    links: d.links?.map((l) => {
      if (!set.has(l.id)) return l
      return Object.fromEntries(Object.entries({ ...l, ...patch }).filter(([, v]) => v !== undefined)) as unknown as Link
    }),
  }
}

export const flipLinks = (d: Inquiry, ids: string[]): Inquiry => ({ ...d, links: d.links?.map((l) => (ids.includes(l.id) ? { ...l, a: l.b, b: l.a } : l)) })
export const removeLinks = (d: Inquiry, ids: string[]): Inquiry => ({ ...d, links: d.links?.filter((l) => !ids.includes(l.id)) })

/** 線の端を、別の材料へ付け替える。同じ相手にもう線がある時は、付け替えない。 */
export function relink(d: Inquiry, id: string, end: 'a' | 'b', to: string): Inquiry {
  const l = d.links?.find((x) => x.id === id)
  if (!l || l[end] === to || !d.cards[to]) return d
  const other = end === 'a' ? l.b : l.a
  if (other === to || findLink(d, other, to)) return d
  return updateLinks(d, [id], { [end]: to })
}

export function setPos(d: Inquiry, q: string, pos: Record<string, P>): Inquiry {
  const b = boardOf(d, q)
  const round = Object.fromEntries(Object.entries(pos).map(([k, p]) => [k, { x: Math.round(p.x), y: Math.round(p.y) }]))
  if (Object.entries(round).every(([k, p]) => b.pos[k]?.x === p.x && b.pos[k]?.y === p.y)) return d
  return withBoard(d, q, { ...b, pos: { ...b.pos, ...round } })
}

/** ほかの問いの材料を、元の問いに残したまま、この板にも出す。 */
export function borrow(d: Inquiry, q: string, ids: string[]): Inquiry {
  const add = ids.filter((id) => d.cards[id] && !cardsOn(d, q).includes(id))
  return add.length ? withBoard(d, q, { ...boardOf(d, q), guests: [...guestsOf(d, q), ...add] }) : d
}
/** 借りた材料を板から外す。材料そのものは元の問いに残る。 */
export const giveBack = (d: Inquiry, q: string, ids: string[]): Inquiry => (d.boards?.[q] ? withBoard(d, q, dropFrom(d.boards[q], new Set(ids))) : d)

/** 材料を写す。写した材料どうしの線も一緒に写す。 */
export function duplicate(d: Inquiry, q: string, ids: string[], dx: number, dy: number): [Inquiry, Record<string, string>] {
  const made = Object.fromEntries(ids.filter((id) => d.cards[id]).map((id) => [id, uid()]))
  const now = new Date().toISOString()
  const b = boardOf(d, q)
  const col = d.columns[q] ?? []
  const last = Math.max(-1, ...ids.map((id) => col.indexOf(id)))
  const at = last < 0 ? col.length : last + 1
  const next: Inquiry = {
    ...d,
    cards: { ...d.cards, ...Object.fromEntries(Object.entries(made).map(([from, to]) => [to, { ...d.cards[from], id: to, createdAt: now }])) },
    columns: { ...d.columns, [q]: [...col.slice(0, at), ...Object.values(made), ...col.slice(at)] },
  }
  const links = (d.links ?? []).filter((l) => made[l.a] && made[l.b]).map((l) => ({ ...l, id: uid(), a: made[l.a], b: made[l.b] }))
  if (links.length) next.links = [...(d.links ?? []), ...links]
  const pos = Object.fromEntries(Object.entries(made).filter(([from]) => b.pos[from]).map(([from, to]) => [to, { x: b.pos[from].x + dx, y: b.pos[from].y + dy }]))
  return [setPos(next, q, pos), made]
}

/** 考察だけの順番を入れ替える。ほかの材料は、列の中の場所を変えない。 */
export function orderIdeas(d: Inquiry, q: string, ideas: string[]): Inquiry {
  const set = new Set(ideas)
  const left = [...ideas]
  const all = cardsOn(d, q).map((id) => (set.has(id) ? left.shift()! : id))
  const own = new Set(d.columns[q])
  const next = { ...d, columns: { ...d.columns, [q]: all.filter((id) => own.has(id)) } }
  return d.boards?.[q]?.guests ? withBoard(next, q, { ...boardOf(d, q), guests: all.filter((id) => !own.has(id)) }) : next
}

/** 書くのをやめた材料を、つながりと置き場所ごと戻す。atは、やめる前の中身。 */
export function revive(d: Inquiry, at: Inquiry, id: string, text: string): Inquiry {
  if (d.cards[id] || !at.cards[id]) return d
  const col = columnOf(at, id) ?? INBOX
  let next = moveCards({ ...d, cards: { ...d.cards, [id]: { ...at.cards[id], text } } }, [id], d.columns[col] ? col : INBOX)
  const links = (at.links ?? []).filter((l) => (l.a === id || l.b === id) && next.cards[l.a] && next.cards[l.b] && !d.links?.some((x) => x.id === l.id))
  if (links.length) next = { ...next, links: [...(next.links ?? []), ...links] }
  const pos = at.boards?.[col]?.pos[id]
  return pos && next.columns[col] ? setPos(next, col, { [id]: pos }) : next
}

/** この問いのもとで作った章。前の版で作った章は、題名で見分ける。 */
export const chapterFor = (d: Inquiry, q: string) => {
  const text = d.questions.find((x) => x.id === q)?.text
  const all = d.plan?.chapters ?? []
  return all.find((c) => c.from === q) ?? all.find((c) => !c.from && c.title === text)
}

/**
 * 板の考察と根拠を、読む順のまま1つの章にする。もう章がある時は、足した材料を残して並べ直す。
 * ほかの章で使っている材料は動かさない。leftは、その枚数。
 */
export function toChapter(d: Inquiry, q: string): { doc: Inquiry; id: string; left: number; replaced: boolean } {
  const question = d.questions.find((x) => x.id === q)!
  const links = linksOn(d, q)
  const ideas = ideasOn(d, q, links)
  const all = cardsOn(d, q)
  const want = ideas.length ? [...new Set(ideas.flatMap((id) => { const r = rootsOf(links, id); return [...all.filter((x) => r.has(x) && !ideas.includes(x)), id] }))] : all
  let doc = d
  let old = chapterFor(d, q)
  if (!old) {
    const [next, id] = addChapter(d, question.text)
    doc = next
    old = next.plan!.chapters.find((c) => c.id === id)!
  }
  const elsewhere = new Set(doc.plan!.chapters.filter((c) => c.id !== old.id).flatMap((c) => c.cards))
  const mine = want.filter((id) => !elsewhere.has(id))
  const cards = [...mine, ...old.cards.filter((id) => !mine.includes(id))]
  const answer = question.answer?.trim()
  const conclusion = answer || old.conclusion
  const replaced = !!old.conclusion.trim() && conclusion !== old.conclusion
  doc = { ...doc, plan: { ...doc.plan, chapters: doc.plan!.chapters.map((c) => (c.id === old.id ? { ...c, cards, conclusion, from: q } : c)) } }
  return { doc, id: old.id, left: want.length - mine.length, replaced }
}

// 並べる ----------------------------------------------------------------

const GAP = 16
const hits = (a: Box, b: Box, g = GAP) => a.x < b.x + b.w + g && a.x + a.w + g > b.x && a.y < b.y + b.h + g && a.y + a.h + g > b.y

export function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}

/** 重なった時だけ、いちばん近い空きへずらす量を返す。置いてある材料は動かさない。 */
export function settle(mine: Box[], still: Box[]): P {
  const heap: [number, number, number][] = [[0, 0, 0]]
  const seen = new Set<string>()
  for (let n = 0; n < 600 && heap.length; n++) {
    let best = 0
    for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[best][0]) best = i
    const [, dx, dy] = heap.splice(best, 1)[0]
    const key = `${Math.round(dx)},${Math.round(dy)}`
    if (seen.has(key)) continue
    seen.add(key)
    let hit: [Box, Box] | undefined
    for (const m of mine) {
      const moved = { ...m, x: m.x + dx, y: m.y + dy }
      const s = still.find((b) => hits(moved, b))
      if (s) { hit = [m, s]; break }
    }
    if (!hit) return { x: dx, y: dy }
    const [m, s] = hit
    for (const [a, b] of [[s.x - m.w - GAP - m.x, dy], [s.x + s.w + GAP - m.x, dy], [dx, s.y - m.h - GAP - m.y], [dx, s.y + s.h + GAP - m.y]]) heap.push([Math.hypot(a, b), a, b])
  }
  return { x: 0, y: 0 }
}

/** 決めた幅と高さのまとまりを、横長の画面に収まるよう、上から下、左から右へ並べる。 */
function flow<T extends { w: number; h: number }>(list: T[], gapX: number, gapY: number, tall: number): { at: (T & P)[]; w: number; h: number } {
  const at: (T & P)[] = []
  let [x, y, wide, h] = [0, 0, 0, 0]
  for (const b of list) {
    if (y && y + b.h > tall) { x += wide + gapX; y = 0; wide = 0 }
    at.push({ ...b, x, y })
    h = Math.max(h, y + b.h)
    y += b.h + gapY
    wide = Math.max(wide, b.w)
  }
  return { at, w: x + wide, h }
}
/**
 * 左に、まだつないでいない材料。右へ、材料から考察への流れで並べる。
 * 考察ごとに、その根拠を左に集めて一つのまとまりにし、まとまりどうしを画面に収まる形に並べる。
 */
export function arrange(d: Inquiry, q: string, H: (id: string) => number, view = { w: 900, h: 640 }): Record<string, P> {
  const ids = cardsOn(d, q)
  const links = linksOn(d, q)
  const put: Record<string, P> = {}
  const tied = new Set(links.flatMap((l) => [l.a, l.b]))
  const seen = new Set<string>()
  const GX = 104
  type Block = { w: number; h: number; place: (x: number, y: number, put: Record<string, P>) => void }
  const block = (id: string): Block => {
    seen.add(id)
    const from = [...new Set(links.filter((l) => l.b === id && !seen.has(l.a)).map((l) => l.a))]
    from.forEach((x) => seen.add(x))
    const deep = new Set(from.filter((x) => links.some((l) => l.b === x && !seen.has(l.a))))
    const leaves = from.filter((x) => !deep.has(x))
    const parts = [...deep].map(block)
    // 根拠が多い考察は、根拠を2、3列に分けて縦に伸びすぎないようにする。
    const cols = leaves.length > 9 ? 3 : leaves.length > 4 ? 2 : 1
    const per = Math.ceil(leaves.length / cols)
    const stacks = Array.from({ length: cols }, (_, c) => leaves.slice(c * per, (c + 1) * per)).filter((c) => c.length)
    const tallOf = (c: string[]) => c.reduce((s, x) => s + H(x) + 28, -28)
    const grid = stacks.length ? { w: stacks.length * (W + 24) - 24, h: Math.max(...stacks.map(tallOf)) } : null
    const w = Math.max(0, grid?.w ?? 0, ...parts.map((b) => b.w))
    const h = [...(grid ? [grid.h] : []), ...parts.map((b) => b.h)].reduce((s, x) => s + x + 40, -40)
    const high = Math.max(h, H(id))
    return {
      w: w ? w + GX + W : W, h: high,
      place(x, y, put) {
        put[id] = { x: x + (w ? w + GX : 0), y: y + (high - H(id)) / 2 }
        let at = y + (high - Math.max(0, h)) / 2
        if (grid) {
          stacks.forEach((c, i) => {
            let v = at + (grid.h - tallOf(c)) / 2
            for (const id of c) { put[id] = { x: x + w - grid.w + i * (W + 24), y: v }; v += H(id) + 28 }
          })
          at += grid.h + 40
        }
        for (const b of parts) { b.place(x + w - b.w, at, put); at += b.h + 40 }
      },
    }
  }
  // 行き先のないものから、根拠へさかのぼる。輪になった線は、最後に残ったものから始める。
  const blocks: Block[] = []
  const order = [...ideasOn(d, q, links), ...ids].filter((id) => tied.has(id))
  for (const id of order) if (!seen.has(id) && !links.some((l) => l.a === id)) blocks.push(block(id))
  for (const id of order) if (!seen.has(id)) blocks.push(block(id))

  // つないでいない材料は、出どころが同じものを隣にする。
  const from = (id: string) => d.cards[id].source?.title ?? d.cards[id].who ?? ''
  const free = ids.filter((id) => !tied.has(id)).sort((a, b) => from(a).localeCompare(from(b), 'ja')).map((id) => ({ id, w: W, h: H(id) }))
  // 折り返す高さを何通りか試し、全体を見た時に、いちばん大きく見える並びを選ぶ。
  let best = { zoom: 0, put }
  for (let tall = view.h; tall < view.h * 14; tall *= 1.18) {
    const left = flow(free, 20, 20, tall)
    const right = flow(blocks, 120, 64, tall)
    const gap = free.length && blocks.length ? 80 : 0
    const zoom = Math.min(1, view.w / (left.w + gap + right.w), view.h / Math.max(left.h, right.h))
    if (zoom <= best.zoom + 0.005) continue
    best = { zoom, put: {} }
    for (const c of left.at) best.put[c.id] = { x: c.x, y: c.y }
    for (const b of right.at) b.place(b.x + (free.length ? left.w + gap : 0), b.y, best.put)
  }
  return best.put
}

/** 後から足された材料を置く所。今ある並びの左下に続ける。 */
export function unplacedSpot(boxes: Box[]): P {
  if (!boxes.length) return { x: 0, y: 0 }
  const b = around(boxes)
  return { x: b.x, y: b.y + b.h + 28 }
}

/** つかんだ材料の端と中心を、近い材料の端と中心にそろえる。guidesは、そろった所に出す線。 */
export function snap(m: Box, others: Box[], near: number): P & { guides: [number, number, number, number][] } {
  const best = { x: near + 0.01, y: near + 0.01 }
  const got = { x: 0, y: 0 }
  const lines = (b: Box, k: 'x' | 'y') => (k === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h])
  for (const o of others) for (const k of ['x', 'y'] as const) {
    lines(m, k).forEach((v, i) => lines(o, k).forEach((t, j) => {
      // 端どうし、中心どうしだけをそろえる。
      if ((i === 1) !== (j === 1)) return
      if (Math.abs(t - v) < Math.abs(best[k])) { best[k] = t - v; got[k] = t - v }
    }))
  }
  const at = { ...m, x: m.x + got.x, y: m.y + got.y }
  const guides: [number, number, number, number][] = []
  for (const k of ['x', 'y'] as const) {
    if (Math.abs(best[k]) > near) continue
    for (const v of lines(at, k)) {
      const same = others.filter((o) => lines(o, k).some((t) => Math.abs(t - v) < 0.5))
      if (!same.length) continue
      const all = around([at, ...same])
      guides.push(k === 'x' ? [v, all.y, v, all.y + all.h] : [all.x, v, all.x + all.w, v])
    }
  }
  return { ...got, guides }
}

/** 矢印の向きにある、いちばん近い材料 */
export function nearest(from: Box, others: [string, Box][], dir: 'up' | 'down' | 'left' | 'right'): string | undefined {
  let best: string | undefined
  let score = Infinity
  const cx = from.x + from.w / 2
  const cy = from.y + from.h / 2
  for (const [id, b] of others) {
    const dx = b.x + b.w / 2 - cx
    const dy = b.y + b.h / 2 - cy
    const [f, s] = dir === 'right' ? [dx, dy] : dir === 'left' ? [-dx, dy] : dir === 'down' ? [dy, dx] : [-dy, dx]
    if (f <= 8) continue
    const v = f + Math.abs(s) * 2.2
    if (v < score) { score = v; best = id }
  }
  return best
}
