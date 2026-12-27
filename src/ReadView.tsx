import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Due, Inquiry, Part } from '../shared/types'
import { api } from './api'
import { day, Evidence, useLabels } from './ArticleView'
import { isEmpty, numbers, pastOf, textOf } from './article'
import { onCite, Still } from './Figure'
import { dueName, localDay, reasonsOf, related, type Reason } from './review'
import { Labels } from './Rich'
import { backToDesk, fail, get, set, setView, useS } from './state'
import { addDue, dropDue, loadShelf, snooze, stillTrue, useItem, useShelf } from './shelf'
import { composing, MenuButton, useKeepPlace } from './ui'
import { Icon } from './icons'
import { artId } from './slots'

/** 記事を読む表示。記事のブロックをそのまま、読むだけの形で出す。 */

const shown = (doc: Inquiry) => doc.article!.parts.filter((p) => !p.draft && !isEmpty(p))
const heading = (p: Part) => p.type === 'h'
const VISUAL = new Set<Part['type']>(['table', 'figure', 'image'])

/** 要点に残すもの：大見出し、その最初の文章、表、図、写真。 */
export function gist(parts: Part[]): Set<string> {
  const keep = new Set<string>()
  let first = true
  for (const p of parts) {
    if (heading(p) && p.level !== 3) { keep.add(p.id); first = true }
    else if (VISUAL.has(p.type)) keep.add(p.id)
    else if (p.type === 'p' && first) { keep.add(p.id); first = false }
  }
  return keep
}
/** 隠せるものが少ない記事は、はじめから全文を出す。 */
const long = (parts: Part[]) => parts.length - gist(parts).size >= 4

// 行き来 -------------------------------------------------------------------

/** 読む表示と編集の画面で、同じ段落が同じ高さに来るようにする。 */
export function swapRead() {
  const s = get()
  if (!s.doc?.article) return
  const box = () => document.querySelector<HTMLElement>('.article')
  const all = () => [...document.querySelectorAll<HTMLElement>('.article [data-part]')]
  const top = box()?.getBoundingClientRect().top ?? 0
  const here = box()?.scrollTop ? all().find((el) => el.getBoundingClientRect().bottom > top + 24) : undefined
  const gap = here ? here.getBoundingClientRect().top - top : 0
  const ids = s.doc.article.parts.map((p) => p.id)
  setView(s.view === 'read' ? 'article' : 'read')
  const now = box()
  if (!now) return
  if (!here) return void (now.scrollTop = 0)
  const from = ids.indexOf(here.dataset.part!)
  const to = all().filter((el) => ids.indexOf(el.dataset.part!) <= from).at(-1)
  if (to) now.scrollTop += to.getBoundingClientRect().top - now.getBoundingClientRect().top - (to.dataset.part === here.dataset.part ? gap : 24)
}

const places = new Map<string, number>()
/** 記事ごとの「要点」と「全文」の選び方 */
const modes = new Map<string, 'gist' | 'all'>()

export function flash(el: HTMLElement | null | undefined) {
  if (!el) return
  el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  el.classList.remove('lit')
  void el.offsetWidth
  el.classList.add('lit')
  setTimeout(() => el.classList.remove('lit'), 2600)
}

