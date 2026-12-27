import { useDroppable } from '@dnd-kit/core'
import { horizontalListSortingStrategy, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { INBOX, type Inquiry, type Question } from '../shared/types'
import { Board, useNativeDrop } from './Board'
import { CardView } from './CardView'
import { Checks, Guess } from './ChecksView'
import { ScoutView } from './ScoutView'
import { gistOf } from './gist'
import { isTable } from './tabledesk'
import { TableDesk } from './TableView'
import { Answer, GistCards } from './GistView'
import { Icon } from './icons'
import { moveCards, moveQuestion, removeQuestion } from './model'
import { ask, commit, foldAll, get, newMemo, newQuestion, openBoard, set, showLeads, talkFor, toast, toggleFlat, undo, useS } from './state'
import { composing, MenuButton } from './ui'

export function Desk({ doc }: { doc: Inquiry }) {
  if (isTable(doc) && !doc.scout?.on) return <TableDesk doc={doc} />
  return (
    <Board
      doc={doc}
      columns={doc.columns}
      row={INBOX}
      groups={doc.questions}
      move={(ids, to, i) => moveCards(doc, ids, to, i)}
      moveGroup={(id, to) => moveQuestion(doc, id, to)}
    >
      {(cols, dragging) => (
        <div className={`desk${dragging ? ' grabbing' : ''}`}>
          {doc.scout?.on ? <ScoutView doc={doc} /> : doc.questions.length === 0 ? (
            <Start doc={doc} />
          ) : (
            <div className="columns">
              <SortableContext items={doc.questions.map((q) => `q:${q.id}`)} strategy={horizontalListSortingStrategy}>
                {doc.questions.map((q, i) => (
                  <Column key={q.id} q={q} n={i + 1} ids={cols[q.id] ?? []} doc={doc} />
                ))}
              </SortableContext>
            </div>
          )}
          {!doc.scout?.on && <Inbox ids={cols[INBOX]} doc={doc} />}
        </div>
      )}
    </Board>
  )
}

function Cards({ ids, doc, col, at, row }: { ids: string[]; doc: Inquiry; col: string; at: number | null; row?: boolean }) {
  const mark = <li key="mark" className="insert" aria-hidden="true" />
  const out: ReactNode[] = ids.map((id) => doc.cards[id] && <CardView key={id} card={doc.cards[id]} col={col} />)
  if (at !== null) out.splice(at, 0, mark)
  return (
    <SortableContext items={ids} strategy={row ? horizontalListSortingStrategy : verticalListSortingStrategy}>
      <ul className={row ? 'row-cards' : 'col-cards'}>{out}</ul>
    </SortableContext>
  )
}

function Column({ q, n, ids, doc }: { q: Question; n: number; ids: string[]; doc: Inquiry }) {
  const editing = useS((s) => s.editingQuestion === q.id)
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging, isOver } = useSortable({
    id: `q:${q.id}`, data: { type: 'col', col: q.id }, disabled: { draggable: editing },
  })
  const [at, drop] = useNativeDrop(q.id, false)
  const opened = useS((s) => s.opened)
  const flats = useS((s) => s.flats)
  // つかんでいる間も元の場所を見せておくので、運ぶ途中の並びは使わない。
  const g = useMemo(() => gistOf(doc, q.id, opened, flats), [doc, q.id, opened, flats])
  const ideas = !!g || flats.includes(q.id) && !!gistOf(doc, q.id, [], [])
  const hot = useS((s) => !!s.dragging.length && !!s.cols?.[q.id]?.includes(s.dragging[0]))
  const now = useS((s) => s.about === q.id) && doc.questions.length > 1
  return (
    <section
      ref={setNodeRef}
      aria-current={now || undefined}
      onPointerDownCapture={() => { if (get().about !== q.id) set({ about: q.id }) }}
      onFocusCapture={() => { if (!editing && get().about !== q.id) set({ about: q.id }) }}
      data-flip={`q:${q.id}`}
      data-col={q.id}
      aria-label={q.text || '新しい問い'}
      className={`column${now ? ' k-now' : ''}${hot || at !== null || (isOver && !isDragging && !!ids.length && hot) ? ' hot' : ''}${isDragging ? ' col-hole' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...drop}
    >
      <header className="col-head" ref={setActivatorNodeRef} {...(editing ? {} : listeners)}>
        {editing ? (
          <QuestionInput q={q} />
        ) : (
          <h2 onDoubleClick={() => set({ editingQuestion: q.id })}>{q.text}</h2>
        )}
        <button type="button" className="icon-btn open-board" aria-label={`「${q.text}」を板で深める`} title="板で深める。材料をつなぎ、考察を書く" onPointerDown={(e) => e.stopPropagation()} onClick={() => openBoard(q.id)}><Icon name="board" /></button>
        {n <= 9 && <kbd title={`${n}キーで、選んだ材料をここへ移す`}>{n}</kbd>}
        <MenuButton
          label={`「${q.text}」の操作`}
          items={() => [
            { label: '板で深める', run: () => openBoard(q.id) },
            ...(ideas ? [{ label: g ? '材料をすべて並べて見る' : '考察でまとめて見る', gap: true, run: () => toggleFlat(q.id) }] : []),
            ...(g ? [{ label: 'すべて開く', run: () => foldAll(q.id, true) }, { label: 'すべて閉じる', run: () => foldAll(q.id, false) }] : []),
            { label: '問いを書き直す', run: () => set({ editingQuestion: q.id }) },
            { label: 'ここにメモを書く', hint: 'N', run: () => newMemo(q.id) },
            { label: 'この問いをAIと調べる', run: () => { set({ about: q.id }); void ask(`「${q.text}」について、今ある材料から言えることと、足りないことを教えて。必要ならWebで調べて。`, `「${q.text}」を一緒に調べて`, undefined, { q: q.id, mode: 'survey', talk: talkFor(q.id) }) } },
            { label: q.guess ? '予想を直す' : '予想を書いておく', run: () => dispatchEvent(new CustomEvent('write-guess', { detail: q.id })) },
            { label: 'この問いの手がかりを見る', run: () => showLeads(q.id) },
            ...(n > 1 ? [{ label: '左へ動かす', gap: true, run: () => commit(moveQuestion(get().doc!, q.id, n - 2)) }] : []),
            ...(n < doc.questions.length ? [{ label: '右へ動かす', gap: n === 1, run: () => commit(moveQuestion(get().doc!, q.id, n)) }] : []),
            {
              label: '問いを消す', danger: true, gap: true,
              run: () => {
                commit(removeQuestion(get().doc!, q.id))
                toast(ids.length ? `問いを消しました。材料${ids.length}枚は未整理に戻しました` : '問いを消しました', { undo })
              },
            },
          ]}
        />
      </header>
      <Checks doc={doc} q={q} />
      <Guess q={q} />
      <Answer q={q} ideas={ideas} />
      {!g && !ids.length && at === null && !!q.checks?.length && <p className="hint">材料をここへ運ぶ</p>}
      {g ? <GistCards g={g} doc={doc} q={q.id} first={!q.answer?.trim()} at={at} /> : <Cards ids={ids} doc={doc} col={q.id} at={at} />}
    </section>
  )
}

export function QuestionInput({ q }: { q: Question }) {
  const [text, setText] = useState(q.text)
  const done = (keep: boolean) => {
    const s = get()
    if (s.editingQuestion !== q.id) return
    const t = keep ? text.trim() : q.text
    if (!t && !s.doc!.columns[q.id].length) commit(removeQuestion(s.doc!, q.id), { editingQuestion: null })
    else if (!t || t === q.text) set({ editingQuestion: null })
    else commit({ ...s.doc!, questions: s.doc!.questions.map((x) => (x.id === q.id ? { ...x, text: t } : x)) }, { editingQuestion: null })
  }
  return (
    <input
      autoFocus
      className="q-input"
      aria-label="問い"
      value={text}
      placeholder="小さな問いを書く"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => done(true)}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (composing(e)) return
        if (e.key === 'Enter') done(true)
        if (e.key === 'Escape') done(false)
      }}
    />
  )
}

export function Inbox({ ids, doc }: { ids: string[]; doc: Inquiry }) {
  const { setNodeRef } = useDroppable({ id: 'q:inbox', data: { type: 'inbox', col: INBOX } })
  const [at, drop] = useNativeDrop(INBOX, true)
  const hot = useS((s) => !!s.dragging.length && !!s.cols?.[INBOX]?.includes(s.dragging[0]))
  const ref = useRef<HTMLElement | null>(null)
  return (
    <section
      ref={(el) => {
        ref.current = el
        setNodeRef(el)
      }}
      data-col={INBOX}
      aria-label="未整理"
      className={`inbox${hot || at !== null ? ' hot' : ''}`}
      {...drop}
    >
      <header>
        <h2>未整理</h2>
        {ids.length > 0 && <span className="n">{ids.length}枚</span>}
        <kbd title="0キーで、選んだ材料をここへ移す">0</kbd>
        <span className="meta">どの問いに置くかは、後で決められます</span>
        {/* 表では、列の右端で足す。 */}
        {!(isTable(doc) && doc.questions.length > 0) && <button type="button" className="btn text" onClick={() => newQuestion()}>
          <Icon name="plus" />
          問いを足す<kbd>Q</kbd>
        </button>}
        <button type="button" className="btn text" onClick={() => newMemo(INBOX)}>
          <Icon name="plus" />
          メモを書く<kbd>N</kbd>
        </button>
      </header>
      <Cards ids={ids} doc={doc} col={INBOX} at={at} row />
    </section>
  )
}

function Start({ doc }: { doc: Inquiry }) {
  const [text, setText] = useState('')
  const waiting = useS((s) => !!s.streaming)
  return (
    <div className="start">
      <h2>まず、小さな問いに分ける</h2>
      <p>「{doc.title}」に答えるために、先に分かっておきたいことは何ですか。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (text.trim()) newQuestion(text.trim(), e.currentTarget.getBoundingClientRect())
        }}
      >
        <input
          autoFocus
          className="field"
          aria-label="小さな問い"
          placeholder="小さな問いを書いて、Enter"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && composing(e)) e.preventDefault()
          }}
        />
        <button className="btn primary" disabled={!text.trim()}>足す</button>
      </form>
      <button
        type="button"
        className="btn"
        disabled={waiting}
        onClick={() => void ask('この問いに答えるために、先に調べるとよい小さな問いを4つ提案して。それぞれ「? 」で始まる短い一行で書いて。今回だけは4つまで書いてよい。前置きは一文だけ。', '小さな問いへの分け方を提案して', undefined, { mode: 'ask' })}
      >
        AIに分け方を提案してもらう
      </button>
      <p className="k-or">まだ何を知りたいか決まっていない時は<button type="button" className="btn text" onClick={() => commit({ ...get().doc!, scout: { ...get().doc!.scout, on: true } })}>下見から始める</button></p>
    </div>
  )
}
