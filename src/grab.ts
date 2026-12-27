import * as cv from './canvas'
import { clear, free, join, pick, pickLines, think } from './boarddo'
import { around, duplicate, relink, setPos, snap, W, type P } from './links'
import { boarding, CALM, commit, get, moveTo, set } from './state'
import { mac } from './ui'

/** 板の上でのマウス、トラックパッド、指の動き。FigJam、Miro、Heptabaseで共通の操作に合わせる。 */

let space = false
export function setSpace(on: boolean, root = document.querySelector<HTMLElement>('.canvas')) {
  space = on
  root?.classList.toggle('hand', on)
}

export type MenuAt = { x: number; y: number; card?: string; line?: string }

type Mode = 'move' | 'pan' | 'box' | 'pull' | 'end'

export function grab(root: HTMLElement, openMenu: (at: MenuAt) => void): () => void {
  const fingers = new Map<number, PointerEvent>()
  let pinch = 0
  let stop: ((keep: boolean) => void) | null = null
  const q = () => boarding()!

  const inside = (e: PointerEvent) => { const a = cv.area(); return e.clientX >= a.l && e.clientX <= a.l + a.w && e.clientY >= a.t && e.clientY <= a.t + a.h }

  const wheel = (e: WheelEvent) => {
    if ((e.target as Element).closest('.beside')) return
    e.preventDefault()
    const a = cv.area()
    // トラックパッドのピンチは、ctrlKeyの付いた細かいホイールとして届く。
    if (e.ctrlKey || e.metaKey) return cv.zoomTo(cv.V.tz * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.004)), e.clientX - a.l, e.clientY - a.t, true)
    const u = e.deltaMode ? 20 : 1
    const side = e.shiftKey && !e.deltaX
    cv.pan(-(side ? e.deltaY : e.deltaX) * u, side ? 0 : -e.deltaY * u)
  }

  const cardAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest<HTMLElement>('.canvas [data-spot]')?.dataset.spot

  const down = (e: PointerEvent) => {
    const t = e.target as Element
    if (t.closest('.hud > *, .beside, .naming, .editor') || e.button > 2) return
    // 書いている途中の欄は、ほかを押した時に決める。
    if (document.activeElement?.closest('.canvas .editor, .canvas .naming')) (document.activeElement as HTMLElement).blur()
    fingers.set(e.pointerId, e)
    if (fingers.size === 2) {
      stop?.(false)
      const [a, b] = [...fingers.values()]
      pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
      return
    }
    const port = t.closest('[data-port]')
    const end = t.closest('[data-k="a"], [data-k="b"]')
    if (!port && t.closest('button, a')) return
    const id = t.closest<HTMLElement>('[data-spot]')?.dataset.spot
    const line = t.closest('[data-wire]')?.getAttribute('data-wire') ?? undefined
    const right = e.button === 2 || (mac && e.ctrlKey && e.button === 0)
    const mode: Mode = right || space || e.button === 1 ? 'pan' : port ? 'pull' : end ? 'end' : id ? 'move' : line ? 'box' : e.pointerType === 'touch' ? 'pan' : 'box'
    if (mode !== 'move') e.preventDefault()
    // 中のボタンを押せるように、文字の欄にいた時だけ、キーの行き先を板へ戻す。
    if (!id) root.focus({ preventScroll: true })
    const add = e.shiftKey || e.metaKey || (!mac && e.ctrlKey)
    const start = cv.toWorld(e.clientX, e.clientY)
    const was = get().selected
    let at = e
    let prev = e
    let moved = false
    let aim: string | null = null
    let shelf: HTMLElement | null = null
    let ids: string[] = []
    let from: Record<string, P> = {}
    let pos: Record<string, P> = {}
    let tag: HTMLElement | null = null
    let marquee: HTMLElement | null = null
    const wire = end && line ? get().doc!.links?.find((l) => l.id === line) : undefined
    const side = end?.getAttribute('data-k') as 'a' | 'b' | undefined
    const fixed = wire ? (side === 'a' ? wire.b : wire.a) : ''

    const point = (to: string | null) => {
      if (to === aim) return
      root.querySelector('[data-spot].aim')?.classList.remove('aim')
      if (to) root.querySelector(`[data-spot="${to}"]`)?.classList.add('aim')
      aim = to
    }

    const begin = () => {
      moved = true
      root.classList.add(`on-${mode}`)
      if (mode === 'move') {
        ids = was.includes(id!) ? was : add ? [...was, id!] : [id!]
        set({ ...CALM, selected: ids, focus: id!, dragging: ids, toast: null })
        from = Object.fromEntries(ids.map((x) => [x, cv.boxOf(x)]).map(([x, b]) => [x, { x: (b as P).x, y: (b as P).y }]))
      }
      if (mode === 'pull') {
        ids = was.includes(id!) ? was : [id!]
        set({ ...CALM, dragging: ids })
      }
      if (mode === 'end') set({ dragging: [fixed] })
      if (mode === 'box') {
        marquee = document.createElement('div')
        marquee.className = 'marquee'
        root.append(marquee)
        set({ dragging: ['box'] })
      }
    }

    const apply = () => {
      const now = cv.toWorld(at.clientX, at.clientY)
      const [dx, dy] = [now.x - start.x, now.y - start.y]
      if (mode === 'move') {
        const put = (x: number, y: number) => Object.fromEntries(ids.map((i) => [i, { x: from[i].x + x, y: from[i].y + y }]))
        // ⇧を押している間は、縦か横だけに動かす。
        const [mx, my] = at.shiftKey && !add ? (Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, dy]
        const boxes = ids.map((i) => ({ ...cv.boxOf(i), ...put(mx, my)[i] }))
        const view = cv.area()
        const [a, b] = [cv.toWorld(view.l, view.t), cv.toWorld(view.l + view.w, view.t + view.h)]
        const others = cv.placed().filter((i) => !ids.includes(i)).map(cv.boxOf).filter((o) => o.x < b.x && o.x + o.w > a.x && o.y < b.y && o.y + o.h > a.y)
        const s = at.metaKey || at.ctrlKey ? { x: 0, y: 0, guides: [] } : snap(around(boxes), others, 6 / cv.V.z)
        pos = put(mx + s.x, my + s.y)
        cv.hold(pos)
        const over = document.elementFromPoint(at.clientX, at.clientY)?.closest<HTMLElement>('[data-ask]') ?? null
        if (over !== shelf) { shelf?.classList.remove('over'); over?.classList.add('over'); shelf = over }
        root.classList.toggle('leaving', !!shelf)
        const off = !inside(at)
        if (off && !tag) {
          tag = document.createElement('div')
          tag.className = 'carry-tag'
          tag.textContent = ids.length > 1 ? `材料${ids.length}枚` : get().doc!.cards[ids[0]].text || '写真'
          document.body.append(tag)
        } else if (!off) { tag?.remove(); tag = null }
        if (tag) tag.style.transform = `translate(${at.clientX + 14}px, ${at.clientY + 14}px)`
        root.classList.toggle('copying', at.altKey && !shelf)
        cv.guides(shelf ? [] : s.guides)
      }
      if (mode === 'pull' || mode === 'end') {
        const own = mode === 'pull' ? ids : [fixed]
        const hit = cardAt(at.clientX, at.clientY)
        point(hit && !own.includes(hit) ? hit : null)
        cv.sketch(own, aim ?? now, side === 'a')
      }
      if (mode === 'box') {
        const a = cv.area()
        const [x0, y0] = [start.x * cv.V.z + cv.V.x, start.y * cv.V.z + cv.V.y]
        const [x1, y1] = [at.clientX - a.l, at.clientY - a.t]
        Object.assign(marquee!.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` })
        const [l, r, u, b] = [Math.min(start.x, now.x), Math.max(start.x, now.x), Math.min(start.y, now.y), Math.max(start.y, now.y)]
        const hit = cv.placed().filter((i) => { const o = cv.boxOf(i); return o.x < r && o.x + o.w > l && o.y < b && o.y + o.h > u })
        const next = add ? [...new Set([...was, ...hit])] : hit
        const s = get().selected
        if (next.length !== s.length || next.some((x, i) => x !== s[i])) set({ ...CALM, selected: next, focus: next.at(-1) ?? null })
      }
    }

    /** 端まで運んだら、その向きへ板を送る。 */
    const edge = () => {
      if (!moved || mode === 'pan') return false
      const a = cv.area()
      const push = (v: number, size: number) => (v < 0 || v > size ? 0 : v < 44 ? (44 - v) / 4 : v > size - 44 ? (size - 44 - v) / 4 : 0)
      const [x, y] = [push(at.clientX - a.l, a.w), push(at.clientY - a.t, a.h)]
      if (x || y) { cv.V.tx += x; cv.V.ty += y; cv.V.x = cv.V.tx; cv.V.y = cv.V.ty }
      apply()
      return true
    }

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      at = ev
      fingers.set(ev.pointerId, ev)
      if (!moved) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return
        begin()
        cv.each.add(edge)
      }
      if (mode === 'pan') cv.pan(ev.clientX - prev.clientX, ev.clientY - prev.clientY)
      else cv.wake()
      prev = ev
    }

    const tapped = () => {
      if (right) return openMenu({ x: e.clientX, y: e.clientY, card: id, line })
      const { linking, lines } = get()
      if (mode === 'pull') return set({ ...CALM, linking: was.includes(id!) ? was : [id!], selected: was.includes(id!) ? was : [id!] })
      if (id && mode === 'move') {
        if (linking) return linking.includes(id) ? set({ linking: null }) : join(linking, id)
        return pick(add ? (was.includes(id) ? was.filter((x) => x !== id) : [...was, id]) : [id], id)
      }
      if (line) return pickLines(add ? (lines.includes(line) ? lines.filter((x) => x !== line) : [...lines, line]) : [line])
      if (!space && !add) clear()
    }

    const drop = () => {
      const now = cv.toWorld(at.clientX, at.clientY)
      if (mode === 'move') {
        if (shelf) {
          const to = shelf.dataset.ask!
          set({ dragging: [] })
          return moveTo(to, ids)
        }
        // 板の外の、置けない所で離した時は、元の場所へ戻す。
        if (!inside(at)) return set({ dragging: [] })
        const doc = get().doc!
        if (at.altKey) {
          // ⌥を押して離すと、元の材料は残り、運んだ先に写しができる。
          const [dx, dy] = [pos[ids[0]].x - from[ids[0]].x, pos[ids[0]].y - from[ids[0]].y]
          const [next, made] = duplicate(doc, q(), ids, dx, dy)
          return commit(next, { dragging: [], selected: Object.values(made), focus: made[id!] })
        }
        return commit(setPos(doc, q(), free(doc, q(), pos)), { dragging: [] })
      }
      if (mode === 'pull') {
        set({ dragging: [] })
        if (aim) return join(ids, aim)
        // 板の外で離した時は、やめたとみなす。
        if (!root.contains(document.elementFromPoint(at.clientX, at.clientY))) return
        return think(ids, { x: now.x, y: now.y - 60 })
      }
      if (mode === 'end') {
        const doc = get().doc!
        // 何もない所で離した時は、元のつながりのままにする。
        return commit(aim ? relink(doc, wire!.id, side!, aim) : doc, { dragging: [] })
      }
      set({ dragging: [] })
    }

    const finish = (keep: boolean) => {
      if (stop !== finish) return
      stop = null
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', cancel)
      removeEventListener('keydown', key, true)
      cv.each.delete(edge)
      root.classList.remove('on-move', 'on-pan', 'on-box', 'on-pull', 'on-end', 'leaving', 'copying')
      shelf?.classList.remove('over')
      marquee?.remove()
      tag?.remove()
      const to = aim
      point(null)
      aim = to
      cv.guides([])
      cv.sketch(null)
      if (!moved) { if (keep) tapped() }
      else if (keep) drop()
      else set({ dragging: [], ...(mode === 'box' && { selected: was }) })
      cv.hold(null)
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return
      at = ev
      if (moved && mode !== 'pan') apply()
      finish(true)
    }
    const cancel = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) finish(false) }
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      finish(false)
    }
    stop?.(false)
    stop = finish
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', cancel)
    addEventListener('keydown', key, true)
  }

  const pinching = (e: PointerEvent) => {
    if (!pinch || !fingers.has(e.pointerId)) return
    const [a0, b0] = [...fingers.values()]
    fingers.set(e.pointerId, e)
    const [a, b] = [...fingers.values()]
    const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
    const r = cv.area()
    cv.pan((a.clientX + b.clientX - a0.clientX - b0.clientX) / 2, (a.clientY + b.clientY - a0.clientY - b0.clientY) / 2)
    cv.zoomTo((cv.V.tz * d) / pinch, (a.clientX + b.clientX) / 2 - r.l, (a.clientY + b.clientY) / 2 - r.t, true)
    pinch = d
  }
  const gone = (e: PointerEvent) => {
    fingers.delete(e.pointerId)
    if (fingers.size < 2) pinch = 0
  }

  const twice = (e: MouseEvent) => {
    const t = e.target as Element
    if (t.closest('.hud > *, .beside, button, a, textarea, input, [data-port]')) return
    const id = t.closest<HTMLElement>('[data-spot]')?.dataset.spot
    if (id) return set({ ...CALM, editing: id, focus: id, selected: [id] })
    const line = t.closest('[data-wire]')?.getAttribute('data-wire')
    if (line) return set({ ...CALM, lines: [line], labeling: line })
    const p = cv.toWorld(e.clientX, e.clientY)
    think([], { x: p.x - W / 2, y: p.y - 30 })
  }
  const quietMenu = (e: MouseEvent) => {
    if (!(e.target as Element).closest('textarea, input')) e.preventDefault()
  }
  const blur = () => setSpace(false, root)

  root.addEventListener('wheel', wheel, { passive: false })
  root.addEventListener('pointerdown', down)
  root.addEventListener('dblclick', twice)
  root.addEventListener('contextmenu', quietMenu)
  addEventListener('pointermove', pinching)
  addEventListener('pointerup', gone)
  addEventListener('pointercancel', gone)
  const up = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false, root) }
  addEventListener('blur', blur)
  addEventListener('keyup', up)
  return () => {
    stop?.(false)
    root.removeEventListener('wheel', wheel)
    root.removeEventListener('pointerdown', down)
    root.removeEventListener('dblclick', twice)
    root.removeEventListener('contextmenu', quietMenu)
    removeEventListener('pointermove', pinching)
    removeEventListener('pointerup', gone)
    removeEventListener('pointercancel', gone)
    removeEventListener('blur', blur)
    removeEventListener('keyup', up)
    space = false
  }
}
