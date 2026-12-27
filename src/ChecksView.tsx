import { useDroppable } from '@dnd-kit/core'
import { useEffect, useRef, useState } from 'react'
import type { Check, Inquiry, Question } from '../shared/types'
import { api } from './api'
import { addChecks, cardsFor, moveCheck, progress, questionOf, removeCheck, stateOf, updateCheck } from './checks'
import { read } from './dnd'
import { Icon } from './icons'
import { leadsOf, waitingLeads } from './leads'
import { commit, get, place, request, reveal, seek, set, showLeads, stopPlanning, toast, undo, used, useS } from './state'
import { AutoText, composing, InlineEdit, MenuButton } from './ui'
import { Elapsed } from './Waiting'

/** 小さな問いの「確かめること」。板の左の欄と、列の上の両方に出す。 */
export function Checks({ doc, q, wide }: { doc: Inquiry; q: Question; wide?: boolean }) {
  const [adding, setAdding] = useState(false)
  const [shut, setShut] = useState<boolean | null>(null)
  const ideas = useIdeas(q.id)
  const seeking = useS((s) => !!s.streaming)
  const p = progress(doc, q.id)
  const list = q.checks ?? []
  const leads = waitingLeads(leadsOf(doc), q.id).length
  const empty = !list.length
  const some = !!doc.columns[q.id]?.length
  // そろった後は、答えと材料に場所を譲る。
  const folded = shut ?? (p.ready && !!q.answer?.trim())
  const leadBtn = leads > 0 && (
    <button type="button" className="btn text small k-leads-link" onClick={() => showLeads(q.id)}>手がかり{leads}件</button>
  )
  if (empty && !adding && !ideas.list && !ideas.busy && (some || wide === undefined && q.answer)) return (
    <div className="k-checks k-slim">
      <button type="button" className="btn text small" onClick={() => setAdding(true)}><Icon name="plus" size={16} />確かめることを決める</button>
      {!wide && leadBtn}
    </div>
  )
  return (
    <section className="k-checks" aria-label={`「${q.text}」の確かめること`} onPointerDown={(e) => e.stopPropagation()}>
      {empty ? (
        <p className="k-ask">何が分かれば、答えられますか</p>
      ) : (
        <header>
          <button type="button" className="k-fold" aria-expanded={!folded} onClick={() => setShut(!folded)}>
            <Icon name="next" size={16} /><span>確かめること</span><span className="meta">{p.all}つのうち{p.done}つ済み</span>
          </button>
          {!folded && !wide && leadBtn}
        </header>
      )}
      {!folded && (
        <>
          <ol>{list.map((c, i) => <Row key={c.id} doc={doc} q={q} c={c} n={i + 1} last={i === list.length - 1} first={list.find((x) => stateOf(doc, q.id, x) === 'open') === c} seeking={seeking} />)}</ol>
          {ideas.busy ? (
            <p className="k-wait" role="status"><span className="spin" />案を考えています<Elapsed /><button type="button" className="btn text small" onClick={() => stopPlanning(`checks:${q.id}`)}>止める</button></p>
          ) : ideas.list ? (
            <Ideas list={ideas.list.filter((t) => !list.some((c) => c.text === t))} put={(t) => { commit(addChecks(get().doc!, q.id, t)); used('checks') }} close={ideas.clear} />
          ) : null}
          {ideas.error && <p className="problem" role="alert">{ideas.error}</p>}
          {adding || empty ? (
            <Adder keep={!empty} q={q.id} done={() => setAdding(false)} />
          ) : (
            <div className="k-more">
              {p.ready && !q.answer?.trim() && <button type="button" className="btn small k-answer" onClick={() => dispatchEvent(new CustomEvent('write-answer', { detail: q.id }))}>今の答えを書く</button>}
              <button type="button" className="btn text small" onClick={() => setAdding(true)}><Icon name="plus" size={16} />足す</button>
              {!ideas.busy && !ideas.list && <button type="button" className="btn text small" onClick={ideas.ask}>AIの案を見る</button>}
            </div>
          )}
          {empty && !ideas.busy && !ideas.list && (
            <div className="k-more">
              <button type="button" className="btn text small" onClick={ideas.ask}>AIに案を出してもらう</button>
              {some && adding && <button type="button" className="btn text small" onClick={() => setAdding(false)}>やめる</button>}
              {!wide && leadBtn}
            </div>
          )}
        </>
      )}
    </section>
  )
}

const kept = new Map<string, string[]>()
/** AIの案。選ぶまでは机に入れない。 */
function useIdeas(q: string) {
  const key = `checks:${q}`
  const busy = useS((s) => s.waiting.includes(key))
  const error = useS((s) => s.planErrors[key])
  const [, again] = useState(0)
  return {
    busy, error, list: kept.get(q),
    ask: () => { used('checks'); void request(key, (signal) => api.assist({ inquiryId: get().doc!.id, kind: 'checks', questionId: q }, signal), (got) => { kept.set(q, got.checks ?? []); again((n) => n + 1) }) },
    clear: () => { kept.delete(q); again((n) => n + 1) },
  }
}

function Ideas({ list, put, close }: { list: string[]; put: (t: string[]) => void; close: () => void }) {
  return (
    <div className="k-ideas">
      <h4>AIの案<button type="button" className="icon-btn" aria-label="AIの案を閉じる" onClick={close}><Icon name="close" size={16} /></button></h4>
      {list.length ? <ul>{list.map((t) => <li key={t}><button type="button" onClick={() => put([t])}><Icon name="plus" size={16} /><span>{t}</span></button></li>)}</ul> : <p className="meta">案はすべて入れました</p>}
    </div>
  )
}

