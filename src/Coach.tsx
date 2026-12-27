import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Feature, Inquiry } from '../shared/types'
import { guideOf, GUIDES, tryOut } from './guide'
import { Icon } from './icons'
import { get, openResource, set, useS } from './state'

/** 練習用の机だけに出す、操作の案内。押す所を囲み、本当に操作できた時に印を付ける。 */
export function Coach() {
  const id = useS((s) => s.coach)
  const desk = useS((s) => s.doc?.id)
  const g = guideOf(id)
  if (!g || desk !== g.desk) return null
  return <Steps key={g.id} id={g.id} />
}

type Spot = 'left' | 'right' | 'left up' | 'right up'
const SPOTS: Spot[] = ['right', 'left', 'right up', 'left up']
/** 「,」で並べた場所のうち、後ろに書いたものを先に使う。同じ場所がいくつもあれば、最初の1つ。 */
function rectOf(at?: string) {
  for (const one of (at?.split(', ') ?? []).reverse()) {
    const el = [...document.querySelectorAll<HTMLElement>(one)].find((x) => x.offsetParent && x.getBoundingClientRect().width)
    const r = el?.getBoundingClientRect()
    // 狭い画面で隣の面にある時は、その面へ移るボタンを囲む。
    const side = r && (r.right <= 0 ? 'first' : r.left >= innerWidth ? 'last' : null)
    if (r) return (side && document.querySelector(`.panes button:${side}-of-type`)?.getBoundingClientRect()) || r
  }
  return null
}
/** その角に置いた時の、案内の場所。styles.css の .o-coach と合わせる。 */
function cornerOf(x: Spot, me: HTMLElement) {
  const { offsetWidth: w, offsetHeight: h } = me
  const small = innerWidth <= 760
  const left = small ? 8 : x.startsWith('left') ? 20 : innerWidth - 20 - w
  const top = x.endsWith('up') ? 72 : innerHeight - (small ? 72 : 20) - h
  return { left, top, right: left + w, bottom: top + h }
}
const hits = (a: ReturnType<typeof cornerOf>, b: DOMRect) => a.left < b.right + 8 && a.right > b.left - 8 && a.top < b.bottom + 8 && a.bottom > b.top - 8

function Steps({ id }: { id: Feature }) {
  const g = guideOf(id)!
  const list = g.steps.filter((s) => s.done)
  const start = useRef<Inquiry>(get().doc!)
  const [n, setN] = useState(0)
  const [boxes, setBoxes] = useState<DOMRect[]>([])
  const [spot, setSpot] = useState<Spot>(g.side)
  const [host, setHost] = useState<Element>(document.body)
  const over = n >= list.length
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    set({ about: id === 'back' ? 'practice-q2' : start.current.questions[0]?.id ?? null })
    if (id === 'read' || id === 'pick') openResource(start.current.resources[0].id)
    bar.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    const look = () => {
      // 見直しの画面のように、上に重なる画面が開いている時は、その中に出す。
      setHost(document.querySelector('dialog[open]') ?? document.body)
      const now = list[n]
      if (!now) return setBoxes([])
      if (now.done!(get(), start.current)) return setN(n + 1)
      const found = [now.at, now.from].map(rectOf).filter((r) => !!r)
      setBoxes((was) => (JSON.stringify(was) === JSON.stringify(found) ? was : found))
      // 押す所に案内が重なったら、重ならない角へよける。よけた後は、また重なるまで動かさない。
      const me = bar.current
      if (me && found.length) setSpot((was) => [was, g.side, ...SPOTS].find((x) => !found.some((r) => hits(cornerOf(x, me), r))) ?? was)
    }
    look()
    const timer = setInterval(look, 200)
    return () => clearInterval(timer)
  }, [n])
  const next = GUIDES[GUIDES.indexOf(g) + 1]
  const leave = () => { set({ coach: null }); location.hash = 'guide' }
  return createPortal(
    <>
      {!over && boxes.map((b, i) => <div key={i} className="o-ring" aria-hidden="true" style={{ left: b.x - 5, top: b.y - 5, width: b.width + 10, height: b.height + 10 }} />)}
      <aside ref={bar} tabIndex={-1} className={`o-coach ${spot}`} aria-label={`${g.name}の練習`} onKeyDown={(e) => e.stopPropagation()}>
        <header><p><span className="meta">練習</span><b>{g.name}</b></p><button type="button" className="icon-btn" aria-label="練習の案内を閉じる" title="練習の案内を閉じる" onClick={() => set({ coach: null })}><Icon name="close" size={18} /></button></header>
        <ol>{list.map((s, i) => (
          <li key={s.text} className={i < n ? 'did' : i === n ? 'now' : ''} aria-current={i === n ? 'step' : undefined}>
            <span className="o-no" aria-hidden="true">{i < n ? <Icon name="check" size={14} /> : i + 1}</span>
            <span>{i < n && <span className="sr">できました：</span>}{s.here ?? s.text}</span>
          </li>
        ))}</ol>
        <div role="status">{over && <p className="o-won"><b>できました。</b>{g.won}</p>}</div>
        <footer>
          {over && next && <button type="button" className="btn small primary" onClick={() => void tryOut(next.id)}>次へ：{next.name}</button>}
          <button type="button" className={`btn small${over && !next ? ' primary' : ' text'}`} onClick={leave}>使い方に戻る</button>
        </footer>
      </aside>
    </>,
    host,
  )
}
