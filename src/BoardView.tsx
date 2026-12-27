import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { INBOX, KINDS, TINTS, type Card, type Inquiry, type Kind, type Link, type Question, type Tint } from '../shared/types'
import * as cv from './canvas'
import { copy, cutLines, fill, follow, free, makeChapter, nameLine, paint, park, pickAll, pickLines, showIdle, startJoin, styleLines, think, tidy, turnLines } from './boarddo'
import { check, Editor, Face, setKind } from './CardView'
import { QuestionInput } from './Desk'
import { read } from './dnd'
import { grab, type MenuAt } from './grab'
import { Icon, type IconName } from './icons'
import { basisOf, cardsOn, chapterFor, differs, guestsOf, idleOn, isIdea, linksOn, orderIdeas, rootsOf, setPos, W } from './links'
import { addCards, columnOf } from './model'
import { boarding, CALM, commit, get, importFiles, importUrl, lend, moveTo, newMemo, openBoard, openSource, remove, set, toast, undo, unplaced, useS, write } from './state'
import { AutoText, composing, Menu, mod, type Item } from './ui'

/** 一つの小さな問いに絞って、材料をつなぎ、考察を書く板 */
export function BoardView({ doc, q }: { doc: Inquiry; q: Question }) {
  const editing = useS((s) => s.editingQuestion === q.id)
  const flow = useS((s) => s.flow)
  const n = doc.questions.indexOf(q) + 1
  return (
    <div className="board-page" data-col={q.id}>
      <header className="board-head">
        <button type="button" className="btn text back" onClick={() => openBoard(null)} title="すべての問いを列で見る"><Icon name="columns" />すべての問い</button>
        {n <= 9 && <kbd>{n}</kbd>}
        {editing ? <QuestionInput q={q} /> : <h2><button type="button" title={`${q.text}\n押すと書き直せます`} onClick={() => set({ editingQuestion: q.id })}>{q.text}</button></h2>}
        <button type="button" className="btn flow-btn" aria-pressed={flow} onClick={() => set({ flow: !flow })}><Icon name="list" />章の流れ<kbd>F</kbd></button>
      </header>
      <Canvas key={q.id} doc={doc} q={q} />
    </div>
  )
}

