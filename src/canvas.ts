import type { Link } from '../shared/types'
import { around, boardOf, cardsOn, linksOn, W, type Box, type P } from './links'
import { get } from './state'

/**
 * 問いの板の、拡大と位置を受け持つ。指やホイールに遅れないよう、動いている間はReactを通さず、
 * 画面の要素を直接動かす。保存する置き場所は、手を離した時にstateのcommitで書き込む。
 */

export const V = { x: 0, y: 0, z: 1, tx: 0, ty: 0, tz: 1 }
export const MIN = 0.1
export const MAX = 2
/** これより引いた時は、読むより見渡すための見た目にする。さらに引いた時は、字をもう一段大きくする。 */
const FAR = 0.6
const WIDE = 0.34

let root: HTMLElement | null = null
let world: HTMLElement | null = null
let q = ''
const spots = new Map<string, HTMLElement>()
const high = new Map<string, number>()
const cur = new Map<string, P>()
let held: Record<string, P> | null = null
let wires: { id: string; g: Element[] }[] = []
let links: Link[] = []
let ids: string[] = []
/** 一度見た板は、同じ所から続ける。 */
const cameras = new Map<string, { x: number; y: number; z: number }>()

const calm = matchMedia('(prefers-reduced-motion: reduce)')

const sizes = new ResizeObserver((list) => {
  for (const e of list) {
    const id = (e.target as HTMLElement).dataset.spot!
    if (spots.get(id) === e.target) size(id, e.target as HTMLElement)
  }
  wake()
})

/** 引いた見た目でも、材料の大きさと線の位置は変えない。収まる行数だけを決めておく。 */
function size(id: string, el: HTMLElement) {
  if (root?.classList.contains('far') && high.has(id) && !el.querySelector('.editor')) return
  const h = el.offsetHeight
  high.set(id, h)
  el.style.setProperty('--h', `${h}px`)
  el.classList.toggle('low', h < 96)
  el.style.setProperty('--far-lines', String(Math.max(1, Math.floor((h - 62) / 30))))
  el.style.setProperty('--wide-lines', String(Math.max(1, Math.floor((h - 24) / 46))))
}

export function mount(el: HTMLElement, w: HTMLElement, question: string) {
  root = el
  world = w
  q = question
  cur.clear()
  held = null
  const seen = cameras.get(`${get().doc!.id}/${q}`)
  if (seen) Object.assign(V, { ...seen, tx: seen.x, ty: seen.y, tz: seen.z })
  return {
    seen: !!seen,
    leave() {
      if (root !== el) return
      cameras.set(`${get().doc?.id}/${q}`, { x: V.tx, y: V.ty, z: V.tz })
      cancelAnimationFrame(frame)
      frame = 0
      root = world = null
    },
  }
}

export const spot = (id: string) => (el: HTMLElement | null) => {
  if (!el) return
  spots.set(id, el)
  size(id, el)
  sizes.observe(el)
  return () => {
    sizes.unobserve(el)
    if (spots.get(id) === el) spots.delete(id), high.delete(id), cur.delete(id)
  }
}

/** 描き直した後に呼ぶ。線の要素と、板にある材料を集め直す。 */
export function sync() {
  const doc = get().doc
  if (!doc || !world) return
  links = linksOn(doc, q)
  ids = cardsOn(doc, q)
  const by = new Map<string, Element[]>()
  for (const g of world.querySelectorAll('[data-wire]')) {
    const id = g.getAttribute('data-wire')!
    by.set(id, [...(by.get(id) ?? []), g])
  }
  wires = [...by].map(([id, g]) => ({ id, g }))
  paint()
  wake()
}

export const H = (id: string) => high.get(id) || 150
const posOf = (id: string): P | undefined => held?.[id] ?? (get().doc ? boardOf(get().doc!, q).pos[id] : undefined)
export const boxOf = (id: string): Box => ({ ...(posOf(id) ?? { x: 0, y: 0 }), w: W, h: H(id) })
export const placed = () => ids.filter((id) => posOf(id))
export function hold(pos: Record<string, P> | null) {
  held = pos
  wake()
}

// 動かす -----------------------------------------------------------------

let frame = 0
let last = 0
/** 端まで運んだ時に板を送るなど、毎こま行うこと */
export const each = new Set<() => boolean>()

export function wake() {
  if (frame || !root) return
  last = performance.now()
  frame = requestAnimationFrame(tick)
}

