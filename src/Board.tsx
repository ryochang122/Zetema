import {
  type Active, closestCenter, defaultDropAnimationSideEffects, DndContext, DragOverlay, MeasuringStrategy, PointerSensor, pointerWithin,
  useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { useEffect, useState, type ReactNode } from 'react'
import type { Inquiry } from '../shared/types'
import { Face } from './CardView'
import { assign, questionOf } from './checks'
import { indexAt, read } from './dnd'
import * as flip from './flip'
import { commit, get, importFiles, importUrl, place, set, targets, tellLoose, toast, undo, used, useS } from './state'

/** 考察の下に出る材料は、場所ごとに別の名前でつかむ。元の材料のidは、dataに入っている。 */
export const idOf = (a: Active) => String(a.data.current?.card ?? a.id)

const EASE = 'cubic-bezier(.2,.9,.25,1.12)'

/** 表の机でも、同じ動きで離す。 */
export const DROP = { duration: 320, easing: EASE, sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } }) }

/** 材料は指のある列の中で一番近い材料に、問いの列は列同士だけに反応させる。 */
const collide: CollisionDetection = (a) => {
  const type = a.active.data.current?.type
  if (type === 'col') {
    return closestCenter({ ...a, droppableContainers: a.droppableContainers.filter((c) => c.data.current?.type === 'col') })
  }
  // 確かめることの上では、列ではなく、その行に反応させる。
  const row = pointerWithin({ ...a, droppableContainers: a.droppableContainers.filter((c) => c.data.current?.type === 'check') })[0]
  if (row) return [row]
  const cols = a.droppableContainers.filter((c) => !['card', 'check'].includes(c.data.current?.type))
  const hit = pointerWithin({ ...a, droppableContainers: cols })[0] ?? closestCenter({ ...a, droppableContainers: cols })[0]
  if (!hit) return []
  const col = a.droppableContainers.find((c) => c.id === hit.id)?.data.current?.col
  const cards = a.droppableContainers.filter((c) => c.data.current?.type === 'card' && c.data.current.col === col)
  return cards.length ? closestCenter({ ...a, droppableContainers: cards }) : [hit]
}

interface BoardProps {
  doc: Inquiry
  /** 材料の置き場ごとの並び */
  columns: Record<string, string[]>
  /** 材料が横に並ぶ置き場 */
  row?: string
  /** つかんで並べ替えられる置き場（問いの列、章） */
  groups: { id: string; text: string }[]
  move: (ids: string[], to: string, index: number) => Inquiry
  moveGroup: (id: string, to: number) => Inquiry
  children: (columns: Record<string, string[]>, dragging: boolean) => ReactNode
}