function Canvas({ doc, q }: { doc: Inquiry; q: Question }) {
  const root = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<MenuAt | null>(null)
  const [over, setOver] = useState(false)
  const trace = useS((s) => s.trace)
  const lines = useS((s) => s.lines)
  const selected = useS((s) => s.selected)
  const labeling = useS((s) => s.labeling)
  const linking = useS((s) => s.linking)
  const ids = useMemo(() => cardsOn(doc, q.id), [doc, q.id])
  const links = useMemo(() => linksOn(doc, q.id), [doc, q.id])
  const guests = useMemo(() => new Set(guestsOf(doc, q.id)), [doc, q.id])
  const ideas = useMemo(() => ids.filter((id) => isIdea(doc, links, id)), [doc, ids, links])
  const lit = useMemo(() => (trace ? new Set([trace, ...rootsOf(links, trace)]) : null), [trace, links])

  // 置き場所を決めてから見せる。前に見た板は、同じ所から続ける。
  useLayoutEffect(() => {
    const at = cv.mount(root.current!, world.current!, q.id)
    cv.measure()
    const all = fill() === 'all'
    cv.sync()
    if (!at.seen || all) cv.look(cv.placed(), 0.8)
    cv.jump()
    const o = new ResizeObserver(() => { cv.measure(); cv.paint() })
    o.observe(root.current!)
    const off = grab(root.current!, setMenu)
    const show = (e: Event) => cv.show([(e as CustomEvent<string>).detail])
    addEventListener('board-show', show)
    // 字体が後から届くと高さが変わる。並べたばかりで、まだ触っていない板だけ並べ直す。
    let live = true
    if (all && document.fonts.status !== 'loaded') void document.fonts.ready.then(() => {
      const s = get()
      if (!live || s.canUndo || s.selected.length || !s.doc?.boards?.[q.id]) return
      const { [q.id]: _, ...boards } = s.doc.boards
      set({ doc: { ...s.doc, boards } })
    })
    return () => {
      live = false
      removeEventListener('board-show', show)
      off()
      o.disconnect()
      at.leave()
    }
  }, [q.id])

  useLayoutEffect(() => {
    // 足された材料は、見える所まで板を寄せる。
    const added = unplaced(get().doc!, q.id)
    const how = fill()
    if (how !== 'all') cv.sync()
    if (how === 'some') cv.show(added)
  }, [doc, lines, selected, trace, labeling, linking])

  // 引いて見ている時に書き始めたら、字が読める所まで寄る。
  const editing = useS((s) => s.editing)
  useEffect(() => { if (editing && cv.V.tz < 0.7) cv.look([editing], 1, 1) }, [editing])

  const hot = (l: Link) => lines.includes(l.id) || (selected.length === 1 && (l.a === selected[0] || l.b === selected[0])) || !!(lit?.has(l.a) && lit.has(l.b))
  const dim = (l: Link) => !!lit && !(lit.has(l.a) && lit.has(l.b))
  const wire = (l: Link, top = false) => {
    const chosen = lines.includes(l.id)
    const style = { '--c': colorOf(l, doc) } as React.CSSProperties
    return (
      <g key={l.id} data-wire={l.id} style={style} className={`${chosen ? 'on' : ''}${dim(l) ? ' dim' : ''}${isDashed(l) ? ' dash' : ''}`}>
        {!top && <path data-k="d" className="hit" />}
        {chosen && <path data-k="d" className="halo" />}
        <path data-k="d" className="line" />
        <path data-k="end" className="tip" />
        <path data-k="start" className="tip" />
        {top && chosen && lines.length === 1 && (['a', 'b'] as const).map((k) => <g key={k} data-k={k} className="end"><circle r="16" className="grip-area" /><circle r="6" className="grip-dot" /></g>)}
      </g>
    )
  }
  return (
    <div
      ref={root}
      className={`canvas${over ? ' hot' : ''}${linking ? ' linking' : ''}`}
      tabIndex={-1}
      role="application"
      aria-label={`「${q.text}」の板`}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; setOver(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        setOver(false)
        getSelection()?.removeAllRanges()
        drop(e, q.id)
      }}
    >
      <div ref={world} className="world">
        <svg className="wires" aria-hidden="true">{links.map((l) => wire(l))}</svg>
        {ids.map((id) => (
          <Spot key={id} card={doc.cards[id]} n={ideas.indexOf(id) + 1} basis={basisOf(links, id).length} no={basisOf(links, id).filter(differs).length}
            from={guests.has(id) ? nameOf(doc, columnOf(doc, id)) : ''} dim={!!lit && !lit.has(id)} />
        ))}
        <svg className="wires wires-over" aria-hidden="true">
          {/* 材料の裏を通る所も、薄く見せて、どこへ続くかが分かるようにする。 */}
          {links.filter((l) => !hot(l) && !dim(l)).map((l) => <g key={`g${l.id}`} data-wire={l.id} className={`ghost${isDashed(l) ? ' dash' : ''}`} style={{ '--c': colorOf(l, doc) } as React.CSSProperties}><path data-k="d" className="line" /></g>)}
          {links.filter(hot).map((l) => wire(l, true))}
          <g className="sketch" />
          <path className="guides" />
        </svg>
        {links.map((l) => (labeling === l.id ? <Naming key={l.id} link={l} /> : l.label && (
          <button key={l.id} type="button" data-wire={l.id} className={`word${dim(l) ? ' dim' : ''}${lines.includes(l.id) ? ' on' : ''}`} style={{ '--c': colorOf(l, doc) } as React.CSSProperties}
            aria-label={`線「${l.label}」。${short(doc, l.a)}から${short(doc, l.b)}へ`}
            onClick={(e) => pickLines(e.shiftKey ? [...new Set([...get().lines, l.id])] : [l.id])}
            onDoubleClick={() => set({ ...CALM, lines: [l.id], labeling: l.id })}>{l.label}</button>
        )))}
      </div>
      <div className="hud">
        {!menu && <Bars doc={doc} q={q.id} links={links} openMenu={setMenu} />}
        {!ids.length && <Empty />}
        <Zoom any={ids.length > 0} />
        <Tip doc={doc} any={ids.length > 1} ideas={ideas.length} />
      </div>
      <Beside doc={doc} q={q.id} />
      {menu && <Menu label="ここでの操作" anchor={menu} items={menuAt(menu, q.id)} close={(back) => { setMenu(null); if (back) root.current?.focus({ preventScroll: true }) }} />}
    </div>
  )
}