export function ReadView({ doc }: { doc: Inquiry }) {
  const a = doc.article!
  const labels = useLabels(doc)
  const ref = useRef<HTMLDivElement>(null)
  const jump = useS((s) => s.jump)
  const item = useItem(artId(doc))
  const parts = shown(doc)
  const canFold = long(parts)
  const [mode, setMode] = useState(() => (jump ? 'all' : modes.get(artId(doc)) ?? 'gist'))
  const [open, setOpen] = useState<Set<string>>(new Set())
  const all = !canFold || mode === 'all'
  const keep = useMemo(() => gist(parts), [a.parts])
  useKeepPlace(ref, '.part, .art-head > *')
  useLayoutEffect(() => {
    if (ref.current && !get().jump) ref.current.scrollTop = places.get(artId(doc)) ?? 0
    // 矢印とSpaceで、そのまま読み進められるようにする。
    ref.current?.focus({ preventScroll: true })
  }, [artId(doc)])
  useEffect(() => {
    void api.countRead(artId(doc)).catch(fail)
    void loadShelf(false)
  }, [artId(doc)])
  useEffect(() => {
    if (!jump) return
    const go = (again = false) => {
      const el = document.querySelector<HTMLElement>(jump.part === 'title' ? '.read-title' : jump.part === 'answer' ? '.answer-box' : `.article.read [data-part="${CSS.escape(jump.part)}"]`)
      const r = el?.getBoundingClientRect()
      if (again && (!r || (r.top < innerHeight * 0.8 && r.bottom > 80))) return
      flash(el)
    }
    setMode('all')
    set({ jump: null })
    setTimeout(() => go(), 40)
    // 図の高さが後から決まり、示した所がずれた時だけ合わせ直す。
    setTimeout(() => go(true), 700)
  }, [jump])
  const choose = (m: 'gist' | 'all') => {
    modes.set(artId(doc), m)
    setMode(m)
    setOpen(new Set())
  }

  // 隠したものは、続きごとに一つのボタンにまとめる。
  const rows: (Part | Part[])[] = []
  for (const p of parts) {
    if (all || keep.has(p.id)) rows.push(p)
    else if (Array.isArray(rows.at(-1))) (rows.at(-1) as Part[]).push(p)
    else rows.push([p])
  }
  const block = (p: Part) => (
    <div key={p.id} data-part={p.id} className={`part ${p.type}${p.level === 3 ? ' small' : ''}`} style={p.id === item?.thumb?.part ? { viewTransitionName: 'art-pic' } : undefined}>
      <Still body={p} article={a} />
    </div>
  )
  return (
    <Labels value={labels}>
      <div ref={ref} className={`article reading read${a.hideCites ? ' quiet' : ''}`} tabIndex={-1} onScroll={(e) => places.set(artId(doc), e.currentTarget.scrollTop)} onClick={onCite}>
        <article className="paper">
          <header className="art-head">
            <h1 className="art-title read-title" style={{ viewTransitionName: 'art-title' }}>{a.title.trim() || doc.title}</h1>
            {a.answer.trim() && <div className="answer-box"><b className="answer-label">今の答え</b><p className="answer-text">{a.answer}</p></div>}
            {!a.answer.trim() && <p className="no-answer">今の答えは、まだ書いていません。<button type="button" className="btn small text" onClick={() => { swapRead(); document.querySelector<HTMLElement>('.answer-box textarea')?.focus() }}>答えを書く</button></p>}
            <Check doc={doc} />
            {doc.premises.length > 0 && <div className="read-premises"><b>前提</b><ul>{doc.premises.map((p, i) => <li key={i}>{p}</li>)}</ul></div>}
          </header>
          {canFold && (
            <div className="seg fold" role="radiogroup" aria-label="読む量">
              <button type="button" role="radio" aria-checked={!all} onClick={() => choose('gist')}>要点</button>
              <button type="button" role="radio" aria-checked={all} onClick={() => choose('all')}>全文</button>
            </div>
          )}
          <div className="parts">
            {rows.map((r) => {
              if (!Array.isArray(r)) return block(r)
              if (open.has(r[0].id)) return r.map(block)
              return <button key={r[0].id} type="button" className="btn small text more" onClick={() => setOpen(new Set([...open, r[0].id]))}>続きを読む（{r.length}）</button>
            })}
          </div>
        </article>
      </div>
    </Labels>
  )
}

/** 答えのすぐ下で、今も正しいかを決める。 */
function Check({ doc }: { doc: Inquiry }) {
  const a = doc.article!
  const item = useItem(artId(doc))
  const files = useShelf((s) => s.files[artId(doc)])
  const today = localDay(a.checkedAt) === localDay(new Date())
  // 残っている確かめることは、右の欄に全部出しているので、ここでは繰り返さない。
  const reasons = item ? reasonsOf(item, files ?? [], new Date()).filter((r) => r.type !== 'todo') : []
  return (
    <div className="check-row">
      {reasons.map((r) => <Why key={r.key} doc={doc} r={r} />)}
      <div className="acts">
        <span className="meta">確かめた日　{day(a.checkedAt)}</span>
        {(!today || reasons.some((r) => r.type === 'file')) && <button type="button" className={`btn small${reasons.length ? ' primary' : ''}`} onClick={stillTrue}>今もこの通り</button>}
        <button type="button" className="btn small" title="材料が残った机に戻る" onClick={() => setView('desk')}>続きを調べる</button>
      </div>
    </div>
  )
}

