import { DndContext, DragOverlay, MeasuringStrategy, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { INBOX, type Card, type Inquiry, type Question, type Row } from '../shared/types'
import { DROP, idOf, useNativeDrop } from './Board'
import { Face, Slot } from './CardView'
import { Inbox, QuestionInput } from './Desk'
import { indexAt } from './dnd'
import * as flip from './flip'
import { Answer } from './GistView'
import { Icon } from './icons'
import { moveCards, moveQuestion, removeQuestion } from './model'
import { ask, commit, get, newMemo, newQuestion, openBoard, pasteGrid, set, showLeads, talkFor, targets, tellLoose, toast, undo, used, useS } from './state'
import { addRows, cellOf, lineOf, linesOf, moveRow, putIn, removeRow, renameRow, rowsOf, splitNames } from './tabledesk'
import { composing, InlineEdit, MenuButton } from './ui'

/** 表で整理する机。列の机と同じ操作で動き、違うのは、行（比べるもの）があることだけにする。 */

/** 運んでいる先。rowがnullなら「共通・未定」、colが未整理なら下の置き場 */
interface Goal { col: string; row: string | null; at: number }
/** つかんでいる見出しと、入る順番 */
interface Lift { type: 'col' | 'row'; id: string; from: number; to: number }
const same = (a: Goal | null, b: Goal | null) => a?.col === b?.col && a?.row === b?.row && a?.at === b?.at

const collide: CollisionDetection = (a) => {
  if (a.active.data.current?.type !== 'card') return []
  const hit = pointerWithin({ ...a, droppableContainers: a.droppableContainers.filter((c) => c.data.current?.type === 'cell' || c.data.current?.type === 'inbox') })
  // 表の端が未整理の下に隠れている時は、上に見えている未整理を選ぶ。
  return hit.length > 1 ? [hit.find((h) => h.id === 'q:inbox') ?? hit[0]] : hit
}

export function TableDesk({ doc }: { doc: Inquiry }) {
  const dragging = useS((s) => s.dragging)
  const focus = useS((s) => s.focus)
  const [goal, setGoal] = useState<Goal | null>(null)
  const [lift, setLift] = useState<Lift | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  useEffect(() => {
    const on = document.activeElement
    if (!focus || get().editing || (on && on !== document.body && !on.closest('[data-card], .tb-none, .tb-more'))) return
    document.querySelector<HTMLElement>(`[data-card="${focus}"]`)?.focus({ preventScroll: true })
  }, [focus, doc.columns, doc.cards])

  const end = () => { set({ dragging: [] }); setGoal(null); setLift(null) }
  const onStart = ({ active }: DragStartEvent) => {
    navigator.vibrate?.(8)
    const head = active.data.current as { type: string; id: string; at: number }
    if (head.type === 'col' || head.type === 'row') return setLift({ type: head.type, id: head.id, from: head.at, to: head.at })
    const id = idOf(active)
    const ids = get().selected.includes(id) ? targets() : [id]
    set({ toast: null, focus: id, dragging: [id, ...ids.filter((x) => x !== id)] })
  }
  const onMove = ({ active, over }: DragMoveEvent) => {
    const to = over?.data.current
    const r = active.rect.current.translated
    if (lift) {
      if (!r) return
      const col = lift.type === 'col'
      const mid = (b: { left: number; top: number; width: number; height: number }) => (col ? b.left + b.width / 2 : b.top + Math.min(b.height, 52) / 2)
      const n = [...document.querySelectorAll<HTMLElement>(col ? '.tb th[data-col]' : '.tb th[data-row]')].filter((el) => (el.dataset.col ?? el.dataset.row) !== lift.id && mid(el.getBoundingClientRect()) < mid(r)).length
      return n === lift.to ? undefined : setLift({ ...lift, to: n })
    }
    const el = to && r && document.querySelector<HTMLElement>(to.type === 'inbox' ? `[data-col="${INBOX}"]` : `[data-cell="${to.col} ${to.row ?? ''}"]`)
    const next = el ? { col: to!.col as string, row: (to!.row ?? null) as string | null, at: indexAt(el, r!.left + r!.width / 2, r!.top + r!.height / 2, to!.type === 'inbox') } : null
    if (!same(goal, next)) setGoal(next)
  }
  const onEnd = ({ active }: DragEndEvent) => {
    if (lift) {
      end()
      if (lift.to === lift.from) return
      commit(lift.type === 'col' ? moveQuestion(doc, lift.id, lift.to) : moveRow(doc, lift.id, lift.to))
      return toast(`「${nameOf(doc, lift)}」を${lift.type === 'col' ? '左' : '上'}から${lift.to + 1}番目に動かしました`, { undo })
    }
    const ids = get().dragging
    const from = active.data.current?.row as string | null | undefined
    const r = active.rect.current.translated
    end()
    if (!goal || !ids.length) return
    const s = new Set(ids)
    const sorted = Object.values(doc.columns).flat().filter((x) => s.has(x))
    // 並びの位置は、運んでいる材料を抜いた後で数える。
    const list = goal.col === INBOX ? doc.columns[INBOX] : cellOf(doc, goal.col, goal.row)
    const at = goal.at - list.slice(0, goal.at).filter((x) => s.has(x)).length
    const next = goal.col === INBOX ? moveCards(doc, sorted, INBOX, at) : putIn(doc, sorted, goal.col, goal.row, from, at)
    if (JSON.stringify([next.columns, next.cards]) === JSON.stringify([doc.columns, doc.cards])) return
    if (r) flip.from(ids, new DOMRect(r.left, r.top, r.width, r.height))
    commit(next, { selected: [], about: goal.col === INBOX ? get().about : goal.col })
    used('table')
    tellLoose(doc, next)
  }
  const lead = dragging[0] ? doc.cards[dragging[0]] : undefined
  return (
    <DndContext sensors={sensors} collisionDetection={collide} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} onDragStart={onStart} onDragMove={onMove} onDragEnd={onEnd} onDragCancel={end}
      accessibility={{ screenReaderInstructions: { draggable: '' }, announcements: { onDragStart: () => '', onDragOver: () => '', onDragEnd: () => '', onDragCancel: () => '' } }}>
      <div className={`desk${dragging.length || lift ? ' grabbing' : ''}`}>
        {doc.questions.length ? <Table doc={doc} goal={goal} lift={lift} /> : <Start doc={doc} />}
        <Inbox ids={doc.columns[INBOX]} doc={doc} />
      </div>
      <DragOverlay zIndex={60} dropAnimation={DROP}>
        {lift ? <div className="tb-lift">{nameOf(doc, lift)}</div> : lead ? <div className={`card lifted${dragging.length > 1 ? ' stack' : ''}`}><Face card={lead} still />{dragging.length > 1 && <span className="count">{dragging.length}</span>}</div> : null}
      </DragOverlay>
    </DndContext>
  )
}