const INK: Record<Tint, string> = { teal: '#00827a', blue: '#2b6cb0', purple: '#6b54a8', yellow: '#946200', red: '#a33e36' }
/** 色を決めていない線は、根拠をティール、食い違いを茶、それ以外の関係を灰色にする。 */
const colorOf = (l: Link, doc: Inquiry) => (l.color ? INK[l.color] : differs(l) ? INK.red : doc.cards[l.b]?.kind === 'memo' && l.heads !== 'none' ? INK.teal : '#6a7180')
const isDashed = (l: Link) => l.dash ?? differs(l)
const short = (doc: Inquiry, id: string) => (doc.cards[id]?.text || '写真').replace(/\s+/g, ' ').slice(0, 24)
const nameOf = (doc: Inquiry, col?: string) => doc.questions.find((x) => x.id === col)?.text ?? '未整理'

/** 資料の文、AIの返事、ほかのアプリの文やファイルを、離した所に置く。 */
function drop(e: React.DragEvent, q: string) {
  const got = read(e)
  if (got.files) return void importFiles(got.files)
  if (got.url) return void importUrl(got.url)
  const card = got.card ?? (got.text ? { kind: 'memo' as const, text: got.text } : null)
  if (!card) return
  const p = cv.toWorld(e.clientX, e.clientY)
  const [next, [id]] = addCards(get().doc!, [card], q)
  commit(setPos(next, q, free(next, q, { [id]: { x: p.x - W / 2, y: p.y - 24 } })), { ...CALM, selected: [id], focus: id, clip: null })
  // 空きを探して端の外へずれることがあるので、見える所まで寄せる。
  requestAnimationFrame(() => cv.show([id]))
}

// 材料 --------------------------------------------------------------------

interface SpotProps { card: Card; n: number; basis: number; no: number; from: string; dim: boolean }
const Spot = memo(function Spot({ card, n, basis, no, from, dim }: SpotProps) {
  const selected = useS((s) => s.selected.includes(card.id))
  const editing = useS((s) => s.editing === card.id)
  const tracing = useS((s) => s.trace === card.id)
  const lifted = useS((s) => s.dragging.includes(card.id))
  const el = useRef<HTMLElement>(null)
  const ref = useMemo(() => cv.spot(card.id), [card.id])
  const [open, setOpen] = useState(false)
  const [long, setLong] = useState(false)
  useLayoutEffect(() => {
    const p = el.current?.querySelector('.card-text')
    if (p && !open) setLong(p.scrollHeight > p.clientHeight + 2)
  }, [card.text, open, editing])
  return (
    <div ref={ref} data-spot={card.id} className={`spot${lifted ? ' lifted-spot' : ''}${selected ? ' up' : ''}`}>
      <article
        ref={el}
        data-flip={card.id}
        data-card={card.id}
        tabIndex={0}
        aria-label={`${n ? `考察${n}` : KINDS[card.kind]}、${card.text.slice(0, 60)}${selected ? '、選択中' : ''}`}
        style={card.tint && ({ '--tint': INK[card.tint] } as React.CSSProperties)}
        className={`card${n ? ' idea' : ''}${card.tint ? ' tinted' : ''}${selected ? ' sel' : ''}${dim ? ' dim' : ''}${open ? ' open' : ''}`}
        onFocus={(e) => {
          // Tabで移ってきた時は選ぶ。マウスで押した時は、離した時に決める。
          if (e.target !== e.currentTarget || !e.currentTarget.matches(':focus-visible') || get().dragging.length || get().selected.includes(card.id)) return
          if (get().linking) set({ focus: card.id })
          else set({ ...CALM, trace: get().trace, selected: [card.id], focus: card.id })
          cv.show([card.id])
        }}
      >
        {editing ? <Editor card={card} /> : (
          <Face card={card} items={() => cardMenu(card)} tag={n ? <span className="tag idea">考察 {n}</span> : undefined}
            note={from && <span className="meta from" title={`「${from}」の材料`}>「{from}」から</span>}
            foot={basis > 0 && card.kind === 'memo' && (
              <p className="meta"><button type="button" className="link" aria-pressed={tracing} onClick={() => follow(card.id)}>{tracing ? 'すべて見せる' : `根拠${basis}件${no ? `（食い違い${no}件）` : ''}をたどる`}</button></p>
            )}>
            {(long || open) && <p className="meta"><button type="button" className="link" onClick={() => setOpen(!open)}>{open ? 'たたむ' : '続きを読む'}</button></p>}
          </Face>
        )}
      </article>
      {!editing && ['t', 'r', 'b', 'l'].map((s) => <span key={s} data-port={s} className={`port ${s}`} title="ほかの材料へ引くと、線でつながります" />)}
    </div>
  )
})

