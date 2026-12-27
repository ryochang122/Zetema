import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Chapter, Inquiry, NoteKind } from '../shared/types'
import { unwritten } from './article'
import { Board, useNativeDrop } from './Board'
import { CardView } from './CardView'
import { Icon } from './icons'
import { conclusionKey, moveChapter, moveToChapter, planColumns, planFromQuestions, removeChapter, UNUSED, updateChapter } from './model'
import { dropped,
  askPlan, backToDesk, chooseOutline, commit, get, newChapter, newMemo, reveal, set, setView, skipNote, toast, undo, useS, writeConclusion,
} from './state'
import { cellOf, beyond, isTable, planFromTable, rowsOf } from './tabledesk'
import { AutoText, composing, InlineEdit, MenuButton } from './ui'
import { Waiting } from './Waiting'
import { writeChapters } from './writing'

const Cols = createContext<Record<string, string[]>>({})

/** 左の材料から右の章まで、一つのドラッグとしてつながるように包む。 */
export function PlanBoard({ doc, children }: { doc: Inquiry; children: ReactNode }) {
  const chapters = doc.plan?.chapters ?? []
  return (
    <Board
      doc={doc}
      columns={planColumns(doc)}
      groups={chapters.map((c) => ({ id: c.id, text: c.title || '名前のない章' }))}
      move={(ids, to, i) => moveToChapter(doc, ids, to, i)}
      moveGroup={(id, to) => moveChapter(doc, id, to)}
    >
      {(cols) => <Cols value={cols}>{children}</Cols>}
    </Board>
  )
}

function Cards({ doc, col, ids, at, line }: { doc: Inquiry; col: string; ids: string[]; at: number | null; line?: boolean }) {
  const out: ReactNode[] = ids.map((id) => doc.cards[id] && <CardView key={id} card={doc.cards[id]} col={col} line={line} />)
  if (at !== null) out.splice(at, 0, <li key="mark" className="insert" aria-hidden="true" />)
  return (
    <SortableContext items={ids} strategy={verticalListSortingStrategy}>
      <ul className={line ? 'lines' : 'col-cards'}>{out}</ul>
    </SortableContext>
  )
}

const useHot = (col: string) => useS((s) => !!s.dragging.length && !!s.cols?.[col]?.includes(s.dragging[0]))

export function Unused({ doc, hidden }: { doc: Inquiry; hidden: boolean }) {
  const ids = useContext(Cols)[UNUSED] ?? []
  const busy = useS((s) => s.busy)
  const { setNodeRef } = useDroppable({ id: 'q:unused', data: { type: 'inbox', col: UNUSED } })
  const [at, drop] = useNativeDrop(UNUSED, false)
  const hot = useHot(UNUSED)
  const none = !Object.keys(doc.cards).length
  const far = beyond(doc)
  return (
    <section ref={setNodeRef} data-col={UNUSED} className={`unused${hot || at !== null ? ' hot' : ''}`} aria-label="まだ使っていない材料" inert={hidden} {...drop}>
      <header>
        <h2>まだ使っていない材料</h2>
        {ids.length > 0 && <span className="meta">{ids.length}枚</span>}
        <kbd title="0キーで、選んだ材料をここへ戻す">0</kbd>
      </header>
      {busy.map((b, i) => <p key={i} className="loading busy" role="status"><span className="spin" /><span className="meta">{b}</span></p>)}
      {!ids.length && at === null && <p className="hint">{none ? '材料はまだありません。「広げる」で集めると、ここに出ます。' : 'すべての材料を章に使っています。'}</p>}
      <Cards doc={doc} col={UNUSED} ids={ids} at={at} />
      {(far > 0 || doc.plan?.scope?.all) && <button type="button" className="btn small text far" onClick={() => { const d = get().doc!; const { all, ...scope } = d.plan!.scope!; commit({ ...d, plan: { ...d.plan!, scope: all ? scope : { ...scope, all: true } } }) }}>{far > 0 ? `範囲の外の材料も出す（${far}枚）` : '範囲の外の材料を隠す'}</button>}
    </section>
  )
}