const nameOf = (d: Inquiry, l: Lift) => (l.type === 'col' ? d.questions : rowsOf(d)).find((x) => x.id === l.id)?.text ?? ''
/** 落ちる所に出す線。並びの前か後ろかを返す。 */
const lineAt = (l: Lift | null, type: Lift['type'], i: number) => (!l || l.type !== type || l.to === l.from || l.to !== i ? undefined : l.to < l.from ? 'before' : 'after')

function Table({ doc, goal, lift }: { doc: Inquiry; goal: Goal | null; lift: Lift | null }) {
  const rows = rowsOf(doc)
  const moving = useS((s) => s.dragging.length > 0)
  // 運んでいる間は、行を決めずに置ける場所も出す。
  const loose = linesOf(doc).includes(null)
  const wrap = useRef<HTMLDivElement>(null)
  // 固定した見出しの下に、まだ続きがあることを影で示す。
  const onScroll = () => {
    const el = wrap.current
    if (!el) return
    el.toggleAttribute('data-x', el.scrollLeft > 1)
    el.toggleAttribute('data-y', el.scrollTop > 1)
  }
  useEffect(() => {
    onScroll()
    const see = new ResizeObserver(onScroll)
    see.observe(wrap.current!)
    see.observe(wrap.current!.firstElementChild!)
    return () => see.disconnect()
  }, [])
  // 今いるマスの列の見出しに印を付ける。行は、CSSだけで付けられる。
  const mark = (t: EventTarget | null) => {
    const q = t instanceof Element ? t.closest('td')?.dataset.q : undefined
    for (const th of wrap.current?.querySelectorAll<HTMLElement>('th[data-col]') ?? []) th.toggleAttribute('data-at', th.dataset.col === q)
  }
  return (
    <div ref={wrap} className="tb-wrap" data-loose={loose || undefined} onScroll={onScroll} onPointerOver={(e) => mark(e.target)} onPointerLeave={() => mark(document.activeElement)} onFocus={(e) => mark(e.target)}>
      <table className="tb">
        <caption className="sr">行は比べるもの、列は小さな問い。矢印キーで、空いたマスも含めて移れます。Enterで書けます。</caption>
        <thead>
          <tr>
            <td className="tb-corner"><span className="meta">比べるもの</span></td>
            {doc.questions.map((q, i) => <Head key={q.id} doc={doc} q={q} n={i + 1} hot={goal?.col === q.id} line={lineAt(lift, 'col', i)} />)}
            <td className="tb-newcol"><button type="button" className="icon-btn" aria-label="小さな問い（列）を足す" title="小さな問い（列）を足す Q" onClick={() => newQuestion()}><Icon name="plus" size={16} /></button></td>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id}>
              <RowHead row={r} i={i} last={i === rows.length - 1} hot={goal?.row === r.id} line={lineAt(lift, 'row', i)} />
              {doc.questions.map((q) => <Cell key={q.id} doc={doc} q={q} row={r} goal={goal} />)}
            </tr>
          ))}
          {(loose || (moving && rows.length > 0)) && (
            <tr className="tb-loose">
              <th scope="row"><b>共通・未定</b><span className="meta">どれにも決めていない材料</span></th>
              {doc.questions.map((q) => <Cell key={q.id} doc={doc} q={q} row={null} goal={goal} />)}
            </tr>
          )}
          <tr className="tb-add">
            <th scope="row"><AddRow first={!rows.length} /></th>
            {!rows.length && <td colSpan={doc.questions.length + 1}><p className="hint">左に比べるものを書くと、行になります。「、」で区切ると、まとめて足せます。</p></td>}
          </tr>
          {rows.length > 0 && (
            <tr className="tb-sum">
              <th scope="row"><b>今の答え</b><span className="meta">比べて分かったこと</span></th>
              {doc.questions.map((q) => <td key={q.id} data-q={q.id} onFocusCapture={() => aim(q.id)}><Answer q={q} ideas /></td>)}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

const aim = (q: string) => { if (get().about !== q) set({ about: q }) }

type Line = 'before' | 'after' | undefined
function Head({ doc, q, n, hot, line }: { doc: Inquiry; q: Question; n: number; hot: boolean; line: Line }) {
  const editing = useS((s) => s.editingQuestion === q.id)
  const now = useS((s) => s.about === q.id) && doc.questions.length > 1
  const count = doc.columns[q.id].length
  // 指では、スクロールと取り違えないよう、「…」のメニューから動かす。
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `col:${q.id}`, data: { type: 'col', id: q.id, at: n - 1 }, disabled: editing || doc.questions.length < 2 })
  return (
    <th ref={setNodeRef} {...listeners} className={`${hot ? 'hot' : ''}${isDragging ? ' lifting' : ''}`} data-line={line} scope="col" data-col={q.id} data-flip={`q:${q.id}`} aria-current={now || undefined} onPointerDownCapture={() => aim(q.id)}>
      <div className="tb-head">
        {editing ? <QuestionInput q={q} /> : <h2 title={q.text} onDoubleClick={() => set({ editingQuestion: q.id })}>{q.text}</h2>}
        {n <= 9 && <kbd title={`${n}キーで、選んだ材料をここへ移す`}>{n}</kbd>}
        <MenuButton label={`「${q.text}」の操作`} items={() => [
          { label: '板で深める', run: () => openBoard(q.id) },
          { label: '問いを書き直す', run: () => set({ editingQuestion: q.id }) },
          { label: 'この問いをAIと調べる', run: () => { aim(q.id); void ask(`「${q.text}」について、今ある材料から言えることと、足りないことを教えて。必要ならWebで調べて。`, `「${q.text}」を一緒に調べて`, undefined, { q: q.id, mode: 'survey', talk: talkFor(q.id) }) } },
          { label: 'この問いの手がかりを見る', run: () => showLeads(q.id) },
          ...(n > 1 ? [{ label: '左へ動かす', gap: true, run: () => commit(moveQuestion(get().doc!, q.id, n - 2)) }] : []),
          ...(n < doc.questions.length ? [{ label: '右へ動かす', gap: n === 1, run: () => commit(moveQuestion(get().doc!, q.id, n)) }] : []),
          { label: '問いを消す', danger: true, gap: true, run: () => { commit(removeQuestion(get().doc!, q.id)); toast(count ? `問いを消しました。材料${count}枚は未整理に戻しました` : '問いを消しました', { undo }) } },
        ]} />
      </div>
    </th>
  )
}