function tick(t: number) {
  frame = 0
  const k = calm.matches ? 1 : 1 - Math.exp(-Math.min(50, Math.max(8, t - last)) / 70)
  last = t
  let more = false
  for (const f of each) more = f() || more
  const go = (o: Record<string, number>, key: string, to: number, near: number) => {
    const d = to - o[key]
    if (Math.abs(d) < near) o[key] = to
    else { o[key] += d * k; more = true }
  }
  go(V, 'x', V.tx, 0.3)
  go(V, 'y', V.ty, 0.3)
  go(V, 'z', V.tz, 0.001)
  for (const id of ids) {
    const p = posOf(id)
    if (!p) continue
    const c = cur.get(id)
    if (!c || held?.[id]) cur.set(id, { x: p.x, y: p.y })
    else {
      go(c as unknown as Record<string, number>, 'x', p.x, 0.3)
      go(c as unknown as Record<string, number>, 'y', p.y, 0.3)
    }
  }
  paint()
  if (more && root && !frame) frame = requestAnimationFrame(tick)
}

/** 動きを待たずに、行き先へ置く。 */
export function jump() {
  Object.assign(V, { x: V.tx, y: V.ty, z: V.tz })
  for (const id of ids) { const p = posOf(id); if (p) cur.set(id, { ...p }) }
  paint()
}

const seat = (id: string): Box | null => {
  const c = cur.get(id) ?? posOf(id)
  return c ? { x: c.x, y: c.y, w: W, h: H(id) } : null
}

export function paint() {
  if (!root || !world) return
  world.style.transform = `translate(${V.x}px, ${V.y}px) scale(${V.z})`
  world.style.setProperty('--iz', String(1 / V.z))
  // 引いた時は点の間を広げ、板が灰色につぶれないようにする。
  const g = 24 * V.z * (V.z < 0.35 ? 4 : V.z < FAR ? 2 : 1)
  root.style.backgroundSize = `${g}px ${g}px`
  root.style.backgroundPosition = `${V.x}px ${V.y}px`
  root.classList.toggle('far', V.z < FAR)
  root.classList.toggle('wide', V.z < WIDE)
  const out = root.querySelector('.zoom-now')
  const pct = `${Math.round(V.tz * 100)}%`
  if (out && out.textContent !== pct) out.textContent = pct
  for (const [id, el] of spots) {
    const c = seat(id)
    if (c) el.style.transform = `translate(${c.x}px, ${c.y}px)`
    el.style.visibility = c ? '' : 'hidden'
  }
  for (const w of wires) {
    const l = links.find((x) => x.id === w.id)
    const a = l && seat(l.a)
    const b = l && seat(l.b)
    if (!l || !a || !b) continue
    draw(w.g, a, b, l.heads)
  }
  bars()
}

/** 二つの箱の、向かい合う辺の真ん中どうしを結ぶ。 */
export function curve(a: Box, b: Box, heads?: 'both' | 'none') {
  const r = b.x - (a.x + a.w)
  const l = a.x - (b.x + b.w)
  const flat = r > -20 || l > -20
  const s = flat ? (r >= l ? 1 : -1) : b.y + b.h / 2 >= a.y + a.h / 2 ? 1 : -1
  const [ux, uy] = flat ? [s, 0] : [0, s]
  const from = flat ? { x: s > 0 ? a.x + a.w : a.x, y: a.y + a.h / 2 } : { x: a.x + a.w / 2, y: s > 0 ? a.y + a.h : a.y }
  const to = flat ? { x: s > 0 ? b.x : b.x + b.w, y: b.y + b.h / 2 } : { x: b.x + b.w / 2, y: s > 0 ? b.y : b.y + b.h }
  const g1 = heads === 'both' ? 9 : 1
  const g2 = heads === 'none' ? 1 : 9
  const p = { x: from.x + ux * g1, y: from.y + uy * g1 }
  const e = { x: to.x - ux * g2, y: to.y - uy * g2 }
  const o = Math.max(26, Math.abs(flat ? e.x - p.x : e.y - p.y) / 2)
  const d = `M${p.x} ${p.y}C${p.x + ux * o} ${p.y + uy * o} ${e.x - ux * o} ${e.y - uy * o} ${e.x} ${e.y}`
  const tip = (at: P, u: number, v: number) => `M${at.x} ${at.y}L${at.x - u * 11 - v * 6} ${at.y - v * 11 - u * 6}L${at.x - u * 11 + v * 6} ${at.y - v * 11 + u * 6}Z`
  return { d, mid: { x: (p.x + e.x) / 2, y: (p.y + e.y) / 2 }, from, to, end: heads === 'none' ? '' : tip({ x: to.x - ux, y: to.y - uy }, ux, uy), start: heads === 'both' ? tip({ x: from.x + ux, y: from.y + uy }, -ux, -uy) : '' }
}

