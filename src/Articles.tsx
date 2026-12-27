import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Place, Said, ShelfItem } from '../shared/types'
import { api } from './api'
import { day } from './ArticleView'
import { Figure } from './Figure'
import { Icon } from './icons'
import { Later } from './ReadView'
import { byTheme, sorted, toReview, type Sort } from './review'
import { find, snippet, type Indexed } from './search'
import { fail, useS } from './state'
import { splitId } from './slots'
import { askShelf, askThemes, clearShelf, setShelf, setSort, setTheme, shelf, stopShelf, stopThemes, useShelf, useSort } from './shelf'
import { archive, askDelete, useDesks } from './desks'
import { composing, InlineEdit, MenuButton } from './ui'

const link = (p: Place) => `#${p.id}/read/${p.part}`
/** 記事が少ない間は、並べ替えと見出しを出さない。 */
const FEW = 3

export function Articles() {
  const items = useShelf((s) => s.items)
  const q = useShelf((s) => s.q)
  const asked = useShelf((s) => s.asked)
  if (!items) return null
  if (!items.length) {
    return <div className="first shelf-first"><h1>記事はまだありません</h1><p>問いの材料を章に組み立てて清書すると、ここに並びます。</p><a className="btn" href="#">問いの一覧を見る</a></div>
  }
  return (
    <>
      <h1 className="sr">記事の一覧</h1>
      <AskBox />
      {q.trim() || asked ? <Found /> : <><Review /><Grid items={items} /></>}
    </>
  )
}

// 聞く --------------------------------------------------------------------

function AskBox() {
  const q = useShelf((s) => s.q)
  const busy = useShelf((s) => !!s.asked?.busy)
  return (
    <form className="shelf-ask" role="search" onSubmit={(e) => { e.preventDefault(); void askShelf() }}>
      <Icon name="search" />
      <input id="shelf-ask" className="field big" aria-label="記事を探す、記事に聞く" placeholder="うろ覚えの言葉で探す、聞く" autoComplete="off" value={q} onChange={(e) => setShelf({ q: e.target.value })}
        onKeyDown={(e) => {
          if (composing(e)) return void (e.key === 'Enter' && e.preventDefault())
          if (e.key === 'Escape') { e.preventDefault(); if (q || shelf().asked) clearShelf(); else e.currentTarget.blur() }
          if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLElement>('.home [data-go]')?.focus() }
        }} />
      {q && <button type="button" className="icon-btn" aria-label="消して一覧に戻る" onClick={() => { clearShelf(); document.getElementById('shelf-ask')?.focus() }}><Icon name="close" /></button>}
      <button className="btn primary big" title="自分の記事だけから、AIが答えます　Enter" disabled={!q.trim() || busy}>聞く</button>
    </form>
  )
}