/** 材料と、その置き場をドラッグで並べ替える仕組み。広げる机と組み立てる画面の両方で使う。 */
export function Board({ doc, columns, row, groups, move, moveGroup, children }: BoardProps) {
  const cols = useS((s) => s.cols) ?? columns
  const dragging = useS((s) => s.dragging)
  const focus = useS((s) => s.focus)
  const [dragCol, setDragCol] = useState<{ id: string; text: string } | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  useEffect(() => {
    const on = document.activeElement
    if (!focus || get().editing || (on && on !== document.body && !on.closest('[data-card]'))) return
    document.querySelector<HTMLElement>(`[data-card="${focus}"]`)?.focus({ preventScroll: true })
  }, [focus, doc.columns, doc.plan])

  const end = () => {
    set({ cols: null, dragging: [] })
    setDragCol(null)
  }

  const onStart = ({ active }: DragStartEvent) => {
    navigator.vibrate?.(8)
    if (active.data.current?.type === 'col') {
      setDragCol(groups.find((q) => `q:${q.id}` === active.id) ?? null)
      return
    }
    const id = idOf(active)
    const ids = get().selected.includes(id) ? targets() : [id]
    const rest = new Set(ids.filter((x) => x !== id))
    set({
      toast: null,
      dragging: [id, ...rest],
      focus: id,
      cols: Object.fromEntries(Object.entries(columns).map(([k, v]) => [k, v.filter((x) => !rest.has(x))])),
    })
  }

  const onOver = ({ active, over }: DragOverEvent) => {
    const now = get().cols
    if (!over || !now || over.data.current?.type === 'check' || active.data.current?.type !== 'card') return
    const to = over.data.current?.col as string
    const id = idOf(active)
    const from = Object.keys(now).find((k) => now[k].includes(id))!
    if (!to || (from === to && active.id === id) || over.id === id) return
    const list = now[to].filter((x) => x !== id)
    let i = list.indexOf(String(over.id))
    if (i < 0) i = list.length
    else {
      const a = active.rect.current.translated
      const past = a && (to === row ? a.left + a.width / 2 > over.rect.left + over.rect.width / 2 : a.top + a.height / 2 > over.rect.top + over.rect.height / 2)
      if (past) i++
    }
    set({ cols: { ...now, [from]: now[from].filter((x) => x !== id), [to]: [...list.slice(0, i), id, ...list.slice(i)] } })
  }

  const onEnd = ({ active, over }: DragEndEvent) => {
    if (active.data.current?.type === 'col') {
      const to = groups.findIndex((q) => `q:${q.id}` === over?.id)
      const id = String(active.id).slice(2)
      setDragCol(null)
      if (to >= 0 && groups[to].id !== id) commit(moveGroup(id, to))
      return
    }
    const now = get().cols
    const ids = get().dragging
    const id = idOf(active)
    const col = now && Object.keys(now).find((k) => now[k].includes(id))
    if (!now || !col || !over) return end()
    // 考察でまとめた列の中では並びを変えないので、元の列で離した時は何も動かさない。
    if (over.data.current?.type === 'check') {
      const { col: q, check } = over.data.current
      const done = assign(doc, Object.values(columns).flat().filter((x) => ids.includes(x)), q, check)
      end()
      commit(done, { cols: null, dragging: [], selected: [] })
      used('checks')
      const goal = questionOf(done, q)?.checks?.find((c) => c.id === check)
      return void toast(`「${goal?.text}」の材料にしました`, { undo })
    }
    if (over.data.current?.type === 'col' && columns[col].includes(id)) return end()
    const at = now[col].indexOf(String(over.id))
    const index = at < 0 ? now[col].indexOf(id) : at
    const s = new Set(ids)
    const sorted = Object.values(columns).flat().filter((x) => s.has(x))
    const next = move(sorted, col, index)
    if (JSON.stringify([next.columns, next.plan]) === JSON.stringify([doc.columns, doc.plan])) return end()
    const r = active.rect.current.translated
    if (r) flip.from(active.id === id ? ids.slice(1) : ids, new DOMRect(r.left, r.top, r.width, r.height))
    commit(next, { cols: null, dragging: [], selected: [] })
    tellLoose(doc, next)
  }

  const lead = dragging[0] ? doc.cards[dragging[0]] : undefined
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collide}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={onStart}
      onDragOver={onOver}
      onDragEnd={onEnd}
      onDragCancel={end}
      accessibility={{ screenReaderInstructions: { draggable: '' }, announcements: { onDragStart: () => '', onDragOver: () => '', onDragEnd: () => '', onDragCancel: () => '' } }}
    >
      {children(cols, dragging.length > 0 || !!dragCol)}
      <DragOverlay
        zIndex={60}
        dropAnimation={DROP}
      >
        {lead ? (
          <div className={`card lifted${dragging.length > 1 ? ' stack' : ''}`}>
            <Face card={lead} still />
            {dragging.length > 1 && <span className="count">{dragging.length}</span>}
          </div>
        ) : dragCol ? (
          <div className="col-head lifted-col">{dragCol.text}</div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

/** 資料の文、AIの返事、ほかのアプリの文やファイルを受け取る場所 */
export function useNativeDrop(col: string, row: boolean, rows?: string[]) {
  const [at, setAt] = useState<number | null>(null)
  const props = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'copy'
      setAt(indexAt(e.currentTarget as HTMLElement, e.clientX, e.clientY, row))
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setAt(null)
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      e.stopPropagation()
      // 表のマスでは、列の中の位置と数え方が違うので、最後に足す。
      const i = rows ? undefined : at ?? undefined
      const own = rows?.length ? { rows } : {}
      setAt(null)
      const got = read(e)
      const rect = new DOMRect(e.clientX - 40, e.clientY - 20, 220, 60)
      getSelection()?.removeAllRanges()
      set({ clip: null })
      if (got.card) place([{ ...got.card, ...own }], col, i, rect, true)
      else if (got.files) void importFiles(got.files)
      else if (got.url) void importUrl(got.url)
      else if (got.text) place([{ kind: 'memo', text: got.text, ...own }], col, i, rect, true)
    },
  }
  return [at, props] as const
}