const swatch = (run: (t: Tint | undefined) => void, on: Tint | undefined | null): Item[] => [
  { label: '色なし', on: on === undefined, run: () => run(undefined) },
  ...(Object.keys(TINTS) as Tint[]).map((t) => ({ label: TINTS[t], on: on === t, run: () => run(t) })),
]

function cardMenu(card: Card): Item[] {
  const { doc, selected } = get()
  const q = boarding()!
  const ids = selected.includes(card.id) ? selected : [card.id]
  if (ids !== selected) set({ ...CALM, selected: ids, focus: card.id })
  const many = ids.length > 1 ? `${ids.length}枚を` : ''
  const lent = guestsOf(doc!, q).includes(card.id)
  return [
    { label: '書き直す', hint: 'Enter', run: () => set({ ...CALM, editing: card.id, focus: card.id }) },
    ...(card.source ? [{ label: '原文を開く', hint: 'O', run: () => openSource(card) }] : []),
    ...(card.refs ?? []).map((x) => ({ label: `「${x.title}」を読んで確かめる`, run: () => check(x.url) })),
    { label: '考察を書く', hint: 'N', gap: true, run: () => think(ids) },
    { label: ids.length === 2 ? '2枚をつなぐ' : 'ほかの材料とつなぐ', hint: 'L', run: startJoin },
    { label: `${many}複製する`, hint: `${mod}D`, run: () => copy(ids) },
    ...(lent ? [{ label: 'この問いへ移す', gap: true, run: () => moveTo(q, [card.id]) }] : []),
    ...doc!.questions.map((x, i) => ({ id: x.id, label: `${many}「${x.text || '名前のない問い'}」へ移す`, hint: i < 9 ? String(i + 1) : undefined })).filter((x) => x.id !== q)
      .map(({ id, ...x }, i) => ({ ...x, gap: i === 0 && !lent, run: () => moveTo(id, ids) })),
    { label: `${many}未整理へ移す`, hint: '0', run: () => moveTo(INBOX, ids) },
    ...(['fact', 'view', 'memo'] as Kind[]).map((k, i) => ({ label: KINDS[k], on: card.kind === k, gap: i === 0, run: () => setKind(ids, k) })),
    { label: lent ? 'この板から外す' : `${many}消す`, hint: '⌫', danger: true, gap: true, run: () => remove(ids) },
  ]
}

function lineMenu(id: string): Item[] {
  const s = get()
  const ids = s.lines.includes(id) ? s.lines : [id]
  if (ids !== s.lines) pickLines(ids)
  const l = s.doc!.links!.find((x) => x.id === id)!
  return [
    ...(ids.length === 1 ? [{ label: l.label ? '一言を書き直す' : '一言を付ける', hint: 'Enter', run: () => set({ labeling: id }) }] : []),
    { label: '向きを逆にする', run: () => turnLines(ids) },
    { label: '矢印を片方に付ける', on: !l.heads, gap: true, run: () => styleLines({ heads: undefined }, ids) },
    { label: '矢印を両方に付ける', on: l.heads === 'both', run: () => styleLines({ heads: 'both' }, ids) },
    { label: '矢印を付けない', on: l.heads === 'none', run: () => styleLines({ heads: 'none' }, ids) },
    ...swatch((color) => styleLines({ color }, ids), l.color).map((x, i) => ({ ...x, gap: i === 0 })),
    { label: '線を消す', hint: '⌫', danger: true, gap: true, run: () => cutLines(ids) },
  ]
}

function menuAt(at: MenuAt, q: string): Item[] {
  const doc = get().doc!
  if (at.card) return cardMenu(doc.cards[at.card])
  if (at.line) return lineMenu(at.line)
  const p = cv.toWorld(at.x, at.y)
  const any = cardsOn(doc, q).length > 0
  return [
    { label: 'ここにメモを書く', run: () => think([], { x: p.x, y: p.y }) },
    ...(any ? [
      { label: 'すべて選ぶ', hint: `${mod}A`, run: pickAll },
      { label: '全体を見る', hint: '⇧1', gap: true, run: () => cv.look() },
      { label: 'つながりに合わせて整える', run: tidy },
    ] : []),
  ]
}