function draw(els: Element[], a: Box, b: Box, heads?: 'both' | 'none') {
  const c = curve(a, b, heads)
  for (const g of els) {
    if (g instanceof HTMLElement) {
      g.style.transform = `translate(${c.mid.x}px, ${c.mid.y}px) translate(-50%, -50%)${g.matches('.naming') ? ` scale(${1 / V.z})` : ''}`
      continue
    }
    for (const p of g.children) {
      const k = p.getAttribute('data-k')
      if (k === 'd') p.setAttribute('d', c.d)
      else if (k === 'end') p.setAttribute('d', c.end)
      else if (k === 'start') p.setAttribute('d', c.start)
      else if (k === 'a' || k === 'b') p.setAttribute('transform', `translate(${k === 'a' ? `${c.from.x} ${c.from.y}` : `${c.to.x} ${c.to.y}`})`)
    }
  }
}

/** 引いている途中の線。相手がない時は、指の先まで引く。 */
export function sketch(from: string[] | null, to?: P | string, flip = false) {
  const g = world?.querySelector('.sketch')
  if (!g) return
  while (g.children.length > (from?.length ?? 0)) g.lastChild!.remove()
  if (!from || to === undefined) return
  const b = typeof to === 'string' ? seat(to) : { ...to, w: 0, h: 0 }
  from.forEach((id, i) => {
    const a = seat(id)
    let p = g.children[i]
    if (!p) { p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); g.append(p) }
    if (!a || !b) return
    const c = flip ? curve(b, a) : curve(a, b)
    p.setAttribute('d', c.d + c.end)
  })
}

export function guides(list: [number, number, number, number][]) {
  world?.querySelector('.guides')?.setAttribute('d', list.map(([a, b, c, d]) => `M${a} ${b}L${c} ${d}`).join(''))
}

/** 選んだ物のすぐ上に、操作の帯を置く。上に入らない時は下に、端では画面の内側に寄せる。 */
function bars() {
  const el = root!.querySelector<HTMLElement>('[data-bar]')
  if (!el) return
  const s = get()
  const kind = el.dataset.bar
  let r: Box | null = null
  let ends: P[] = []
  if (kind === 'cards') {
    const list = s.selected.map(seat).filter((b) => b !== null)
    if (list.length) r = around(list)
  } else {
    const all = links.filter((l) => s.lines.includes(l.id)).flatMap((l) => { const [a, b] = [seat(l.a), seat(l.b)]; return a && b ? [curve(a, b, l.heads)] : [] })
    if (all.length) r = around(all.map(({ mid }) => ({ x: mid.x, y: mid.y - 16, w: 0, h: 32 })))
    ends = all.flatMap((c) => [c.from, c.to])
  }
  if (!r) return
  const a = area()
  const [x, y, w, h] = [r.x * V.z + V.x, r.y * V.z + V.y, r.w * V.z, r.h * V.z]
  const off = x + w < 0 || y + h < 0 || x > a.w || y > a.h
  const bw = el.offsetWidth
  const bh = el.offsetHeight
  const lid = cover()
  const left = Math.max(lid + bw + 16 < a.w ? lid + 8 : 8, Math.min(a.w - bw - 8, x + w / 2 - bw / 2))
  // 線の端はつかんで付け替えるので、帯で隠さない。
  const tips = ends.map((p) => ({ x: p.x * V.z + V.x, y: p.y * V.z + V.y }))
  const ys = tips.map((p) => p.y)
  const clears = (t: number) => t >= 8 && t + bh <= a.h - 64 && !tips.some((p) => p.x > left - 12 && p.x < left + bw + 12 && p.y > t - 12 && p.y < t + bh + 12)
  const tries = [y - bh - 14, y + h + 14, ...(ys.length ? [Math.min(...ys) - bh - 18, Math.max(...ys) + 18] : [])]
  // どこにも入らない大きな物を選んだ時は、見えている範囲の上の端に置く。
  const fit = tries.filter(clears)
  // ふだんは上に置く。上だと隣の材料が隠れ、下なら半分も隠れない時だけ、下に置く。
  const hides = (t: number) =>
    placed().filter((id) => !s.selected.includes(id)).map(seat).reduce((sum, b) => {
      if (!b) return sum
      const over = (p: number, len: number, q: number, size: number) => Math.max(0, Math.min(p + len, q + size) - Math.max(p, q))
      return sum + over(left, bw, b.x * V.z + V.x, b.w * V.z) * over(t, bh, b.y * V.z + V.y, b.h * V.z)
    }, 0)
  const top = fit.length > 1 && hides(fit[1]) < hides(fit[0]) / 2 ? fit[1] : (fit[0] ?? 8)
  el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
  el.style.visibility = off ? 'hidden' : ''
}

