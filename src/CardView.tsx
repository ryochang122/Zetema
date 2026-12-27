import type { useDraggable } from '@dnd-kit/core'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { memo, useState, type ReactNode } from 'react'
import { INBOX, KINDS, type Card, type Kind } from '../shared/types'
import { api } from './api'
import { revive } from './links'
import { assign, checkOf, original, questionOf } from './checks'
import { columnOf, UNUSED, updateCard } from './model'
import { isTable, rowsFor, rowsOf, tableTab, toggleRow } from './tabledesk'
import { cancelNew, commit, dropped, get, importUrl, moveTo, openResource, openSource, remove, set, targets, used, useS, writeNext } from './state'
import { AutoText, composing, MenuButton, type Item } from './ui'

export function select(id: string, add: boolean) {
  const { selected } = get()
  const has = selected.includes(id)
  set({
    focus: id,
    selected: add ? (has ? selected.filter((x) => x !== id) : [...selected, id]) : has && selected.length === 1 ? [] : [id],
  })
}

export function setKind(ids: string[], kind: Kind) {
  let doc = get().doc!
  for (const id of ids) doc = updateCard(doc, id, { kind })
  commit(doc)
}

const NEXT: Record<Kind, Kind> = { view: 'fact', fact: 'memo', memo: 'view', ai: 'fact' }
export const cycleKind = () => {
  const ids = targets()
  if (ids.length) setKind(ids, NEXT[get().doc!.cards[ids[0]].kind])
}

/** AIが挙げたページを資料として開く。まだなければ取り込む。 */
export function check(url: string) {
  const r = get().doc!.resources.find((x) => x.url === url)
  if (r) openResource(r.id)
  else void importUrl(url)
}

export function menu(card: Card): Item[] {
  const { doc, selected, view } = get()
  const plan = view === 'plan'
  const to = plan ? (doc!.plan?.chapters ?? []).map((c) => ({ id: c.id, text: c.title || '名前のない章' })) : doc!.questions
  const ids = selected.includes(card.id) ? targets() : [card.id]
  const home = plan ? undefined : columnOf(doc!, card.id)
  const mine = checkOf(doc!, card.id)?.check.id
  const many = ids.length > 1 ? `${ids.length}枚を` : ''
  return [
    { label: '書き直す', hint: 'Enter', run: () => set({ editing: card.id, focus: card.id }) },
    ...(card.source ? [{ label: '原文を開く', hint: 'O', run: () => openSource(card) }] : []),
    ...(card.refs ?? []).map((x) => ({ label: `「${x.title}」を読んで確かめる`, run: () => check(x.url) })),
    ...(questionOf(doc!, home)?.checks ?? []).map((c, i) => ({ label: `確かめること：${c.text}`, on: c.id === mine, gap: i === 0, run: () => { commit(assign(get().doc!, ids, home!, c.id === mine ? null : c.id)); used('checks') } })),
    ...to.map((q, i) => ({
      label: `${many}「${q.text || '名前のない問い'}」へ移す`, hint: i < 9 ? String(i + 1) : undefined, gap: i === 0, run: () => moveTo(q.id, ids),
    })),
    ...(!plan && isTable(doc!) ? rowsOf(doc!).map((r, i) => ({ label: `${r.text}の材料`, on: ids.every((id) => rowsFor(doc!, doc!.cards[id]).includes(r.id)), gap: i === 0, run: () => commit(toggleRow(get().doc!, ids, r.id)) })) : []),
    { label: plan ? `${many}「まだ使っていない材料」へ戻す` : `${many}未整理へ移す`, hint: '0', run: () => moveTo(plan ? UNUSED : INBOX, ids) },
    ...(['fact', 'view', 'memo'] as Kind[]).map((k, i) => ({ label: KINDS[k], on: card.kind === k, gap: i === 0, run: () => setKind(ids, k) })),
    { label: `${many}消す`, hint: '⌫', danger: true, gap: true, run: () => remove(ids) },
  ]
}

/** lineは、章の中に行として並べる時の詰めた形 */
export const CardView = memo(function CardView({ card, col, line }: { card: Card; col: string; line?: boolean }) {
  const editing = useS((s) => s.editing === card.id)
  const drag = useSortable({ id: card.id, data: { type: 'card', col }, disabled: editing })
  return <Slot card={card} drag={drag} main flip editing={editing} className={line ? 'line' : ''} style={{ transform: CSS.Translate.toString(drag.transform), transition: drag.transition }} />
})

type Drag = Pick<ReturnType<typeof useDraggable>, 'setNodeRef' | 'attributes' | 'listeners' | 'isDragging'>

/** 選ぶ、つかむ、書き直すができる1枚。mainは、同じ材料が何か所かに出る時の、キー操作を受ける1枚 */
export function Slot({ as: As = 'li', card, drag, main, flip, editing, className, style, ...face }: { as?: 'li' | 'div'; card: Card; drag: Drag; main: boolean; flip?: boolean; editing: boolean; className: string; style?: React.CSSProperties } & Omit<React.ComponentProps<typeof Face>, 'card' | 'still'>) {
  const selected = useS((s) => s.selected.includes(card.id))
  const focused = useS((s) => s.focus === card.id) && main
  const held = useS((s) => s.dragging.includes(card.id))
  const { setNodeRef, attributes, listeners, isDragging } = drag
  return (
    <As
      ref={setNodeRef}
      data-flip={flip ? card.id : undefined}
      data-card={main ? card.id : undefined}
      {...attributes}
      {...listeners}
      role="group"
      aria-roledescription={undefined}
      aria-disabled={undefined}
      aria-label={`${KINDS[card.kind]}、${card.text.slice(0, 60)}${selected ? '、選択中' : ''}`}
      tabIndex={focused ? 0 : -1}
      className={`card${className ? ` ${className}` : ''}${selected ? ' sel' : ''}${focused ? ' cur' : ''}${isDragging || held ? ' hole' : ''}`}
      style={style}
      onClick={(e) => {
        if (!editing) select(card.id, e.metaKey || e.ctrlKey || e.shiftKey)
      }}
      onDoubleClick={() => set({ editing: card.id, focus: card.id })}
      onFocus={(e) => {
        if (e.target === e.currentTarget && get().focus !== card.id) set({ focus: card.id })
      }}
    >
      {editing ? <Editor card={card} /> : <Face card={card} {...face} />}
    </As>
  )
}