function RowHead({ row, i, last, hot, line }: { row: Row; i: number; last: boolean; hot: boolean; line: Line }) {
  const [editing, setEditing] = useState(false)
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `row:${row.id}`, data: { type: 'row', id: row.id, at: i }, disabled: editing || (last && i === 0) })
  return (
    <th ref={setNodeRef} {...listeners} className={`${hot ? 'hot' : ''}${isDragging ? ' lifting' : ''}`} data-line={line} data-row={row.id} scope="row" data-flip={`r:${row.id}`}>
      <div className="tb-row">
        {editing ? <InlineEdit value={row.text} label="比べるもの" done={(t) => { setEditing(false); if (t?.trim() && t.trim() !== row.text) commit(renameRow(get().doc!, row.id, t.trim())) }} />
          : <b title={row.text} onDoubleClick={() => setEditing(true)}>{row.text}</b>}
        {!editing && <MenuButton label={`「${row.text}」の操作`} items={() => [
          { label: '名前を書き直す', run: () => setEditing(true) },
          ...(i > 0 ? [{ label: '上へ動かす', gap: true, run: () => commit(moveRow(get().doc!, row.id, i - 1)) }] : []),
          ...(!last ? [{ label: '下へ動かす', gap: i === 0, run: () => commit(moveRow(get().doc!, row.id, i + 1)) }] : []),
          { label: '行を消す', danger: true, gap: true, run: () => { commit(removeRow(get().doc!, row.id)); toast(`「${row.text}」の行を消しました。材料は残っています`, { undo }) } },
        ]} />}
      </div>
    </th>
  )
}