// 見る所 -----------------------------------------------------------------

let rect = { w: 800, h: 600, l: 0, t: 0 }
export function measure() {
  const b = root?.getBoundingClientRect()
  if (b) rect = { w: b.width, h: b.height, l: b.left, t: b.top }
  if (!b) return rect
  root!.classList.toggle('roomy', b.width >= 720)
  document.documentElement.style.setProperty('--canvas-l', `${b.left}px`)
  document.documentElement.style.setProperty('--canvas-w', `${b.width}px`)
  return rect
}
export const area = () => rect
export const toWorld = (x: number, y: number): P => ({ x: (x - rect.l - V.x) / V.z, y: (y - rect.t - V.y) / V.z })
export const middle = () => toWorld(rect.l + rect.w / 2, rect.t + rect.h / 2)

export function pan(dx: number, dy: number) {
  V.tx += dx
  V.ty += dy
  V.x = V.tx
  V.y = V.ty
  wake()
}

export function zoomTo(z: number, cx = rect.w / 2, cy = rect.h / 2, now = false) {
  z = Math.max(MIN, Math.min(MAX, z))
  const r = z / V.tz
  V.tx = cx - (cx - V.tx) * r
  V.ty = cy - (cy - V.ty) * r
  V.tz = z
  if (now) Object.assign(V, { x: V.tx, y: V.ty, z: V.tz })
  wake()
}
/** ボタンとキーでは、決まった段で止める。 */
const STEPS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.65, 0.8, 1, 1.25, 1.5, 2]
export const zoomStep = (dir: 1 | -1) => zoomTo(dir > 0 ? (STEPS.find((s) => s > V.tz + 0.01) ?? MAX) : (STEPS.findLast((s) => s < V.tz - 0.01) ?? MIN))

/** 横の欄が板に重なっている間は、その分を除いた所に見せる。 */
const cover = () => root?.querySelector<HTMLElement>('.beside')?.offsetWidth ?? 0

/** 材料が収まるように見る。収まらない時は、左上から見せる。 */
export function look(list = placed(), min = MIN, max = 1) {
  list = list.filter(posOf)
  if (!list.length) return
  const b = around(list.map(boxOf))
  const [top, bottom, side] = [36, 84, 36]
  const lid = rect.w > 700 ? cover() : 0
  const wide = rect.w - lid
  const z = Math.max(min, Math.min(max, (wide - side * 2) / b.w, (rect.h - top - bottom) / b.h))
  V.tz = z
  V.tx = lid + (b.w * z <= wide - side * 2 ? (wide - b.w * z) / 2 : side) - b.x * z
  V.ty = b.h * z <= rect.h - top - bottom ? top + (rect.h - top - bottom - b.h * z) / 2 - b.y * z : top - b.y * z
  wake()
}

/** 見えていない時だけ、見える所まで板を寄せる。 */
export function show(list: string[]) {
  list = list.filter(posOf)
  if (!list.length) return
  const b = around(list.map(boxOf))
  const [x, y, w, h] = [b.x * V.tz + V.tx, b.y * V.tz + V.ty, b.w * V.tz, b.h * V.tz]
  const lid = rect.w > 700 ? cover() : 0
  if (w > rect.w - lid - 40 || h > rect.h - 140) return look(list, 0.4)
  if (x < lid + 20) V.tx += lid + 20 - x
  else if (x + w > rect.w - 28) V.tx -= x + w - rect.w + 28
  if (y < 72) V.ty += 72 - y
  // 下には知らせと拡大の操作が出るので、その分を空ける。
  else if (y + h > rect.h - 156) V.ty -= Math.min(y + h - rect.h + 156, y - 72)
  wake()
}
