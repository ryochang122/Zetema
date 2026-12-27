/**
 * 並びが変わった時に、前の位置から新しい位置へ滑らかに動かす。
 * 途中で次の操作が来ても、今見えている位置から動きを続ける。
 */
const SPRING =
  'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.041, 1.036 26.5%, 1.004 34.6%, 0.997 42%, 1)'
const MOVE = 520
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

interface Seen {
  z: number
  rect: DOMRect
  col: string | undefined
  el: HTMLElement
}

let before: Map<string, Seen> | null = null
const origins = new Map<string, DOMRect>()
const running = new Map<string, () => void>()

const items = () => document.querySelectorAll<HTMLElement>('[data-flip]')
const colOf = (el: HTMLElement) => el.closest<HTMLElement>('[data-col]')?.dataset.col

function layer(): HTMLElement {
  let el = document.getElementById('flip-layer')
  if (!el) {
    el = document.createElement('div')
    el.id = 'flip-layer'
    el.setAttribute('aria-hidden', 'true')
    el.inert = true
    document.body.append(el)
  }
  return el
}

export function capture() {
  before = new Map()
  for (const el of items()) {
    const id = el.dataset.flip!
    const flying = document.querySelector<HTMLElement>(`[data-fly="${id}"]`)
    const rect = (flying ?? el).getBoundingClientRect()
    before.set(id, { rect, col: colOf(el), el, z: scaleOf(el, rect) })
  }
}

/** 画面のほかの場所（読んでいる文、AIの返事、手を離した位置）から、材料が飛んでくるようにする。 */
export function from(ids: string[], rect: DOMRect | undefined) {
  if (rect) ids.forEach((id, i) => origins.set(id, new DOMRect(rect.x + i * 6, rect.y + i * 6, rect.width, Math.min(rect.height, 160))))
}

/** 問いの板の中では、板の拡大の分だけ縮んで見えている。 */
const scaleOf = (el: HTMLElement, rect: DOMRect) => (el.closest('.world') && el.offsetWidth ? rect.width / el.offsetWidth : 1)

function clone(el: HTMLElement, rect: DOMRect, z = 1): HTMLElement {
  const c = el.cloneNode(true) as HTMLElement
  c.removeAttribute('data-flip')
  c.querySelectorAll('[data-flip]').forEach((x) => (el.dataset.flip?.startsWith('q:') ? x.remove() : x.removeAttribute('data-flip')))
  c.removeAttribute('id')
  Object.assign(c.style, {
    position: 'fixed', left: `${rect.left / z}px`, top: `${rect.top / z}px`, width: `${rect.width / z}px`, height: `${rect.height / z}px`, zoom: String(z),
    margin: '0', opacity: '1', transform: 'none',
  })
  layer().append(c)
  return c
}

function track(id: string, a: Animation, cleanup: () => void) {
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    if (running.get(id) === stop) running.delete(id)
    cleanup()
  }
  const stop = () => {
    a.cancel()
    end()
  }
  running.set(id, stop)
  a.onfinish = end
}

export function play() {
  const prev = before
  before = null
  if (!prev) return
  for (const stop of [...running.values()]) stop()
  const calm = reduced()
  const now = new Set<string>()
  // 列ごと動く時に、中の材料が二重に動かないよう、列が動く量を引く。
  const shift = new Map<string, { dx: number; dy: number }>()
  const all = [...items()].sort((a, b) => Number(b.dataset.flip!.startsWith('q:')) - Number(a.dataset.flip!.startsWith('q:')))
  const ends = new Map(all.map((el) => [el, el.getBoundingClientRect()]))

  for (const el of all) {
    const id = el.dataset.flip!
    const col = colOf(el)
    // 考察の中に開いた材料は、考察と一緒に動く分も引く。
    const holder = el.parentElement?.closest<HTMLElement>('[data-flip]')?.dataset.flip
    const base = (!id.startsWith('q:') && shift.get(holder ?? `q:${col}`)) || { dx: 0, dy: 0 }
    now.add(id)
    const origin = origins.get(id)
    const was = prev.get(id)
    const start = origin ?? was?.rect
    const end = ends.get(el)!
    if (calm) {
      if (!was) el.animate([{ opacity: 0 }, { opacity: 1 }], 120)
      continue
    }
    if (!start) {
      track(id, el.animate([{ opacity: 0, transform: 'scale(.94) translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: SPRING }), () => {})
      continue
    }
    const dx = start.left - end.left
    const dy = start.top - end.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue
    // 板は自分で滑らかに動くので、画面の外や列から来た時だけ、置き場所まで動かす。
    if (el.closest('.world')) {
      const z = scaleOf(el, end)
      track(id, el.animate([{ transform: `translate(${dx / z}px, ${dy / z}px)`, opacity: origin ? 0.4 : 1 }, { opacity: 1, offset: 0.2 }, { transform: 'none' }], { duration: MOVE, easing: SPRING }), () => {})
      continue
    }
    if (!origin && was?.col === col) {
      shift.set(id, { dx, dy })
      const x = dx - base.dx
      const y = dy - base.dy
      if (Math.abs(x) < 1 && Math.abs(y) < 1) continue
      track(id, el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: MOVE, easing: SPRING }), () => {})
      continue
    }
    // 列をまたぐ時は、列の端で切れないように一番上の層で動かす。
    const ghost = clone(el, end)
    ghost.dataset.fly = id
    ghost.classList.add('flying')
    el.style.visibility = 'hidden'
    const scale = Math.max(0.6, Math.min(1.1, start.width / (end.width || 1)))
    ghost.style.transformOrigin = '0 0'
    track(
      id,
      ghost.animate(
        [{ transform: `translate(${dx}px, ${dy}px) scale(${origin ? scale : 1})`, opacity: origin ? 0.5 : 1 }, { opacity: 1, offset: 0.2 }, { transform: 'none' }],
        { duration: MOVE, easing: SPRING },
      ),
      () => {
        ghost.remove()
        el.style.visibility = ''
      },
    )
  }

  if (!calm) {
    for (const [id, was] of prev) {
      if (now.has(id) || was.rect.width === 0) continue
      const ghost = clone(was.el, was.rect, was.z)
      ghost.style.visibility = 'visible'
      const a = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 180, easing: 'ease-out', fill: 'forwards' })
      a.onfinish = () => ghost.remove()
    }
  }
  origins.clear()
}
