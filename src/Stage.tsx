import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { bounds, fit, parse, resize, type Left, type Side, type Widths } from './layout'

/** これより狭い窓と、大きく拡大した時は、欄を一つずつ見せる。 */
const NARROW = 960
type Pane = 'left' | 'center' | 'right'

const KEY = 'desk-widths'
const NAME: Record<Side, string> = { rail: '資料欄の幅', unused: '材料欄の幅', none: '', reader: '資料の画面の幅', chat: 'AI欄の幅' }

function load(): Widths {
  try {
    return parse(localStorage.getItem(KEY))
  } catch {
    return {}
  }
}

/** 左の欄、真ん中、AIの欄の並び。資料を開いている間は、左の欄の代わりに資料を出す。幅が変わっても、描き直すのはこの枠と境目だけにする。 */
export function Stage({ side, rail, reader, chat, names, children }: { side: 'rail' | 'unused' | 'none'; rail?: ReactNode; reader: ReactNode; chat: ReactNode; names: Record<Pane, string>; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [own, setOwn] = useState(load)
  const [win, setWin] = useState(innerWidth)
  const left: Left = reader ? 'reader' : side
  const now = fit(win, left, own)
  const narrow = win < NARROW
  const [pane, setPane] = useState<Pane>(reader ? 'left' : 'center')
  useEffect(() => setPane(reader ? 'left' : 'center'), [!!reader])

  // ウィンドウの大きさを変えている間は、欄の幅を遅れさせない。
  useEffect(() => {
    let t = 0
    const on = () => {
      ref.current?.classList.add('still')
      clearTimeout(t)
      t = window.setTimeout(() => ref.current?.classList.remove('still'), 200)
      setWin(innerWidth)
    }
    addEventListener('resize', on)
    return () => {
      clearTimeout(t)
      removeEventListener('resize', on)
    }
  }, [])

  const save = (next: Widths) => {
    setOwn(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // 覚えられなくても、今の画面では使える。
    }
  }
  const split = (side: Side) => (
    <Split
      key={side}
      side={side}
      width={now[side]}
      range={bounds(win, left, side, now)}
      stage={ref}
      set={(w) => save(resize(win, left, own, side, w))}
      reset={() => {
        const { [side]: _, ...rest } = own
        save(rest)
      }}
    />
  )
  return (
    <div ref={ref} className={`stage${narrow ? ` one show-${pane}` : ''}`}
      // 隠れている欄にキーで移った時は、その欄を出す。
      onFocusCapture={(e) => {
        if (!narrow || !ref.current) return
        const at = [...ref.current!.children].findIndex((c) => c.contains(e.target))
        const el = ref.current!.children[at] as HTMLElement | undefined
        const to = el?.dataset.pane as Pane | undefined
        if (to && to !== pane) setPane(to)
        ref.current!.scrollLeft = 0
      }}
      style={{ '--rail': `${now[side]}px`, '--reader': `${now.reader}px`, '--chat': `${now.chat}px` } as CSSProperties}>
      <div className="pane" data-pane={reader ? undefined : 'left'}>{rail}</div>
      {!reader && rail && split(side)}
      <div className="pane reader-slot" data-pane={reader ? 'left' : undefined}>{reader}</div>
      {reader && split('reader')}
      <main className="pane center" data-pane="center">{children}</main>
      {split('chat')}
      <div className="pane" data-pane="right">{chat}</div>
      {narrow && (
        <nav className="tabs panes" aria-label="見る欄">
          {(['left', 'center', 'right'] as const).filter((x) => x !== 'left' || rail || reader).map((x) => (
            <button key={x} type="button" aria-current={x === pane ? 'true' : undefined} onClick={() => setPane(x)}>{x === 'left' && reader ? '原文' : names[x]}</button>
          ))}
        </nav>
      )}
    </div>
  )
}

interface SplitProps {
  side: Side
  width: number
  range: [min: number, max: number]
  stage: React.RefObject<HTMLDivElement | null>
  set: (width: number) => void
  reset: () => void
}

function Split({ side, width, range: [min, max], stage, set, reset }: SplitProps) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; from: number; at: number } | null>(null)
  // AI欄は右にあるので、境目を左へ動かすと広がる。
  const dir = side === 'chat' ? -1 : 1
  const clamp = (w: number) => Math.max(min, Math.min(max, w))
  const paint = (w: number) => stage.current?.style.setProperty(`--${side === 'unused' ? 'rail' : side}`, `${w}px`)

  /** 動きを切ったまま今の幅を確定させてから、動きを戻す。 */
  const still = (f: () => void) => {
    const el = stage.current
    el?.classList.add('still')
    f()
    void el?.offsetWidth
    el?.classList.remove('still')
  }
  const end = (keep: boolean) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    ref.current?.classList.remove('on')
    document.documentElement.classList.remove('sizing')
    still(() => paint(keep ? d.at : d.from))
    if (keep && d.at !== d.from) set(d.at)
  }
  // つかんでいる間に資料が閉じるなどして境目が消えても、途中の状態を残さない。
  const stop = useRef(end)
  stop.current = end
  useEffect(() => () => stop.current(false), [])

  return (
    <div
      ref={ref}
      className={`split ${side}-edge`}
      role="separator"
      aria-orientation="vertical"
      aria-label={NAME[side]}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      title="ドラッグで幅を変える。ダブルクリックで元の幅に戻す"
      tabIndex={0}
      // 文字が選ばれたり、書いている途中の欄からフォーカスが外れたりしないようにする。
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        e.currentTarget.classList.add('on')
        document.documentElement.classList.add('sizing')
        stage.current?.classList.add('still')
        drag.current = { x: e.clientX, from: width, at: width }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        d.at = clamp(Math.round(d.from + dir * (e.clientX - d.x)))
        paint(d.at)
      }}
      onPointerUp={() => end(true)}
      onLostPointerCapture={() => end(false)}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (!e.key.startsWith('Arrow')) return
        // 机の材料が一緒に動かないようにする。
        e.stopPropagation()
        if (e.altKey || e.metaKey || e.ctrlKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
        e.preventDefault()
        const next = clamp(width + (e.key === 'ArrowRight' ? 16 : -16) * dir)
        if (next === width) return
        still(() => paint(next))
        set(next)
      }}
    />
  )
}