function Adder({ q, done, keep }: { q: string; done: () => void; keep: boolean }) {
  const [text, setText] = useState('')
  const put = () => {
    if (!text.trim()) return keep && done()
    commit(addChecks(get().doc!, q, [text]))
    used('checks')
    setText('')
  }
  return (
    <AutoText
      autoFocus={keep} className="field k-add" aria-label="確かめることを足す" placeholder="例：反対の結果はあるか" value={text} onChange={setText}
      onBlur={() => { if (text.trim()) put(); if (keep) done() }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (composing(e)) return
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); put() }
        if (e.key === 'Escape') { setText(''); done() }
      }}
    />
  )
}

function Row({ doc, q, c, n, first, last, seeking }: { doc: Inquiry; q: Question; c: Check; n: number; first: boolean; last: boolean; seeking: boolean }) {
  const [editing, setEditing] = useState(false)
  const [over, setOver] = useState(false)
  const chosen = useS((s) => s.openCheck)
  const aimed = useS((s) => s.aim?.check === c.id)
  const btn = useRef<HTMLButtonElement>(null)
  const drop = useDroppable({ id: `k:${c.id}`, data: { type: 'check', col: q.id, check: c.id } })
  const hot = over || drop.isOver
  const state = stateOf(doc, q.id, c)
  const cards = cardsFor(doc, q.id, c)
  // はじめは、まだの一番上だけを開いておく。
  const open = chosen === c.id || (first && !(q.checks ?? []).some((x) => x.id === chosen))
  const edit = (p: Partial<Check>) => commit(updateCheck(get().doc!, q.id, c.id, p))
  const settle = () => {
    commit(updateCheck(get().doc!, q.id, c.id, { none: true }))
    used('checks')
    toast('「見つからない」にしました。後から材料を入れると、また材料ありに変わります', { undo })
  }
  if (editing) return (
    <li className="k-row"><InlineEdit value={c.text} label="確かめること" done={(t) => { setEditing(false); if (t?.trim() && t.trim() !== c.text) edit({ text: t.trim() }) }} /></li>
  )
  return (
    <li
      ref={drop.setNodeRef} className={`k-row is-${state}${open ? ' open' : ''}${hot ? ' hot' : ''}${aimed ? ' aimed' : ''}`} data-check={c.id}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; setOver(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        const got = read(e)
        getSelection()?.removeAllRanges()
        set({ clip: null })
        const card = got.card ?? (got.text ? { kind: 'memo' as const, text: got.text } : null)
        if (card) place([card], q.id, undefined, new DOMRect(e.clientX - 40, e.clientY - 20, 200, 50), false, c.id)
        else toast('ファイルとURLは、左の「資料」に落としてください')
      }}
    >
      <div className="k-line">
        <button ref={btn} type="button" className="k-name" aria-expanded={open} onClick={() => set({ openCheck: open ? 'none' : c.id })}>
          <span className="k-no" aria-hidden="true">{state === 'open' ? n : <Icon name={state === 'none' ? 'minus' : 'check'} size={14} />}</span>
          <span className="k-text">{c.text}</span>
          <span className={state === 'open' ? 'tag k-open' : 'k-done'}>{{ open: 'まだ', none: '見つからない', found: `材料${cards.length}枚` }[state]}</span>
        </button>
        <MenuButton label={`「${c.text}」の操作`} items={() => [
          { label: 'AIに資料を探してもらう', run: () => seek(q.id, c) },
          ...(state === 'open' ? [{ label: '見つからないにする', run: settle }] : state === 'none' ? [{ label: '「まだ」に戻す', run: () => edit({ none: undefined }) }] : []),
          { label: '書き直す', gap: true, run: () => setEditing(true) },
          ...(n > 1 ? [{ label: '上へ動かす', run: () => commit(moveCheck(get().doc!, q.id, c.id, -1)) }] : []),
          ...(!last ? [{ label: '下へ動かす', run: () => commit(moveCheck(get().doc!, q.id, c.id, 1)) }] : []),
          { label: '消す', danger: true, gap: true, run: () => { commit(removeCheck(get().doc!, q.id, c.id)); toast(cards.length ? '消しました。材料は問いに残っています' : '消しました', { undo }) } },
        ]} />
      </div>
      {open && (state === 'open' ? (
        <div className="k-acts">
          <button type="button" className="btn small" disabled={seeking} onClick={() => seek(q.id, c)}><Icon name="search" size={16} />資料を探す</button>
          <button type="button" className="btn small text" onClick={settle}>見つからない</button>
        </div>
      ) : state === 'found' && (
        <ul className="k-cards">{cards.map((id) => <li key={id}><button type="button" onClick={() => { set({ focus: id, selected: [id] }); requestAnimationFrame(() => reveal(id)) }}>{doc.cards[id].text || '写真'}</button></li>)}</ul>
      ))}
    </li>
  )
}

/** 予想は、書きたい人だけが書く。答えが出た後は、並べて見比べられる。 */
export function Guess({ q }: { q: Question }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail === q.id) setOn(true) }
    addEventListener('write-guess', f)
    return () => removeEventListener('write-guess', f)
  }, [q.id])
  if (!on && !q.guess) return null
  const put = (guess?: string) => { const d = get().doc!; commit({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, guess } : x)) }) }
  return on
    ? <InlineEdit value={q.guess ?? ''} label="予想" done={(t) => { setOn(false); if (t !== null && t.trim() !== (q.guess ?? '')) put(t.trim() || undefined) }} />
    : <button type="button" className="k-guess" title="押すと直せます" onClick={() => setOn(true)}><b>予想</b>{q.guess}</button>
}

export const hasChecks = (doc: Inquiry, q: string) => !!questionOf(doc, q)?.checks?.length