function Cell({ doc, q, row, goal }: { doc: Inquiry; q: Question; row: Row | null; goal: Goal | null }) {
  const id = row?.id ?? null
  const ids = cellOf(doc, q.id, id)
  const { setNodeRef } = useDroppable({ id: `cell:${q.id}:${id ?? ''}`, data: { type: 'cell', col: q.id, row: id } })
  const [at, drop] = useNativeDrop(q.id, false, id ? [id] : [])
  const mark = goal?.col === q.id && goal.row === id ? goal.at : at
  const out: ReactNode[] = ids.map((c) => <CellCard key={c} card={doc.cards[c]} q={q.id} row={id} main={lineOf(doc, c) === id} />)
  if (mark !== null) out.splice(mark, 0, <li key="mark" className="insert" aria-hidden="true" />)
  const name = `「${row?.text ?? '共通・未定'}」の「${q.text}」`
  const write = () => { aim(q.id); newMemo(q.id, id ? [id] : []) }
  // 空いたマスにいる間は、前にいた材料を放す。見えていない材料を、キーで消したり動かしたりしない。
  const leave = () => { if (get().focus || get().selected.length) set({ focus: null, selected: [] }) }
  return (
    <td ref={setNodeRef} data-q={q.id} data-cell={`${q.id} ${id ?? ''}`} aria-label={name} className={mark !== null ? 'hot' : undefined} onPointerDownCapture={() => aim(q.id)} onFocusCapture={() => aim(q.id)} {...drop}>
      {out.length > 0 && <ul>{out}</ul>}
      {ids.length ? <button type="button" className="tb-more" aria-label={`${name}にメモを書く`} title="ここにメモを書く" onFocus={leave} onClick={write}><Icon name="plus" size={16} /></button>
        : mark === null && <button type="button" className="tb-none" aria-label={`${name}は、まだ材料がありません。メモを書く`} title="押すと、ここにメモを書けます" onFocus={leave} onClick={write}>{id ? 'まだ' : ''}<Icon name="plus" size={16} /></button>}
    </td>
  )
}

