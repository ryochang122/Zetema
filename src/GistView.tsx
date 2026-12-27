import { useDraggable } from '@dnd-kit/core'
import { SortableContext } from '@dnd-kit/sortable'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Inquiry, Question } from '../shared/types'
import { CardView, menu, Slot } from './CardView'
import { beside, type Gist, type Leaf, swap } from './gist'
import { Icon } from './icons'
import { commit, dropped, get, openBoard, toggleFold, useS, write } from './state'
import { AutoText, composing } from './ui'

/** 考察のある列。分かったことを上に、元の材料をその中に畳んで見せる。 */
export function GistCards({ g, doc, q, first, at }: { g: Gist; doc: Inquiry; q: string; first: boolean; at: number | null }) {
  const lead = useS((s) => (s.dragging.length && s.cols?.[q]?.includes(s.dragging[0]) ? s.dragging[0] : null))
  const coming = lead && !doc.columns[q].includes(lead) ? lead : null
  return (
    <div className={`gist${first ? ' g-first' : ''}`}>
      <h3 className="gist-label">考察</h3>
      <ul>
        {g.tops.map((l) => (
          <li key={l.id} className="g-idea" data-flip={l.main ? l.id : undefined}>
            <LeafView l={l} doc={doc} q={q} top />
          </li>
        ))}
      </ul>
      {g.rest.length > 0 && (
        <div className="g-rest">
          <Fold k={g.restKey} open={g.restOpen}>まだ使っていない材料{g.rest.length}件</Fold>
          {g.restOpen && <ul className="g-tree">{g.rest.map((l) => <li key={l.id} data-flip={l.id}><LeafView l={l} doc={doc} q={q} /></li>)}</ul>}
        </div>
      )}
      {(coming || at !== null) && (
        <div className="g-coming">
          <p className="meta">「まだ使っていない材料」に入ります</p>
          {coming && <SortableContext items={[coming]}><ul><CardView card={doc.cards[coming]} col={q} /></ul></SortableContext>}
        </div>
      )}
    </div>
  )
}

function Fold({ k, open, against = 0, children }: { k: string; open: boolean; against?: number; children: React.ReactNode }) {
  return (
    <button type="button" className="g-fold" aria-expanded={open} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); toggleFold(k) }}>
      <Icon name="next" />
      <span className="g-count">
        <span>{children}</span>
        {against > 0 && <span className="g-against">食い違い{against}件</span>}
      </span>
    </button>
  )
}

const countOf = (l: Leaf) =>
  l.idea ? `${[l.count.ideas && `考察${l.count.ideas}件`, l.count.cards && `材料${l.count.cards}件`].filter(Boolean).join('、')}から` : `つながる材料${l.count.cards}件`

function LeafView({ l, doc, q, top }: { l: Leaf; doc: Inquiry; q: string; top?: boolean }) {
  const has = l.count.ideas + l.count.cards > 0
  return (
    <>
      <LeafCard l={l} doc={doc} q={q} top={top} />
      {top && !l.open && l.under.length > 0 && (
        <button type="button" className="g-peek" aria-label="支えている考察を開く" onClick={() => toggleFold(l.key)}>
          {l.under.map((id) => <span key={id}>{doc.cards[id].text || '写真'}</span>)}
        </button>
      )}
      {has && <Fold k={l.key} open={l.open} against={l.count.against}>{countOf(l)}</Fold>}
      {l.open && (
        <ul className="g-tree">
          {l.groups.flatMap((x) => [
            x.title && <li key={`g:${x.title}`} className="g-group">{x.title}</li>,
            ...x.leaves.map((c) => <li key={c.key} data-flip={c.main ? c.id : undefined}><LeafView l={c} doc={doc} q={q} /></li>),
          ])}
        </ul>
      )}
    </>
  )
}