export function Chapters({ doc }: { doc: Inquiry }) {
  const cols = useContext(Cols)
  const chapters = doc.plan?.chapters ?? []
  return (
    <div className="chapters">
      {!chapters.length && (isTable(doc) && !doc.plan?.scope && rowsOf(doc).length > 0 && Object.keys(doc.cards).length > 0 ? <Pick doc={doc} /> : <Start doc={doc} />)}
      <SortableContext items={chapters.map((c) => `q:${c.id}`)} strategy={verticalListSortingStrategy}>
        <div className="chapter-list">
          {chapters.map((c, i) => <ChapterView key={c.id} c={c} i={i} last={i === chapters.length - 1} ids={cols[c.id] ?? []} doc={doc} />)}
        </div>
      </SortableContext>
      <div className="add-chapter">
        <button type="button" className="btn text" onClick={newChapter}><Icon name="plus" />章を足す<kbd>Q</kbd></button>
      </div>
    </div>
  )
}

/** 表から記事にする時は、先に範囲を選ぶ。行を選べばそのものの記事に、小さな問いを選べば横に比べる記事になる。 */
function Pick({ doc }: { doc: Inquiry }) {
  const [by, setBy] = useState<'rows' | 'qs' | 'all'>('rows')
  const [on, setOn] = useState<string[]>([])
  const rows = rowsOf(doc)
  const list = by === 'rows' ? rows.map((r) => ({ ...r, n: doc.questions.reduce((n, q) => n + cellOf(doc, q.id, r.id).length, 0) }))
    : by === 'qs' ? doc.questions.map((q) => ({ id: q.id, text: q.text, n: rows.reduce((n, r) => n + cellOf(doc, q.id, r.id).length, 0) })) : []
  const waiting = useS((s) => s.waiting.length > 0)
  const ready = by === 'all' || on.length > 0
  const scope = { [by]: list.map((x) => x.id).filter((id) => on.includes(id)) }
  return (
    <div className="start pick">
      <h2>どの範囲を、1本の記事にしますか</h2>
      <div className="seg" role="radiogroup" aria-label="記事の範囲">
        {([['rows', '比べるものを選ぶ'], ['qs', '小さな問いを選ぶ'], ['all', '全体']] as const).map(([k, name]) => <button key={k} type="button" role="radio" aria-checked={by === k} onClick={() => { setBy(k); setOn([]) }}>{name}</button>)}
      </div>
      <p className="meta">{{ rows: '1つ選ぶと、そのものだけの記事に。2つ以上選ぶと、比べる記事になります。', qs: '選んだ問いの答えを、比べるものの順に並べます。', all: '小さな問いの順に、すべての材料を並べます。' }[by]}</p>
      {list.length > 0 && <div className="pick-list" role="group" aria-label="記事に入れるもの">
        {list.map((x) => <button key={x.id} type="button" className="chip" aria-pressed={on.includes(x.id)} disabled={!x.n} title={x.n ? undefined : 'まだ材料がありません'} onClick={() => setOn(on.includes(x.id) ? on.filter((y) => y !== x.id) : [...on, x.id])}>{x.text}<span className="num">{x.n}枚</span></button>)}
      </div>}
      <div className="ways">
        <button type="button" className="btn primary" disabled={!ready} onClick={() => commit(by === 'all' ? planFromQuestions(doc) : planFromTable(doc, scope))}>章にする</button>
        <button type="button" className="btn text" disabled={!ready || waiting} onClick={() => {
          // 範囲を決めてから頼むので、AIに渡すのも、その範囲の材料だけになる。
          commit({ ...doc, plan: { chapters: [], scope: by === 'all' ? {} : scope } })
          void askPlan('outlines')
        }}>AIに筋を提案してもらう</button>
      </div>
    </div>
  )
}

function Start({ doc }: { doc: Inquiry }) {
  const waiting = useS((s) => s.waiting.includes('outlines'))
  const cards = Object.keys(doc.cards).length
  const scope = doc.plan?.scope
  if (!doc.questions.length && !cards) {
    return (
      <div className="start">
        <h2>まず、材料を広げる</h2>
        <p>章に並べる材料と問いが、まだありません。</p>
        <button type="button" className="btn primary" onClick={() => setView('desk')}>広げるに移る</button>
      </div>
    )
  }
  return (
    <div className="start">
      <h2>材料を、章に組み立てる</h2>
      <p>「{doc.title}」に、どの順番で答えるかを決めます。後からいくらでも並べ替えられます。</p>
      <div className="ways">
        {doc.questions.length > 0 && (
          <button type="button" className="btn primary" onClick={() => commit(scope?.rows || scope?.qs ? planFromTable(doc, scope) : planFromQuestions(doc))}>今の問いの並びのまま章にする</button>
        )}
        {cards > 0 && (
          <button type="button" className={`btn${doc.questions.length ? '' : ' primary'}`} disabled={waiting} onClick={() => void askPlan('outlines')}>AIに筋を提案してもらう</button>
        )}
      </div>
      {scope && <button type="button" className="btn small text" disabled={waiting} onClick={() => { const { plan: _, ...rest } = get().doc!; commit(rest) }}>記事の範囲を選び直す</button>}
      {(waiting || !!doc.advice?.outlines?.length) && <p className="meta">右の「筋の候補」から選ぶと、章立てになります。</p>}
    </div>
  )
}