function Found() {
  const q = useShelf((s) => s.q)
  const segs = useShelf((s) => s.segs)
  const hits = useMemo(() => (segs ? find(segs, q) : []), [segs, q])
  return (
    <div className="found">
      <Answer />
      {q.trim() && (
        <section aria-label="見つかった箇所">
          <h2>見つかった箇所</h2>
          {!segs ? <p className="hint">本文を読み込んでいます</p> : !hits.length ? <p className="hint">同じ言葉は見つかりません。「聞く」を押すと、言葉が違っていても探します。</p> : (
            <ul className="hits">
              {hits.map((h) => (
                <li key={h.id}>
                  <a data-go href={`#${h.id}/read`}><b><Marked text={h.title} q={q} /></b></a>
                  {h.segs.map((s) => <Passage key={s.part} s={s} q={q} />)}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
const Marked = ({ text, q }: { text: string; q: string }) => snippet(text, q, 160).map((x, i) => (x.hit ? <mark key={i}>{x.t}</mark> : x.t))
const Passage = ({ s, q }: { s: Indexed; q: string }) => (
  <a data-go className="passage" href={link(s)}>
    <span className="meta">{s.kind === 'answer' ? '今の答え' : s.under ?? { h: '見出し', table: '表', caption: '図の説明', code: 'コード', quote: '引用', p: '本文', title: '題名' }[s.kind]}</span>
    <span><Marked text={s.text} q={q} /></span>
  </a>
)

function Answer() {
  const asked = useShelf((s) => s.asked)
  const items = useShelf((s) => s.items)!
  const segs = useShelf((s) => s.segs)
  if (!asked) return null
  const { q, busy, reply, error } = asked
  const by = new Map(items.map((x) => [x.id, x]))
  const at = (p: Place) => segs?.find((s) => s.id === p.id && s.part === p.part)
  const refs = (s: Said, dated = false) => (
    <ul className="refs">
      {s.places.filter((p, i, l) => l.findIndex((x) => x.id === p.id && x.part === p.part) === i).map((p) => {
        const seg = at(p)
        const x = by.get(p.id)
        return x && <li key={p.id + p.part}><a data-go href={link(p)} title={seg?.text.slice(0, 200)}><b>{x.title}</b><span>{p.part === 'answer' ? '今の答え' : p.part === 'title' ? '' : seg?.under ?? seg?.text.slice(0, 20)}</span>{dated && <span>確かめた日 {day(x.checkedAt)}</span>}</a></li>
      })}
    </ul>
  )
  // 違う記事から答えている時は、どちらが新しいかが分かるようにする。
  const many = new Set(reply?.answer.flatMap((s) => s.places.map((p) => p.id))).size > 1
  const none = reply && !reply.answer.length && !reply.conflicts.length
  const next = async () => {
    try {
      location.hash = (await api.create(reply?.question || q)).id
    } catch (e) {
      fail(e)
    }
  }
  return (
    <section className="reply" aria-label="記事からの答え" aria-live="polite" aria-busy={busy}>
      <header><h2>{q}</h2>{busy ? <button type="button" className="btn small text" onClick={stopShelf}>止める</button> : <button type="button" className="icon-btn" aria-label="答えを閉じる" onClick={stopShelf}><Icon name="close" /></button>}</header>
      {busy && <><p className="meta">自分の記事だけから探しています</p><div className="skeleton">{[92, 70].map((w) => <span key={w} style={{ width: `${w}%` }} />)}</div></>}
      {error && <><p className="problem" role="alert">{error}</p><button type="button" className="btn small" onClick={() => void askShelf(q)}>もう一度聞く</button></>}
      {reply && (
        <>
          {none && <p className="none">まだ調べていません</p>}
          {reply.answer.map((s, i) => <div key={i} className="said-one"><p>{s.text}</p>{refs(s, many)}</div>)}
          {reply.conflicts.map((c, i) => (
            <div key={i} className="clash">
              <h3>記事どうしで食い違っています{c.point && `：${c.point}`}</h3>
              <div>{c.sides.map((s, k) => <div key={k}><p>{s.text}</p>{refs(s, true)}</div>)}</div>
            </div>
          ))}
          {(none || reply.missing) && (
            <div className="missing-note">
              {reply.missing && <p>{none ? reply.missing : `まだ調べていないこと：${reply.missing}`}</p>}
              <button type="button" className="btn small" title={reply.question || q} onClick={() => void next()}>新しい問いとして調べる</button>
              {reply.question && <span className="meta">「{reply.question}」</span>}
            </div>
          )}
        </>
      )}
    </section>
  )
}

// 見直すとよい記事 -------------------------------------------------------------

function Review() {
  const items = useShelf((s) => s.items)!
  const files = useShelf((s) => s.files)
  const list = useMemo(() => toReview(items, files, new Date()), [items, files])
  if (!list.length) return null
  return (
    <section className="review" aria-label="見直すとよい記事">
      <h2>見直すとよい記事</h2>
      <ul>
        {list.map(({ item, reason }) => (
          <li key={item.id}>
            <a data-go href={`#${item.id}/read`}><b>{item.title}</b><span>{reason.text}</span></a>
            <Later item={item} r={reason} />
          </li>
        ))}
      </ul>
    </section>
  )
}

// 一覧 --------------------------------------------------------------------

const SORTS: [Sort, string][] = [['theme', 'テーマ別'], ['new', '新しい順'], ['often', 'よく読む順']]

function Grid({ items }: { items: ShelfItem[] }) {
  const sort = useSort()
  const theming = useShelf((s) => s.theming)
  const few = items.length <= FEW
  const bare = items.some((x) => !x.theme)
  const groups = useMemo(() => (few || sort !== 'theme' ? [['', sorted(items, few ? 'new' : sort)] as [string, ShelfItem[]]] : byTheme(items)), [items, sort, few])
  const give = theming ? <span className="acts"><span className="spin" /><span className="meta">テーマを考えています</span><button type="button" className="btn small text" onClick={stopThemes}>止める</button></span>
    : bare && <button type="button" className="btn small" title="記事の題名、答え、見出しをAIに渡して分けます" onClick={() => void askThemes()}>テーマを付ける</button>
  return (
    <section className="shelf" aria-label="記事">
      {!few && (
        <header>
          <h2>記事<span className="num">{items.length}本</span></h2>
          <div className="seg" role="radiogroup" aria-label="並び順">
            {SORTS.map(([k, name]) => <button key={k} type="button" role="radio" aria-checked={sort === k} onClick={() => setSort(k)}>{name}</button>)}
          </div>
        </header>
      )}
      {groups.map(([name, list]) => (
        <div key={name || '-'} className="theme">
          {!few && sort === 'theme' && <div className="theme-head"><h3>{name || 'テーマなし'}<span className="num">{list.length}</span></h3>{!name && give}</div>}
          <ul className="cards">{list.map((x) => <Tile key={x.id} x={x} items={items} themed={!few && sort === 'theme'} />)}</ul>
        </div>
      ))}
    </section>
  )
}

function Tile({ x, items, themed }: { x: ShelfItem; items: ShelfItem[]; themed: boolean }) {
  const hero = useS((s) => s.hero === x.id)
  const [naming, setNaming] = useState(false)
  const themes = [...new Set(items.map((i) => i.theme?.name).filter((n): n is string => !!n))]
  const shut = useDesks((s) => (s.list ? !!s.list.find((d) => d.id === splitId(x.id)[0])?.archivedAt : !!x.archivedAt))
  return (
    <li className={`tile${x.thumb ? '' : ' words'}`} data-tile={x.id}>
      <a data-go href={`#${x.id}/read`}>
        {x.thumb ? <div className="pic" style={hero ? { viewTransitionName: 'art-pic' } : undefined}><Pic x={x} now={hero} /></div>
          : <p className="big-answer">{x.answer.trim() || x.lead || '今の答えは、まだ書いていません'}</p>}
        <b style={hero ? { viewTransitionName: 'art-title' } : undefined}>{x.title}</b>
        {x.thumb && <span className="answer">{x.answer.trim() || x.lead || '今の答えは、まだ書いていません'}</span>}
      </a>
      <div className="foot">
        {naming ? (
          <>
            <InlineEdit value={x.theme?.name ?? ''} label="テーマ" placeholder="テーマの名前" done={(t) => { setNaming(false); if (t !== null && t.trim() !== (x.theme?.name ?? '')) setTheme(x, t.trim()) }} />
          </>
        ) : <span className="meta">{[`${day(x.checkedAt)}に確認`, !themed && x.theme?.name].filter(Boolean).join('・')}</span>}
        <MenuButton label={`「${x.title}」の操作`} items={() => [
          { label: '編集する', run: () => (location.hash = `${x.id}/article`) },
          ...themes.filter((t) => t !== x.theme?.name).slice(0, 8).map((t, i) => ({ label: `テーマを「${t}」にする`, gap: !i, run: () => setTheme(x, t) })),
          { label: x.theme?.name ? 'テーマの名前を書く' : '新しいテーマを付ける', gap: !themes.length, run: () => setNaming(true) },
          ...(x.theme?.name ? [{ label: 'テーマを外す', run: () => setTheme(x, '') }] : []),
          { label: '机を開く', gap: true, run: () => (location.hash = splitId(x.id)[0]) },
          shut ? { label: '机を問いの一覧に戻す', run: () => void archive([splitId(x.id)[0]], false) } : { label: '机をしまう（記事は残る）', run: () => void archive([splitId(x.id)[0]]) },
          { label: '消す…', danger: true, gap: true, run: () => void askDelete(splitId(x.id)[0]) },
        ]} />
      </div>
    </li>
  )
}

/** 縮小版を描く順番待ち。一コマに一つずつにして、スクロールを止めない。 */
const queue: (() => void)[] = []
let running = false
function later(job: () => void) {
  queue.push(job)
  if (running) return
  running = true
  const step = () => {
    queue.shift()?.()
    if (queue.length) setTimeout(() => requestAnimationFrame(step), 24)
    else running = false
  }
  requestAnimationFrame(step)
}
const figures = new Map<string, Promise<{ html?: string; look?: 'app' | 'own' }>>()

/** 縮小版の図を描く幅。記事より狭くして、縮めても字と形が見えるようにする。 */
const WIDE = 460

/** 記事の図か写真の縮小版。見えている間だけ描く。図は記事と同じ掃除と隔離を通す。 */
function Pic({ x, now }: { x: ShelfItem; now: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(now)
  const [fig, setFig] = useState<{ html?: string; look?: 'app' | 'own' } | null>(null)
  const [k, setK] = useState(0.57)
  const mini = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const key = `${x.id} ${x.updatedAt}`
  useLayoutEffect(() => setK(ref.current!.clientWidth / WIDE), [])
  // 低い図は、枠の真ん中に置く。
  useEffect(() => {
    if (!mini.current) return
    const o = new ResizeObserver(() => mini.current && setTop(Math.max(0, (ref.current!.clientHeight - mini.current.offsetHeight * k) / 2)))
    o.observe(mini.current)
    return () => o.disconnect()
  }, [near, fig, k])
  useEffect(() => {
    const box = ref.current!.closest('.home')
    const size = new ResizeObserver(() => ref.current && setK(ref.current.clientWidth / WIDE))
    size.observe(ref.current!)
    let want = false
    const see = new IntersectionObserver(([e]) => {
      want = e.isIntersecting
      if (want) later(() => want && setNear(true))
      else setNear(false)
    }, { root: box, rootMargin: '240px 0px' })
    see.observe(ref.current!)
    return () => {
      want = false
      see.disconnect()
      size.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!near || x.thumb?.type !== 'figure') return
    let live = true
    if (!figures.has(key)) figures.set(key, api.articleFigure(x.id).catch(() => { figures.delete(key); return {} }))
    void figures.get(key)!.then((f) => live && setFig(f))
    return () => { live = false }
  }, [near, key])
  return (
    <div ref={ref} className="pic-in" aria-hidden="true" inert>
      {near && (x.thumb?.type === 'image' ? <img src={api.raw(x.thumb.imageId)} alt="" decoding="async" /> : fig?.html && <div ref={mini} className="mini" style={{ width: WIDE, transform: `translateY(${top}px) scale(${k})` }}><Figure html={fig.html} look={fig.look} title="図の縮小版" /></div>)}
    </div>
  )
}

/** 矢印で、見た目の並びの通りに移る。 */
export function moveTile(dir: 'up' | 'down' | 'left' | 'right') {
  const all = [...document.querySelectorAll<HTMLElement>('.home [data-go]')]
  const now = document.activeElement as HTMLElement
  const i = all.indexOf(now)
  if (i < 0) return all[0]?.focus()
  const a = now.getBoundingClientRect()
  const [cx, cy] = [a.left + a.width / 2, a.top + a.height / 2]
  const best = all.flatMap((el) => {
    if (el === now) return []
    const r = el.getBoundingClientRect()
    const [dx, dy] = [r.left + r.width / 2 - cx, r.top + r.height / 2 - cy]
    const row = Math.abs(r.top - a.top) < 40
    const ok = dir === 'left' ? row && dx < 0 : dir === 'right' ? row && dx > 0 : dir === 'up' ? !row && dy < 0 : !row && dy > 0
    return ok ? [{ el, d: dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy) * 3 + Math.abs(dx) }] : []
  }).sort((x, y) => x.d - y.d)[0]?.el
  if (best) best.focus()
  else if (dir === 'up') document.getElementById('shelf-ask')?.focus()
}