function Why({ doc, r }: { doc: Inquiry; r: Reason }) {
  const item = useItem(artId(doc))!
  return (
    <section className="why" aria-label="見直す理由">
      <div className="why-head">
        <p>{r.text}</p>
        <Later item={item} r={r} />
      </div>
      {r.changes?.map((f) => (
        <div key={f.key} className="diff">
          <p><b>切り出した時</b><span>{f.was}</span></p>
          {f.state === 'changed' && <p><b>今</b><span>{f.now ?? '近い箇所が見当たりません'}</span></p>}
        </div>
      ))}
    </section>
  )
}

export function Later({ item, r }: { item: Parameters<typeof snooze>[0]; r: Reason }) {
  return (
    <>
      <button type="button" className="btn small text" onClick={() => snooze(item, r, false)}>1か月後にまた知らせる</button>
      <MenuButton label={`「${item.title}」の知らせの操作`} items={() => [{ label: 'もう知らせない（この理由だけ）', run: () => snooze(item, r, true) }]} />
    </>
  )
}

// 右 ---------------------------------------------------------------------

export function ReadSide({ doc }: { doc: Inquiry }) {
  const a = doc.article!
  const cite = useS((s) => s.cite)
  const items = useShelf((s) => s.items)
  const item = useItem(artId(doc))
  const no = numbers(a)
  const heads = shown(doc).filter(heading)
  const near = item && items ? related(item, items) : []
  const todos = a.todos.filter((t) => !t.done)
  const past = pastOf(a)
  return (
    <aside className="chat advice art-side read-side" aria-label="この記事について">
      <div className="log">
        {cite && (
          <>
            <div className="side-title"><h2>根拠の材料</h2><button type="button" className="icon-btn" aria-label="根拠を閉じる" onClick={() => set({ cite: null })}><Icon name="close" /></button></div>
            <Evidence doc={doc} id={cite} no={no.get(cite)} />
          </>
        )}
        {heads.length > 3 && <Toc heads={heads} />}
        {near.length > 0 && (
          <>
            <h2>つながる記事</h2>
            <ul className="near">{near.map((n) => <li key={n.item.id}><a href={`#${n.item.id}/read`}><b>{n.item.title}</b><span className="meta">{n.why}</span></a></li>)}</ul>
          </>
        )}
        {todos.length > 0 && (
          <>
            <h2>あとで確かめること</h2>
            <ul className="left-todos">{todos.map((t) => <li key={t.id}><span>{t.text}</span><button type="button" className="btn small text" title="この問いを机に足して、広げるに移る" onClick={() => backToDesk(t.text)}>机に足して調べる</button></li>)}</ul>
          </>
        )}
        {item && <Dues key={artId(doc)} item={item} />}
        {past.length > 0 && (
          <>
            <h2>答えの移り変わり</h2>
            <ol className="past">
              <li><span className="meta">今の答え{a.answerAt && `　${day(a.answerAt)}`}</span><p>{a.answer}</p></li>
              {past.map((x) => <li key={x.at}><span className="meta">{day(x.at)}</span><p>{x.text}</p></li>)}
            </ol>
          </>
        )}
      </div>
    </aside>
  )
}