// 選んだ物のすぐ上に出る帯 ------------------------------------------------------

function Bars({ doc, q, links, openMenu }: { doc: Inquiry; q: string; links: Link[]; openMenu: (at: MenuAt) => void }) {
  const selected = useS((s) => s.selected)
  const lines = useS((s) => s.lines)
  const busy = useS((s) => !!(s.dragging.length || s.editing || s.labeling || s.linking))
  const [pal, setPal] = useState('')
  const key = [...selected, ...lines].join()
  const ids = selected.filter((id) => doc.cards[id])
  const mine = links.filter((l) => lines.includes(l.id))
  useLayoutEffect(cv.paint)
  if (busy) return null
  const palette = pal === key
  const more = (e: React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(); openMenu({ x: r.left, y: r.bottom + 6, card: ids.at(-1), line: ids.length ? undefined : mine[0]?.id }) }
  const btn = (icon: IconName, label: string, run: () => void, on?: boolean) => <button key={label} type="button" className="icon-btn" aria-label={label} title={label} aria-pressed={on} onClick={run}><Icon name={icon} /></button>
  const color = (now: Tint | undefined, fallback: string) => (
    <button type="button" className="icon-btn" aria-label="色を変える" title="色を変える" aria-expanded={palette} onClick={() => setPal(palette ? '' : key)}><span className="dot" style={{ background: now ? INK[now] : fallback }} /></button>
  )
  const swatches = (now: Tint | undefined, run: (t: Tint | undefined) => void) => palette && (
    <div className="palette-row" role="group" aria-label="色">
      {([undefined, ...Object.keys(TINTS)] as (Tint | undefined)[]).map((t) => (
        <button key={t ?? ''} type="button" className="icon-btn" aria-pressed={now === t} aria-label={t ? TINTS[t] : '色なし'} title={t ? TINTS[t] : '色なし'} onClick={() => { run(t); setPal('') }}>
          <span className={`dot${t ? '' : ' none'}`} style={t && { background: INK[t] }} />
        </button>
      ))}
    </div>
  )
  if (ids.length) {
    const tints = new Set(ids.map((id) => doc.cards[id].tint))
    const tint = tints.size === 1 ? [...tints][0] : undefined
    const lent = guestsOf(doc, q)
    return (
      <div className="float" data-bar="cards" role="toolbar" aria-label="選んだ材料の操作">
        <div className="float-row">
          {ids.length > 1 && <span className="count-n">{ids.length}枚</span>}
          <button type="button" className="btn primary small" title="選んだ材料から考察を書く　N" onClick={() => think(ids)}>考察を書く</button>
          <button type="button" className="btn text small" title="線でつなぐ　L" onClick={startJoin}>つなぐ</button>
          {color(tint, 'transparent')}
          {btn('copy', `複製する　${mod}D`, () => copy(ids))}
          {btn('trash', ids.every((id) => lent.includes(id)) ? 'この板から外す　⌫' : '消す　⌫', () => remove(ids))}
          <button type="button" className="icon-btn" aria-label="ほかの操作" title="ほかの操作" aria-haspopup="menu" onClick={more}><Icon name="more" /></button>
        </div>
        {swatches(tint, (t) => paint(t, ids))}
      </div>
    )
  }
  if (!mine.length) return null
  const l = mine[0]
  const dashed = isDashed(l)
  return (
    <div className="float" data-bar="lines" role="toolbar" aria-label="選んだ線の操作">
      <div className="float-row">
        {mine.length > 1 && <span className="count-n">{mine.length}本</span>}
        {mine.length === 1 && <button type="button" className="btn text small" title="線に一言を付ける　Enter" onClick={() => set({ labeling: l.id })}>{l.label ? '一言を直す' : '一言を付ける'}</button>}
        {color(l.color, colorOf(l, doc))}
        {btn(dashed ? 'dashed' : 'solid', dashed ? '実線にする' : '破線にする', () => styleLines({ dash: !dashed }))}
        {btn(l.heads === 'both' ? 'mutual' : l.heads === 'none' ? 'solid' : 'toward', l.heads === 'both' ? '矢印を外す' : l.heads === 'none' ? '矢印を片方に付ける' : '矢印を両方に付ける', () => styleLines({ heads: l.heads === 'both' ? 'none' : l.heads === 'none' ? undefined : 'both' }))}
        {btn('swap', '向きを逆にする', () => turnLines())}
        {btn('trash', '線を消す　⌫', () => cutLines())}
      </div>
      {swatches(l.color, (color) => styleLines({ color }))}
    </div>
  )
}