/** 板では、考察の番号、操作、根拠の行を差し替えて使う。 */
export function Face({ card, still, tag, items, foot, note, children }: { card: Card; still?: boolean; tag?: ReactNode; note?: ReactNode; items?: () => Item[]; foot?: ReactNode; children?: ReactNode }) {
  return (
    <>
      <div className="card-head">
        {tag ?? <span className={`tag ${card.kind}`}>{KINDS[card.kind]}</span>}
        {note}
        <Badge id={card.id} />
        {card.who && <span className="who">{card.who}</span>}
        {!still && (
          <span className="card-more">
            <MenuButton label={`材料「${card.text.slice(0, 20) || '写真'}」の操作`} items={items ?? (() => menu(card))} />
          </span>
        )}
      </div>
      {card.imageId && <img src={api.raw(card.imageId)} alt={card.text || card.source?.title || '写真'} draggable={false} />}
      {(card.text || !card.imageId) && <p className="card-text">{card.text || <span className="empty">まだ何も書いていません</span>}</p>}
      {original(card) && <p className="k-orig" lang="en" title={card.source!.quote}>{card.source!.quote}</p>}
      {children}
      {foot}
      {(card.source || card.kind === 'ai') && (
        <p className="meta">
          {card.source ? (
            <>
              <span className="src">
                {card.source.file ?? card.source.title}
                {card.source.page ? ` ${card.source.page}ページ` : ''}
                {card.source.line ? ` ${card.source.line}行目` : ''}
                {card.ja ? '・訳はAI' : ''}
              </span>
              <button type="button" className="link" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openSource(card) }}>
                原文を開く
              </button>
            </>
          ) : (
            <>
              <span className="src">{card.refs ? 'AIが挙げたページ' : '出典なし。使う前に確かめる'}</span>
              {card.refs?.slice(0, 1).map((x) => (
                <button key={x.url} type="button" className="link" tabIndex={-1} title={x.title} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); check(x.url) }}>
                  読んで確かめる
                </button>
              ))}
            </>
          )}
        </p>
      )}
    </>
  )
}

/** 当たっている、確かめることの番号 */
function Badge({ id }: { id: string }) {
  const n = useS((s) => (s.doc && s.view === 'desk' ? checkOf(s.doc, id)?.n : undefined))
  return n ? <span className="k-badge" title={`確かめること${n}の材料`} aria-label={`確かめること${n}の材料`}>{n}</span> : null
}

export function Editor({ card }: { card: Card }) {
  const [text, setText] = useState(card.text)
  const [who, setWho] = useState(card.who ?? '')
  const done = (keep: boolean) => {
    const s = get()
    if (s.editing !== card.id || !s.doc?.cards[card.id]) return
    const t = keep ? text.trim() : card.text
    // 押し間違えて文を失わないよう、変えた後のEscは、使い直せるようにする。
    const typed = text.trim()
    if (!keep && typed && typed !== card.text) {
      const at = s.doc
      if (!card.text && !card.imageId) { if (!cancelNew(card.id)) remove([card.id]) }
      else set({ editing: null })
      return dropped(() => {
        const now = get().doc
        if (now?.id !== at.id) return
        if (now.cards[card.id]) commit(updateCard(now, card.id, { text: typed }))
        else commit(revive(now, at, card.id, typed), { focus: card.id })
      })
    }
    if (!t && !card.imageId) return void ((!card.text && cancelNew(card.id)) || remove([card.id]))
    const same = t === card.text && who.trim() === (card.who ?? '')
    if (!keep || same) set({ editing: null })
    else commit(updateCard(s.doc, card.id, { text: t, who: who.trim() || undefined }), { editing: null })
  }
  return (
    <div
      className="editor"
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) done(true)
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (composing(e)) return
        if (e.key === 'Escape') done(false)
        // 表では、Tabで決めて隣のマスへ進む。欄が2つある材料では、先に次の欄へ移る。
        const cell = e.key === 'Tab' && card.kind === 'memo' && e.currentTarget.closest<HTMLElement>('[data-cell]')?.dataset.cell
        if (cell && tableTab(get().doc!, cell, e.shiftKey)) {
          e.preventDefault()
          done(true)
          writeNext(cell, e.shiftKey)
        }
        if (e.key === 'Enter' && !e.shiftKey && (e.target instanceof HTMLInputElement || !e.altKey)) {
          e.preventDefault()
          done(true)
        }
      }}
    >
      <AutoText autoFocus aria-label="材料の文" value={text} onChange={setText} placeholder="気づいたことを書く" onFocus={(e) => e.target.setSelectionRange(text.length, text.length)} />
      {card.kind !== 'memo' && <input aria-label="誰の記述か" value={who} onChange={(e) => setWho(e.target.value)} placeholder="誰の記述か" />}
      <p className="meta">Enterで決定、Shift + Enterで改行{card.kind === 'memo' && isTable(get().doc!) && get().view === 'desk' && columnOf(get().doc!, card.id) !== INBOX && '、Tabで隣のマスへ'}</p>
    </div>
  )
}