function ChapterView({ c, i, last, ids, doc }: { c: Chapter; i: number; last: boolean; ids: string[]; doc: Inquiry }) {
  const editing = useS((s) => s.editingQuestion === c.id)
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: `q:${c.id}`, data: { type: 'col', col: c.id } })
  const [at, drop] = useNativeDrop(c.id, false)
  const hot = useHot(c.id)
  const name = c.title || '名前のない章'
  const move = (to: number) => {
    commit(moveChapter(get().doc!, c.id, to))
    requestAnimationFrame(() => reveal(`q:${c.id}`))
  }
  return (
    <section
      ref={setNodeRef}
      data-flip={`q:${c.id}`}
      data-col={c.id}
      aria-label={`${i + 1}章 ${name}`}
      className={`chapter${hot || at !== null ? ' hot' : ''}${isDragging ? ' col-hole' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...drop}
    >
      <header>
        <button type="button" ref={setActivatorNodeRef} className="icon-btn grip" tabIndex={-1} aria-label={`「${name}」をつかんで動かす`} title="つかんで章を動かす" {...listeners}><Icon name="grip" /></button>
        {i < 9 && <kbd title={`${i + 1}キーで、選んだ材料をここへ移す`}>{i + 1}</kbd>}
        {editing ? (
          <InlineEdit value={c.title} label="章の題名" placeholder="この章で答えること" done={(t) => {
            const title = t?.trim() ?? c.title
            const d = get().doc!
            if (!title && !c.cards.length && !c.conclusion) commit(removeChapter(d, c.id), { editingQuestion: null })
            else commit(title && title !== c.title ? updateChapter(d, c.id, { title }) : d, { editingQuestion: null })
          }} />
        ) : (
          <h2><button type="button" title="題名を変える" onClick={() => set({ editingQuestion: c.id })}>{name}</button></h2>
        )}
        <MenuButton label={`「${name}」の操作`} items={() => [
          { label: '題名を変える', run: () => set({ editingQuestion: c.id }) },
          { label: '結論を書く', run: () => set({ focus: conclusionKey(c.id), editing: conclusionKey(c.id) }) },
          { label: 'ここにメモを書く', run: () => newMemo(c.id) },
          ...(i > 0 ? [{ label: '上へ動かす', gap: true, run: () => move(i - 1) }] : []),
          ...(!last ? [{ label: '下へ動かす', gap: i === 0, run: () => move(i + 1) }] : []),
          {
            label: '章を消す', danger: true, gap: true,
            run: () => {
              commit(removeChapter(get().doc!, c.id))
              toast(ids.length ? `章を消しました。材料${ids.length}枚は「まだ使っていない材料」に戻しました` : '章を消しました', { undo })
            },
          },
        ]} />
      </header>
      <Cards doc={doc} col={c.id} ids={ids} at={at} line />
      {!ids.length && at === null && <p className="hint none">この章の材料をここへ運ぶ</p>}
      <Conclusion c={c} />
      <Drafts c={c} doc={doc} empty={!ids.length} />
    </section>
  )
}

function Conclusion({ c }: { c: Chapter }) {
  const key = conclusionKey(c.id)
  const editing = useS((s) => s.editing === key)
  const focused = useS((s) => s.focus === key)
  return (
    <div className="mine-line">
      <span className="label" id={`l-${c.id}`}>自分の結論</span>
      {editing ? (
        <ConclusionInput c={c} />
      ) : (
        <button
          type="button"
          data-card={key}
          tabIndex={focused ? 0 : -1}
          aria-labelledby={`l-${c.id} v-${c.id}`}
          className={`conclusion${c.conclusion ? '' : ' empty'}`}
          onFocus={() => get().focus !== key && set({ focus: key })}
          onClick={() => set({ editing: key, focus: key, selected: [] })}
        >
          <span id={`v-${c.id}`}>{c.conclusion || 'この章で言いたいことを一文で'}</span>
        </button>
      )}
    </div>
  )
}

function ConclusionInput({ c }: { c: Chapter }) {
  const [text, setText] = useState(c.conclusion)
  const done = (keep: boolean) => {
    if (get().editing !== conclusionKey(c.id)) return
    writeConclusion(c.id, keep ? text.trim() : c.conclusion)
    const typed = text.trim()
    if (!keep && typed && typed !== c.conclusion) dropped(() => writeConclusion(c.id, typed))
  }
  return (
    <AutoText
      autoFocus
      className="conclusion"
      aria-label="自分の結論"
      placeholder="この章で言いたいことを一文で"
      value={text}
      onChange={setText}
      onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
      onBlur={() => done(true)}
      onKeyDown={(e) => {
        if (composing(e)) return
        if (e.key === 'Escape') done(false)
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          done(true)
        }
      }}
    />
  )
}

function Drafts({ c, doc, empty }: { c: Chapter; doc: Inquiry; empty: boolean }) {
  const drafts = doc.advice?.drafts?.[c.id]
  const waiting = useS((s) => s.waiting.includes(c.id))
  const error = useS((s) => s.planErrors[c.id])
  const [open, setOpen] = useState(false)
  if (empty && !drafts) return null
  const ask = () => {
    setOpen(true)
    void askPlan('conclusion', c.id)
  }
  const from = (ids: string[]) => [...new Set(ids.map((id) => doc.cards[id]).filter(Boolean).map((x) => x.who ?? x.source?.file ?? x.source?.title ?? (x.kind === 'memo' ? '自分のメモ' : 'AIの回答')))]
  return (
    <div className="drafts">
      {waiting ? (
        <Waiting id={c.id} text="材料から案を考えています" />
      ) : (
        <>
          {!open && <button type="button" className="btn small text" onClick={() => (drafts ? setOpen(true) : ask())}>AIの案を見る</button>}
          {open && error && <p className="problem" role="alert">{error}</p>}
          {open && (drafts || error) && (
            <div className="draft-list">
              {drafts && <span className="tag ai">AIの案</span>}
              {drafts?.map((d, i) => (
                <div key={i}>
                  <p>{d.text}</p>
                  <p className="meta">{from(d.cards).length ? `もとにした材料：${from(d.cards).join('、')}` : 'もとにした材料が示されていません'}</p>
                  <div className="acts">
                    {d.text === c.conclusion ? <span className="meta">今の結論です</span> : (
                      <button type="button" className="btn small" onClick={() => {
                        const old = writeConclusion(c.id, d.text)
                        setOpen(false)
                        toast(old ? '結論を書き換えました。前の文には取り消しで戻れます' : '案を結論に入れました。押すと書き直せます', { undo })
                      }}>この案を使う</button>
                    )}
                  </div>
                </div>
              ))}
              <div className="acts">
                {!empty && <button type="button" className="btn small text" onClick={ask}>{drafts ? '別の案を出してもらう' : 'もう一度頼む'}</button>}
                <button type="button" className="btn small text" onClick={() => setOpen(false)}>閉じる</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

/** 章を見せて、結論の欄へ移る。続けてEnterで書ける。 */
function goTo(id: string) {
  const key = conclusionKey(id)
  set({ focus: key, selected: [] })
  document.querySelector<HTMLElement>(`[data-card="${key}"]`)?.focus({ preventScroll: true })
  reveal(`q:${id}`)
}

const NOTE: Record<NoteKind, string> = { missing: '根拠が足りない', conflict: '食い違い', overreach: '言い過ぎ' }

export function Advice({ doc }: { doc: Inquiry }) {
  const waiting = useS((s) => s.waiting)
  const errors = useS((s) => s.planErrors)
  const chapters = doc.plan?.chapters ?? []
  const { outlines, notes } = doc.advice ?? {}
  const cards = Object.keys(doc.cards).length
  const blank = chapters.find((c) => !c.conclusion.trim())
  const written = chapters.filter((c) => c.conclusion.trim()).length
  const rest = unwritten(doc)
  const busy = useS((s) => s.queued.length > 0 || s.waiting.some((k) => k.startsWith('w:')))
  const next = () => {
    const key = conclusionKey(blank!.id)
    set({ editing: key, focus: key, selected: [] })
    requestAnimationFrame(() => document.querySelector(`[data-col="${blank!.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  }
  return (
    <aside className="chat advice" aria-label="AIと筋を練る">
      <div className="log">
        <h2>筋の候補</h2>
        {!outlines && !waiting.includes('outlines') && (
          <p className="hint">{cards ? '問い、前提、材料から、答え方の違う筋を3つまで出します。選ぶまで、章は変わりません。' : '材料が集まると、筋を提案してもらえます。'}</p>
        )}
        {waiting.includes('outlines') ? (
          <Waiting id="outlines" text="筋を考えています。章はそのまま直せます" />
        ) : (
          <>
            {errors.outlines && <p className="problem" role="alert">{errors.outlines}</p>}
            {outlines?.map((o) => {
              const now = doc.plan?.outline === o.id
              const body = (
                <>
                  {now && <span className="tag fact">選んだ筋</span>}
                  <b>{o.title}</b>
                  <span className="meta">{o.why}</span>
                  <ol>
                    {o.chapters.map((c, i) => {
                      const n = c.cards.filter((id) => doc.cards[id]).length
                      return <li key={i}><span>{c.title}</span><span className="meta">{n ? `${n}枚` : '材料なし'}</span></li>
                    })}
                  </ol>
                </>
              )
              return now
                ? <div key={o.id} className="outline now">{body}</div>
                : <button key={o.id} type="button" className="outline" title="この筋で章立てにする" onClick={() => chooseOutline(o)}>{body}</button>
            })}
            {cards > 0 && (outlines || chapters.length > 0 || errors.outlines) && (
              <button type="button" className="btn small text" onClick={() => void askPlan('outlines')}>{outlines ? '別の筋を出してもらう' : 'AIに筋を提案してもらう'}</button>
            )}
          </>
        )}
        {chapters.length > 0 && (
          <>
            <h2>AIからの指摘</h2>
            {!notes && !waiting.includes('notes') && <p className="hint">足りない根拠、食い違い、結論の言い過ぎを確かめます。</p>}
            {waiting.includes('notes') ? (
              <Waiting id="notes" text="章立てと結論を読んでいます" />
            ) : (
              <>
                {errors.notes && <p className="problem" role="alert">{errors.notes}</p>}
                {notes?.length === 0 && <p className="hint">直さないと困る点は、見つかりませんでした。</p>}
                {notes?.map((n) => {
                  const at = chapters.findIndex((c) => c.id === n.chapterId)
                  const added = doc.questions.some((q) => q.text === n.question)
                  return (
                    <div key={n.id} className={`note${added || n.skipped ? ' settled' : ''}`}>
                      <div className="where"><span className="tag">{NOTE[n.kind]}</span>{at >= 0 && <button type="button" className="link" title="この章を見る" onClick={() => goTo(n.chapterId!)}>{at + 1}章</button>}</div>
                      <p>{n.text}</p>
                      <p className="meta">次に調べること：{n.question}</p>
                      <div className="acts">
                        {added ? <span className="meta">問いにあります</span> : n.skipped ? (
                          <>
                            <span className="meta">見送りました</span>
                            <button type="button" className="btn small text" onClick={() => skipNote(n.id, false)}>戻す</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn small" title="この問いを机に足して、広げるに移る" onClick={() => backToDesk(n.question)}>調べに戻る</button>
                            <button type="button" className="btn small text" onClick={() => skipNote(n.id, true)}>見送る</button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
                <button type="button" className="btn small text" onClick={() => void askPlan('notes')}>{notes ? 'もう一度見てもらう' : '今の章立てを見てもらう'}</button>
              </>
            )}
          </>
        )}
      </div>
      {chapters.length > 0 && (
        <div className="progress">
          <p className="meta" role="status">
            {blank ? `${chapters.length}章のうち${written}章に結論があります。結論のない章は清書しません。` : `${chapters.length}章すべてに結論があります。`}
          </p>
          {!written ? <button type="button" className="btn primary" onClick={next}>最初の結論を書く</button> : (
            <>
              {blank && <button type="button" className="btn" onClick={next}>次の結論を書く</button>}
              {busy || !rest.length
                ? <button type="button" className="btn primary" onClick={() => setView('article')}>記事に移る</button>
                : <button type="button" className="btn primary" onClick={() => void writeChapters(rest.map((c) => c.id))}>{rest.length}章を清書する</button>}
            </>
          )}
        </div>
      )}
    </aside>
  )
}