const WORDS = ['支える', '食い違う', '原因', 'くわしく', '例', '同じこと']
/** 線の上で、そのまま一言を書く。よく使う言葉は押すだけで入る。 */
function Naming({ link }: { link: Link }) {
  const [text, setText] = useState(link.label ?? '')
  const ended = useRef(false)
  const done = (t: string | null) => {
    if (ended.current) return
    ended.current = true
    if (t === null) set({ labeling: null })
    else nameLine(link.id, t)
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.canvas')?.focus({ preventScroll: true }))
  }
  return (
    <div data-wire={link.id} className="naming" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) done(text) }}>
      <input autoFocus aria-label="線の一言" placeholder="どんな関係？" maxLength={40} value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (composing(e)) return
          if (e.key === 'Enter') done(text)
          if (e.key === 'Escape') done(null)
        }} />
      <div className="words">{WORDS.map((w) => <button key={w} type="button" className="chip" aria-pressed={link.label === w} onClick={() => done(link.label === w ? '' : w)}>{w}</button>)}</div>
    </div>
  )
}

function Zoom({ any }: { any: boolean }) {
  return (
    <div className="zoom" role="toolbar" aria-label="板の見え方">
      <button type="button" className="btn text small" disabled={!any} title="つながりに合わせて並べ直す" onClick={tidy}>整える</button>
      <button type="button" className="icon-btn" disabled={!any} aria-label="全体を見る" title="全体を見る　⇧1" onClick={() => cv.look()}><Icon name="fit" /></button>
      <button type="button" className="icon-btn" aria-label="縮小する" title={`縮小する　${mod}−`} onClick={() => cv.zoomStep(-1)}><Icon name="minus" /></button>
      <button type="button" className="zoom-now" aria-label="拡大率。押すと100%に戻す" title={`100%に戻す　${mod}0`} onClick={() => cv.zoomTo(1)}>100%</button>
      <button type="button" className="icon-btn" aria-label="拡大する" title={`拡大する　${mod}+`} onClick={() => cv.zoomStep(1)}><Icon name="plus" /></button>
    </div>
  )
}

/** 次にできることを一つだけ、下に小さく出す。使い方が分かった後は出さない。 */
function Tip({ doc, any, ideas }: { doc: Inquiry; any: boolean; ideas: number }) {
  const linking = useS((s) => s.linking)
  const trace = useS((s) => s.trace)
  const quietly = useS((s) => !!(s.dragging.length || s.selected.length || s.lines.length || s.toast))
  if (linking) return <p className="tip on">{linking.length > 1 ? `${linking.length}枚から` : `「${short(doc, linking[0])}…」から`}つなぐ相手を押す<button type="button" className="btn text small" onClick={() => set({ linking: null })}>やめる</button></p>
  if (trace) return <p className="tip on">根拠になった材料だけを見せています<button type="button" className="btn text small" onClick={() => set({ trace: null })}>すべて見せる</button></p>
  if (!any || quietly || ideas > 1) return null
  return <p className="tip">{ideas ? '線を押すと、色や一言を変えたり、消したりできます' : '材料の端の丸を引くとつながります。空いた所から囲むと、まとめて選べます'}</p>
}

function Empty() {
  return (
    <div className="none-yet">
      <h2>この問いの材料は、まだありません</h2>
      <p>思いついたことから書き始めるか、左の「ほかの問い」から材料を出せます。</p>
      <button type="button" className="btn primary" onClick={() => newMemo()}>メモを書く<kbd>N</kbd></button>
    </div>
  )
}

// ほかの問い ---------------------------------------------------------------