function Toc({ heads }: { heads: Part[] }) {
  const [now, setNow] = useState(heads[0]?.id)
  // 記事の終わり近くでは、選んだ見出しが上まで来ない。本人が動かすまでは、選んだ所を示しておく。
  const chosen = useRef<string | null>(null)
  useEffect(() => {
    const box = document.querySelector<HTMLElement>('.article.read')
    if (!box) return
    let wait = 0
    const note = () => {
      cancelAnimationFrame(wait)
      wait = requestAnimationFrame(() => {
        if (chosen.current) return setNow(chosen.current)
        const top = box.getBoundingClientRect().top + 120
        const at = heads.findLast((h) => { const el = box.querySelector(`[data-part="${h.id}"]`); return !!el && el.getBoundingClientRect().top < top })
        setNow(at?.id ?? heads[0].id)
      })
    }
    const free = () => { chosen.current = null }
    note()
    box.addEventListener('scroll', note, { passive: true })
    for (const e of ['wheel', 'keydown', 'pointerdown']) box.addEventListener(e, free, { passive: true })
    return () => {
      box.removeEventListener('scroll', note)
      for (const e of ['wheel', 'keydown', 'pointerdown']) box.removeEventListener(e, free)
    }
  }, [heads.map((h) => h.id).join()])
  return (
    <nav aria-label="目次">
      <h2>目次</h2>
      <ul className="toc">
        {heads.map((h) => (
          <li key={h.id} className={h.level === 3 ? 'small' : ''}>
            <button type="button" aria-current={h.id === now ? 'true' : undefined} onClick={() => {
              chosen.current = h.id
              setNow(h.id)
              const el = document.querySelector<HTMLElement>(`.article.read [data-part="${h.id}"]`)
              // 要点で隠れている小見出しは、全文にして示す。
              if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' })
              else set({ jump: { part: h.id, nonce: Date.now() } })
            }}>{textOf(h)}</button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** 見直す時期。本人が決めるか、頼んで出た案から選ぶ。 */
function Dues({ item }: { item: NonNullable<ReturnType<typeof useItem>> }) {
  const [form, setForm] = useState(false)
  const [when, setWhen] = useState('')
  const [date, setDate] = useState('')
  const [text, setText] = useState('')
  const [ideas, setIdeas] = useState<(Omit<Due, 'id' | 'createdAt'> & { place: string })[] | null>(null)
  const [busy, setBusy] = useState<AbortController | null>(null)
  const [error, setError] = useState('')
  const ok = text.trim() && (when === 'date' ? date > localDay(new Date()) : when)
  const add = () => {
    if (!ok) return
    addDue(item, { ...(when === 'date' ? { date } : { month: Number(when) }), text: text.trim() })
    setForm(false)
    setText('')
  }
  const ask = async () => {
    const ctl = new AbortController()
    setBusy(ctl)
    setError('')
    try {
      const got = await api.dues(item.id, ctl.signal)
      const has = new Set(item.dues?.map((d) => `${d.month ?? d.date}`))
      if (!ctl.signal.aborted) setIdeas(got.dues.filter((d) => !has.has(`${d.month ?? d.date}`)))
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'うまく受け取れませんでした')
    }
    setBusy(null)
  }
  useEffect(() => () => busy?.abort(), [busy])
  return (
    <section className="dues" aria-label="見直す時期">
      <h2>見直す時期</h2>
      {!!item.dues?.length && (
        <ul>{item.dues.map((d) => <li key={d.id}><span><b>{dueName(d)}</b>{d.text}</span><button type="button" className="icon-btn" aria-label={`「${d.text}」を外す`} onClick={() => dropDue(item, d.id)}><Icon name="close" size={16} /></button></li>)}</ul>
      )}
      {!item.dues?.length && !form && !ideas && <p className="hint">決めておくと、その時期に一覧で知らせます。</p>}
      {ideas && (
        <div className="ideas">
          <span className="tag ai">AIの案</span>
          {!ideas.length && <p className="hint">記事に、時期の決まったことは見当たりませんでした。</p>}
          {ideas.map((d, i) => (
            <div key={i}><p><b>{dueName(d)}</b>{d.text}</p>
              <div className="acts">
                <button type="button" className="btn small" onClick={() => { const { place: _, ...due } = d; addDue(item, due); const left = ideas.filter((x) => x !== d); setIdeas(left.length ? left : null) }}>この時期を入れる</button>
                <button type="button" className="btn small text" onClick={() => set({ jump: { part: d.place, nonce: Date.now() } })}>もとの文</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <p className="problem" role="alert">{error}</p>}
      {form ? (
        <form ref={(el) => el?.scrollIntoView({ block: 'nearest' })} onSubmit={(e) => { e.preventDefault(); add() }}>
          <select className="field" autoFocus aria-label="いつ" value={when} onChange={(e) => setWhen(e.target.value)}>
            <option value="" disabled>いつ見直すか</option>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>毎年{i + 1}月</option>)}
            <option value="date">日を決める</option>
          </select>
          {when === 'date' && <input type="date" className="field" aria-label="見直す日" min={localDay(new Date())} value={date} onChange={(e) => setDate(e.target.value)} />}
          <input className="field" aria-label="その時期にすること" placeholder="例：水やりを春の間隔へ" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && composing(e)) e.preventDefault() }} />
          <div className="acts"><button className="btn small" disabled={!ok}>決める</button><button type="button" className="btn small text" onClick={() => setForm(false)}>やめる</button></div>
        </form>
      ) : (
        <div className="acts">
          <button type="button" className="btn small" onClick={() => setForm(true)}>時期を決める</button>
          {busy ? <><span className="spin" /><span className="meta">記事を読んでいます</span><button type="button" className="btn small text" onClick={() => { busy.abort(); setBusy(null) }}>止める</button></>
            : !ideas && <button type="button" className="btn small text" onClick={() => void ask()}>AIに案を出してもらう</button>}
        </div>
      )}
    </section>
  )
}