/** 同じ材料が2か所に出ても別々につかめるよう、つかむ時の名前は場所ごとに変える。 */
function LeafCard({ l, doc, q, top }: { l: Leaf; doc: Inquiry; q: string; top?: boolean }) {
  const card = doc.cards[l.id]
  const editing = useS((s) => s.editing === l.id) && l.main
  const drag = useDraggable({ id: `in:${l.key}`, data: { type: 'card', col: q, card: l.id }, disabled: editing || l.guest })
  const from = l.guest ? doc.questions.find((x) => doc.columns[x.id].includes(l.id))?.text ?? '未整理' : ''
  const [full, setFull] = useState(false)
  const text = useRef<HTMLSpanElement>(null)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const p = text.current?.parentElement?.querySelector<HTMLElement>('.card-text')
    if (!p) return
    const check = () => !full && setLong(p.scrollHeight > p.clientHeight + 2)
    check()
    const o = new ResizeObserver(check)
    o.observe(p)
    return () => o.disconnect()
  }, [card.text, full, editing])
  const items = () => {
    const go = (step: 1 | -1) => {
      const to = beside(doc, q, l.id, step)
      return to ? [{ label: step < 0 ? '上の考察と入れ替える' : '下の考察と入れ替える', hint: step < 0 ? '⌥↑' : '⌥↓', run: () => commit(swap(get().doc!, q, l.id, to)) }] : []
    }
    return [...(l.idea ? [{ label: '板で根拠をたどる', run: () => openBoard(q, { trace: l.id }) }] : []), ...(top ? [...go(-1), ...go(1)] : []), ...menu(card)]
  }
  return (
    <Slot
      as="div" card={card} drag={drag} main={l.main} editing={editing}
      className={`g-leaf${full || (top && l.open) ? ' g-full' : ''}${l.idea ? ' g-is-idea' : ''}`}
      tag={top ? <></> : l.idea ? <span className="tag memo">考察</span> : undefined}
      note={<>{l.against && <span className="tag g-against">{l.against}</span>}{from && <span className="meta from" title={`「${from}」の材料`}>「{from}」から</span>}</>}
      items={items}
    >
      <span ref={text} className="g-more">
        {(long || full) && !(top && l.open) && (
          <button type="button" className="link" tabIndex={-1} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); setFull(!full) }}>{full ? '短くする' : '続きを読む'}</button>
        )}
      </span>
    </Slot>
  )
}

/** 列の一番上の、今の答え。押すとその場で書ける。 */
export function Answer({ q, ideas }: { q: Question; ideas: boolean }) {
  const [was, setWas] = useState<string | null>(null)
  const start = () => setWas(q.answer ?? '')
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail === q.id) start() }
    addEventListener('write-answer', f)
    return () => removeEventListener('write-answer', f)
  })
  const put = (v: string) => {
    const d = get().doc!
    write({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, answer: v || undefined } : x)) }, `answer:${q.id}`)
  }
  const stop = () => {
    const typed = q.answer ?? ''
    setWas(null)
    if (typed === was) return
    const id = get().doc!.id
    put(was!)
    if (typed.trim()) dropped(() => { if (get().doc?.id === id) put(typed) })
  }
  if (was !== null) return (
    <div className="col-answer ans-writing" onPointerDown={(e) => e.stopPropagation()}>
      <b>今の答え</b>
      <AutoText
        autoFocus className="field" aria-label="今の答え" placeholder="いま言えることを、一文で" value={q.answer ?? ''} onChange={put}
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        onBlur={() => setWas(null)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (composing(e)) return
          if (e.key === 'Escape') stop()
          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setWas(null) }
        }}
      />
      <p className="meta">Enterで決定、Shift + Enterで改行</p>
    </div>
  )

  if (q.answer?.trim()) return <button type="button" className="col-answer" title="押すと直せます" onClick={start}><b>今の答え</b>{q.answer}</button>
  return ideas ? <button type="button" className="ans-none" onClick={start}><span>答えはまだ</span><b>書く</b></button> : null
}