/** 左の欄に出す、ほかの問い。材料を運んで離すと、その問いへ移る。 */
export function Others({ doc, q }: { doc: Inquiry; q: string }) {
  const beside = useS((s) => s.beside)
  const row = (id: string, text: string, n: number) => (
    <li key={id}>
      <button type="button" data-ask={id} className="other" aria-expanded={beside === id} onClick={() => set({ beside: beside === id ? null : id })}>
        {n <= 9 ? <kbd>{n}</kbd> : <span className="pad" />}
        <span><b>{text}</b><span className="meta">{doc.columns[id].length ? `材料${doc.columns[id].length}枚` : '材料なし'}{doc.questions.find((x) => x.id === id)?.answer?.trim() ? '・答えあり' : ''}</span></span>
      </button>
    </li>
  )
  return (
    <section className="others" aria-label="ほかの問い">
      <h2>ほかの問い</h2>
      <ul>{doc.questions.map((x, i) => x.id !== q && row(x.id, x.text, i + 1))}{row(INBOX, '未整理', 0)}</ul>
    </section>
  )
}

/** 今の板を離れずに、ほかの問いをのぞき、メモを置き、材料を出す。 */
function Beside({ doc, q }: { doc: Inquiry; q: string }) {
  const id = useS((s) => s.beside)
  const [text, setText] = useState('')
  const box = useRef<HTMLElement>(null)
  useEffect(() => { if (id) box.current?.querySelector<HTMLElement>('.icon-btn')?.focus({ preventScroll: true }) }, [id])
  if (!id || !doc.columns[id]) return null
  const other = doc.questions.find((x) => x.id === id)
  const here = new Set(cardsOn(doc, q))
  const close = () => { set({ beside: null }); document.querySelector<HTMLElement>(`[data-ask="${id}"]`)?.focus() }
  return (
    <aside ref={box} className="beside" aria-label="ほかの問い" onKeyDown={(e) => { if (e.key === 'Escape' && !composing(e)) { e.stopPropagation(); close() } }}>
      <header><h2>{other?.text ?? '未整理'}</h2><button type="button" className="icon-btn" aria-label="閉じる" onClick={close}><Icon name="close" /></button></header>
      <div className="beside-in">
        {other?.answer?.trim() && <p className="now"><b>今の答え</b>{other.answer}</p>}
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { park(id, text.trim()); setText('') } }}>
          <input className="field" aria-label="この問いへのメモ" placeholder="思いついたことを置いておく" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && composing(e)) e.preventDefault() }} />
          <button className="btn" disabled={!text.trim()}>置く</button>
        </form>
        <ul>
          {cardsOn(doc, id).map((c) => (
            <li key={c} className="card">
              <Face card={doc.cards[c]} still />
              {here.has(c) ? <p className="meta">この板にも出ています</p> : (
                <div className="beside-acts">
                  {/* 未整理の材料は、まだどの問いのものでもないので、移すだけにする。 */}
                  {other && <button type="button" className="btn small" onClick={() => { if (cv.area().w < 700) set({ beside: null }); lend([c]) }}>この板にも出す</button>}
                  <button type="button" className={`btn small${other ? ' text' : ''}`} onClick={() => bring(c, q)}>この問いへ移す</button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!cardsOn(doc, id).length && <p className="hint">まだ材料はありません。</p>}
      </div>
      {other && <footer><button type="button" className="btn" onClick={() => openBoard(id)}>この問いの板へ移る</button></footer>}
    </aside>
  )
}
function bring(id: string, q: string) {
  moveTo(q, [id])
  toast('この問いへ移しました', { undo })
}

// 章の流れ -----------------------------------------------------------------

/** 板の考察を読む順に並べ、今の答えを書いて、章にする。 */
export function Flow({ doc, q }: { doc: Inquiry; q: Question }) {
  const links = linksOn(doc, q.id)
  const ideas = cardsOn(doc, q.id).filter((id) => isIdea(doc, links, id))
  const rest = idleOn(doc, q.id).length
  const list = useRef<HTMLOListElement>(null)
  const move = (i: number, to: number) => {
    const next = [...ideas]
    next.splice(to, 0, ...next.splice(i, 1))
    commit(orderIdeas(doc, q.id, next))
  }
  const made = chapterFor(doc, q.id)
  return (
    <aside className="chat flow" aria-label="章の流れ">
      <header><h2>章の流れ</h2><button type="button" className="icon-btn" aria-label="閉じて、AIと話す" title="閉じて、AIと話す" onClick={() => set({ flow: false })}><Icon name="close" /></button></header>
      <div className="flow-in">
        <p className="meta">考察を読む順に並べ、今の答えを書くと、記事の1つの章になります。板の置き場所は変わりません。</p>
        {ideas.length ? (
          <ol ref={list}>
            {ideas.map((id, i) => {
              const base = basisOf(links, id)
              return (
                <li key={id} data-flip={`f:${id}`} data-idea={id}>
                  <div className="flow-head">
                    <span className="icon-btn grip" title="つかんで並べ替える" onPointerDown={(e) => sortBy(e, list.current!, ideas, (next) => commit(orderIdeas(get().doc!, q.id, next)))}><Icon name="grip" /></span>
                    <span className="tag idea">考察 {i + 1}</span>
                    <span className="spacer" />
                    <button type="button" className="icon-btn" aria-label={`考察${i + 1}を上へ`} disabled={!i} onClick={() => move(i, i - 1)}><Icon name="up" /></button>
                    <button type="button" className="icon-btn" aria-label={`考察${i + 1}を下へ`} disabled={i === ideas.length - 1} onClick={() => move(i, i + 1)}><Icon name="down" /></button>
                  </div>
                  <button type="button" className="flow-text" title="板で、根拠をたどる" onClick={() => { set({ trace: null }); follow(id) }}>
                    <span>{doc.cards[id].text || 'まだ何も書いていません'}</span>
                    <span className="meta">{base.map((l) => `${l.label ? `${l.label}：` : ''}${short(doc, l.a)}`).join('、')}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        ) : <p className="hint flow-none">考察はまだありません。板で材料を選び、「考察を書く」を押すと、ここに並びます。</p>}
        {rest > 0 && <p className="flow-rest"><span>考察につながっていない材料 {rest}枚</span><button type="button" className="link" onClick={showIdle}>板で見る</button></p>}
        <h3><label htmlFor="q-answer">この問いの、今の答え</label></h3>
        <AutoText id="q-answer" className="field" placeholder="考察を並べて、今の時点で言えることを一文で" value={q.answer ?? ''} onChange={(v) => {
          const d = get().doc!
          write({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, answer: v || undefined } : x)) }, `answer:${q.id}`)
        }} onKeyDown={(e) => { if (e.key === 'Escape' && !composing(e)) e.currentTarget.blur() }} />
      </div>
      <footer><button type="button" className="btn" disabled={!ideas.length && !q.answer?.trim()} onClick={makeChapter}>{made ? '章に反映して「組み立てる」で見る' : '章にして「組み立てる」で見る'}</button></footer>
    </aside>
  )
}

/** 考察の並べ替え。つかんだ行が指に付いてきて、ほかの行が道を空ける。 */
function sortBy(e: React.PointerEvent, ol: HTMLElement, ids: string[], done: (next: string[]) => void) {
  if (e.button) return
  e.preventDefault()
  const rows = [...ol.children] as HTMLElement[]
  const me = rows.find((r) => r.contains(e.target as Node))!
  const from = rows.indexOf(me)
  const tops = rows.map((r) => r.offsetTop)
  const size = me.offsetHeight + 8
  const y0 = e.clientY
  let to = from
  me.classList.add('carried')
  const move = (ev: PointerEvent) => {
    const dy = ev.clientY - y0
    const mid = tops[from] + dy + me.offsetHeight / 2
    to = rows.filter((r, i) => r !== me && tops[i] + r.offsetHeight / 2 < mid).length
    me.style.transform = `translateY(${dy}px)`
    rows.forEach((r, i) => { if (r !== me) r.style.transform = i > from && i <= to ? `translateY(${-size}px)` : i < from && i >= to ? `translateY(${size}px)` : '' })
  }
  const end = (ev: PointerEvent | KeyboardEvent) => {
    if (ev instanceof KeyboardEvent && ev.key !== 'Escape') return
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', end)
    removeEventListener('pointercancel', end)
    removeEventListener('keydown', end, true)
    const next = [...ids]
    if (ev.type === 'pointerup' && to !== from) {
      next.splice(to, 0, ...next.splice(from, 1))
      done(next)
    } else ev.stopPropagation()
    me.classList.remove('carried')
    rows.forEach((r) => (r.style.transform = ''))
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
  addEventListener('keydown', end, true)
}