/** 2つの行に当てはまる材料は、どちらのマスにも出す。キーで動かすのは、上の行の1枚 */
const CellCard = memo(function CellCard({ card, q, row, main }: { card: Card; q: string; row: string | null; main: boolean }) {
  const editing = useS((s) => s.editing === card.id) && main
  const drag = useDraggable({ id: `${card.id}@${row ?? ''}`, data: { type: 'card', card: card.id, col: q, row }, disabled: editing })
  return <Slot card={card} drag={drag} main={main} flip={main} editing={editing} className="tb-card" />
})

/** 表計算から写した1列は「、」でつなぎ、表はそのまま表にする。 */
function pasteNames(e: React.ClipboardEvent<HTMLInputElement>, now: string, put: (t: string) => void) {
  const text = e.clipboardData.getData('text/plain')
  if (!now.trim() && pasteGrid(text)) return e.preventDefault()
  const names = text.split(/[\n\t]/).map((t) => t.trim()).filter(Boolean)
  if (names.length < 2) return
  e.preventDefault()
  const { selectionStart: a, selectionEnd: b } = e.currentTarget
  put(now.slice(0, a ?? now.length) + names.join('、') + now.slice(b ?? now.length))
}

function AddRow({ first }: { first: boolean }) {
  const [text, setText] = useState('')
  const add = () => { const names = splitNames(text); if (names.length) commit(addRows(get().doc!, names)); setText('') }
  return (
    <input className="field" aria-label="比べるものを足す" placeholder={first ? '例：シジュウカラ' : '＋ 行を足す'} autoFocus={first} value={text} onChange={(e) => setText(e.target.value)} onBlur={add} onPaste={(e) => pasteNames(e, text, setText)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (composing(e)) return
        if (e.key === 'Enter') { e.preventDefault(); add() }
        if (e.key === 'Escape') { setText(''); e.currentTarget.blur() }
      }} />
  )
}

function Start({ doc }: { doc: Inquiry }) {
  const [rows, setRows] = useState(rowsOf(doc).map((r) => r.text).join('、'))
  const [qs, setQs] = useState('')
  const waiting = useS((s) => !!s.streaming)
  const [a, b] = [splitNames(rows), splitNames(qs)]
  // 右の会話で項目を選ぶとすぐ表になるので、書いた行は、欄を離れた時に残しておく。
  const withRows = () => {
    const now = get().doc!
    const was = rowsOf(now)
    return was.length === a.length && was.every((r) => a.includes(r.text)) ? now : addRows({ ...now, rows: was.filter((r) => a.includes(r.text)) }, a)
  }
  const field = (label: string, hint: string, value: string, put: (t: string) => void, auto = false, leave?: () => void) => (
    <label><b>{label}</b><input autoFocus={auto} className="field" placeholder={hint} value={value} onChange={(e) => put(e.target.value)} onBlur={leave} onPaste={(e) => pasteNames(e, value, put)} onKeyDown={(e) => { if (e.key === 'Enter' && composing(e)) e.preventDefault() }} /></label>
  )
  return (
    <div className="start tb-start">
      <h2>何を、どんな問いで比べますか</h2>
      <p>「、」で区切って、まとめて書けます。表計算の表を、そのまま貼っても始められます。</p>
      <form onSubmit={(e) => {
        e.preventDefault()
        if (!a.length || !b.length) return
        used('table')
        const named = withRows()
        const made = b.map((text) => ({ id: crypto.randomUUID(), text }))
        commit({ ...named, questions: made, columns: { ...named.columns, ...Object.fromEntries(made.map((q) => [q.id, []])) } }, { about: made[0].id })
      }}>
        {field('比べるもの（行）', '例：シジュウカラ、メジロ、ウグイス', rows, setRows, true, () => commit(withRows()))}
        {field('小さな問い（列）', '例：見た目の特徴、鳴き声、見られる場所', qs, setQs)}
        <div className="ways">
          <button className="btn primary" disabled={!a.length || !b.length}>表を作る</button>
          <button type="button" className="btn text" disabled={waiting} onClick={() => void ask(`この問いに答えるために${a.length ? `、${a.join('、')}を` : 'いくつかを'}同じ項目で比べます。比べるとよい項目を4つ提案して。それぞれ「? 」で始まる短い一行（12字まで）で書いて。今回だけは4つまで書いてよい。前置きは一文だけ。`, '比べる項目を提案して', undefined, { mode: 'ask' })}>AIに比べる項目を提案してもらう</button>
        </div>
      </form>
    </div>
  )
}
