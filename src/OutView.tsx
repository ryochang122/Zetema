import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Body, Dest, Inquiry, Post, Run } from '../shared/types'
import { api } from './api'
import { day } from './ArticleView'
import { setCell, textOf } from './article'
import { Figure } from './Figure'
import { Icon } from './icons'
import { inspect, KIND_NAME, unseen, type Find } from './inspect'
import { aboutRow, ANSWER, checkPost, DEST_NAME, DESTS, edit, IMAGES, joinPost, keepEdit, lostSoft, movePost, nums, outOf, pictured, POST, readable, rephrase, revert, setPosts, signOf, signOut, splitPost, stalePost, TITLE, viewOf, withOut, type OutBlock, type OutRow, type View } from './out'
import { marker, toMarkdown } from './outform'
import { askLook, askPosts, clearSent, copy, cutByHand, CUTTING, isSent, LOOKING, saveHtml, saveImages, saveMarkdown, shotsOf, tasksOf, usePics, type Pics, type Shown, type Task } from './outdo'
import { Labels, Rich } from './Rich'
import { flash } from './ReadView'
import { commit, get, setDest, setView, toast, undo, useS, write } from './state'
import type { Label } from './richdom'
import { AutoText, composing, MenuButton, mod } from './ui'
import { Waiting } from './Waiting'
import { X_MAX, xWeight } from './xcount'

const ABOUT: Record<Dest, string> = {
  html: '図も写真も入った1つのファイルです。通信なしで、いつでも同じ見た目で開けます。',
  md: 'ほかのアプリで続きを書ける、文字のファイルです。図と写真は画像にして、一緒にまとめます。',
  note: '本文をコピーして貼ります。表と図は画像になるので、印の所に入れます。',
  x: '',
}

interface Ctx { doc: Inquiry; view: View; pics: Pics; making: number; shots: Shown[]; tasks: Task[]; finds: Find[]; rest: Find[] }
const Out = createContext<Ctx>(null!)
const useOut = () => useContext(Out)

/** 真ん中と右の欄で、同じ計算と同じ画像を使う。 */
export function OutScope({ doc, children }: { doc: Inquiry; children: React.ReactNode }) {
  const dest = useS((s) => s.dest)
  const view = useMemo(() => viewOf(doc, dest), [doc.article, doc.outs, doc.cards, doc.resources, dest])
  const { pics, making } = usePics(view)
  const shots = useMemo(() => shotsOf(view, pics), [view, pics])
  const tasks = useMemo(() => tasksOf(doc, view, shots), [doc.outs, view, shots])
  const finds = useMemo(() => inspect(doc, view), [doc.outs, doc.advice?.looked, doc.premises, view])
  const rest = useMemo(() => unseen(doc, view, finds), [doc.outs, view, finds])
  const labels = useMemo<Label>(() => (ids) => nums(view, ids).map((n) => ({ id: String(n), text: String(n) })), [JSON.stringify([...view.no]), view.quiet])
  return <Out.Provider value={{ doc, view, pics, making, shots, tasks, finds, rest }}><Labels value={labels}>{children}</Labels></Out.Provider>
}

const change = (key: string, patch: Parameters<typeof edit>[3]) => write(edit(get().doc!, get().dest, key, patch), `out:${get().dest}:${key}`)

// 真ん中 ------------------------------------------------------------------

const places = new Map<string, number>()
export function OutPage() {
  const { doc, view } = useOut()
  const { dest } = view
  const long = dest === 'x' && outOf(doc, 'x').form === 'long'
  const [raw, setRaw] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const where = `${doc.id}:${dest}`
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = places.get(where) ?? 0
  }, [where])
  return (
    <div className="out">
      <div className="out-bar">
        <div className="seg" role="radiogroup" aria-label="載せる先">
          {DESTS.map((d, i) => <button key={d} type="button" role="radio" aria-checked={d === dest} title={`${DEST_NAME[d]}　${i + 1}`} onClick={() => setDest(d)}>{DEST_NAME[d]}</button>)}
        </div>
        {dest === 'md' && (
          <div className="seg end" role="radiogroup" aria-label="見せ方">
            <button type="button" role="radio" aria-checked={!raw} onClick={() => setRaw(false)}>読む形</button>
            <button type="button" role="radio" aria-checked={raw} onClick={() => setRaw(true)}>ファイルの中身</button>
          </div>
        )}
        {dest === 'x' && (
          <div className="seg end" role="radiogroup" aria-label="投稿の形">
            <button type="button" role="radio" aria-checked={!long} onClick={() => setForm(undefined)}>続ける投稿</button>
            <button type="button" role="radio" aria-checked={long} onClick={() => setForm('long')}>長文の記事</button>
          </div>
        )}
      </div>
      <div ref={ref} className="article reading out-page" tabIndex={-1} onScroll={(e) => places.set(where, e.currentTarget.scrollTop)}>
        {dest === 'x' && !long ? <Thread /> : dest === 'md' && raw ? <Raw /> : <Sheet long={long} />}
      </div>
    </div>
  )
}
const setForm = (form: 'long' | undefined) => {
  const d = get().doc!
  const { form: was, ...rest } = outOf(d, 'x')
  if (was !== form) commit({ ...d, outs: { ...d.outs, x: { ...rest, ...(form && { form }) } } })
}

function Raw() {
  const { view, shots } = useOut()
  return <article className="paper"><pre className="codebox raw">{toMarkdown(view, shots)}</pre></article>
}

function Sheet({ long }: { long: boolean }) {
  const { doc, view } = useOut()
  const { dest } = view
  return (
    <article className="paper">
      <p className="meta out-about">{long ? '「記事」の機能で載せる形です。Xの有料プランだけで使えます。表と図とコードは画像になります。' : ABOUT[dest]}ここで直しても、元の記事は変わりません。</p>
      <section className={`out-block${view.title.edited ? ' edited' : ''}`} data-out={TITLE}>
        <AutoText className="art-title" aria-label="書き出す題名" value={view.title.text} onChange={(t) => change(TITLE, { text: t.replace(/\n/g, ' ') })} />
        <Mark k={TITLE} edited={view.title.edited} stale={view.title.stale} was={view.title.was} />
      </section>
      {(view.answer.was.trim() || view.answer.edited) && (
        <section className={`out-block${view.answer.edited ? ' edited' : ''}`} data-out={ANSWER}>
          {view.answer.text.trim() || view.answer.edited ? <div className="answer-box"><label htmlFor="out-answer">今の答え</label><AutoText id="out-answer" value={view.answer.text} onChange={(text) => change(ANSWER, { text })} /></div> : null}
          <Mark k={ANSWER} edited={view.answer.edited} stale={view.answer.stale} was={view.answer.was} />
        </section>
      )}
      {dest === 'html' && <p className="meta out-checked">確かめた日　{day(doc.article!.checkedAt)}</p>}
      {view.blocks.map((b) => <Block key={b.key} b={b} />)}
      {view.rows.length > 0 && (
        <section className="part sources">
          <h3 className="h2">{view.heading}</h3>
          <ul>{view.rows.map((r) => <Source key={r.id} r={r} />)}</ul>
        </section>
      )}
      <p className="meta out-omit">前提、材料、あとで確かめること、根拠の種類の印は、書き出しに入りません。</p>
    </article>
  )
}

/** 書き出し用に直した印と、元に戻す操作 */
function Mark({ k, edited, stale, was }: { k: string; edited: boolean; stale: boolean; was: string }) {
  const [show, setShow] = useState(false)
  const { view } = useOut()
  if (stale) {
    return (
      <div className="out-stale" role="status">
        <p><b>直した後に、元の記事が変わりました</b></p>
        <p className="said"><b>今の記事</b>{was}</p>
        <div className="acts">
          <button type="button" className="btn small" onClick={() => commit(revert(get().doc!, view.dest, k))}>今の記事の文にする</button>
          <button type="button" className="btn small text" onClick={() => commit(keepEdit(get().doc!, view.dest, k))}>直した文のまま使う</button>
        </div>
      </div>
    )
  }
  if (!edited) return null
  return (
    <div className="out-mark">
      <span className="tag view">書き出し用に直した</span>
      <button type="button" className="btn small text" aria-expanded={show} onClick={() => setShow(!show)}>元の文</button>
      <button type="button" className="btn small text" onClick={() => commit(revert(get().doc!, view.dest, k))}>元に戻す</button>
      {show && <p className="said">{was}</p>}
    </div>
  )
}

const Block = memo(function Block({ b }: { b: OutBlock }) {
  const { view } = useOut()
  const { dest } = view
  if (b.off) {
    return (
      <div className="out-off" data-out={b.key}>
        <span className="meta">外した：{textOf(b.was).slice(0, 60) || '図か写真'}</span>
        <button type="button" className="btn small text" onClick={() => commit(edit(get().doc!, dest, b.key, { off: undefined }))}>戻す</button>
      </div>
    )
  }
  return (
    <section className={`out-block part ${b.body.type}${b.body.level === 3 ? ' small' : ''}${b.edited ? ' edited' : ''}`} data-out={b.key}>
      <Inside b={b} />
      <button type="button" className="icon-btn out-x" aria-label={`「${textOf(b.body).slice(0, 20) || '図か写真'}」を外す`} title="書き出しから外す" onClick={() => {
        commit(edit(get().doc!, dest, b.key, { off: true }))
        toast('書き出しから外しました。元の記事には残っています', { undo })
      }}><Icon name="close" size={16} /></button>
      <Mark k={b.key} edited={b.edited} stale={b.stale} was={readable(b.was)} />
    </section>
  )
})

function Inside({ b }: { b: OutBlock }) {
  const { view, pics, shots } = useOut()
  const { body, key } = b
  const put = (patch: Partial<Body>) => change(key, { body: { ...body, ...patch } })
  const text = (label: string, className: string, format = false) => <Rich id={`out:${key}`} runs={body.text ?? []} label={label} className={className} format={format} onChange={(runs) => put({ text: runs })} />
  if (pictured(view.dest, body)) {
    const got = pics.get(key)
    const mine = shots.filter((s) => s.key === key)
    return (
      <>
        {view.dest === 'html' ? (body.type === 'figure' ? <Figure html={body.html ?? ''} look={body.look} title="図" /> : <img src={api.raw(body.imageId!)} alt="" />)
          : typeof got === 'string' ? <p className="problem" role="alert">{got}</p>
            : !got ? <div className="shot-wait"><span className="spin" /><span className="meta">画像にしています</span></div>
              : mine.map((s) => <Picture key={s.id} s={s} />)}
        {(body.type === 'figure' || body.type === 'image' || !!body.text?.length) && <div className="caption-row">{text('説明', 'caption')}{!!nums(view, body.cards).length && <span className="meta">{nums(view, body.cards).map((n) => `[${n}]`).join('')}</span>}</div>}
      </>
    )
  }
  if (body.type === 'h') return text('見出し', body.level === 3 ? 'h3' : 'h2')
  if (body.type === 'quote') return text('引用', 'quote')
  if (body.type === 'code') return <AutoText className="codebox" aria-label="コード" spellCheck={false} value={body.code ?? ''} onChange={(code) => put({ code })} />
  if (body.type === 'table') {
    const rows = body.rows ?? []
    const cell = (c: Run[], r: number, k: number) => <Rich id={`out:${key}:${r}:${k}`} runs={c} label={`${r + 1}行${k + 1}列`} onChange={(runs) => put({ rows: setCell(rows, r, k, runs) })} />
    return (
      <div className="table-scroll"><table>
        <thead><tr>{rows[0]?.map((c, k) => <th key={k}>{cell(c, 0, k)}</th>)}</tr></thead>
        <tbody>{rows.slice(1).map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}>{cell(c, i + 1, k)}</td>)}</tr>)}</tbody>
      </table></div>
    )
  }
  return text('文章', '', true)
}

function Picture({ s }: { s: Shown }) {
  const { view } = useOut()
  const name = view.dest === 'md' ? s.name : marker(s.at)
  return (
    <figure className="shot" data-shot={s.id}>
      <img src={s.pic.url} alt={s.alt} width={s.pic.w} height={s.pic.h} />
      <figcaption>
        <b>{name}</b>
        {view.dest !== 'md' && <>
          <button type="button" className="btn small text" onClick={() => void copy({ image: s.pic.blob }, `画像${s.at}をコピーしました。本文の${marker(s.at)}の所に貼り、印を消します`)}>画像をコピー</button>
          <button type="button" className="btn small text" title={s.alt} onClick={() => void copy({ text: s.alt }, '代わりに読まれる文をコピーしました')}>代わりの文をコピー</button>
        </>}
      </figcaption>
    </figure>
  )
}

function Source({ r }: { r: OutRow }) {
  const { view } = useOut()
  if (r.off) {
    return <li className="out-off" data-out={r.id}><span className="meta">外した：{r.title}</span><button type="button" className="btn small text" onClick={() => commit(edit(get().doc!, view.dest, r.id, { off: undefined }))}>戻す</button></li>
  }
  return (
    <li className="out-block" data-out={r.id}>
      <div className="src-row">{!view.quiet && <span className="nums">[{r.no}]</span>}<AutoText aria-label={`出典${r.no}の題名`} value={r.title} onChange={(t) => change(r.id, { text: t.replace(/\n/g, ' ') })} /></div>
      <p className="meta">{aboutRow(view, r).join('　')}</p>
      {r.url && <p className="meta url">{r.url}</p>}
      <button type="button" className="icon-btn out-x" aria-label={`出典「${r.title}」を外す`} title="出典から外す" onClick={() => {
        commit(edit(get().doc!, view.dest, r.id, { off: true }))
        toast('出典から外しました。文中の番号も合わせて直しました', { undo })
      }}><Icon name="close" size={16} /></button>
      {r.edited && <div className="out-mark"><span className="tag view">書き出し用に直した</span><button type="button" className="btn small text" onClick={() => commit(revert(get().doc!, view.dest, r.id))}>元に戻す</button></div>}
    </li>
  )
}

// Xに続ける投稿 --------------------------------------------------------------

function Thread() {
  const { doc, view, pics, making, tasks } = useOut()
  const waiting = useS((s) => s.waiting.includes(CUTTING))
  const error = useS((s) => s.planErrors[CUTTING])
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const posts = outOf(doc, 'x').posts
  const lost = useMemo(() => (posts?.length ? lostSoft(view, posts) : []), [view, posts])
  const wait = waiting && <div className="out-ask"><Waiting id={CUTTING} text="投稿の分け方を考えています" /></div>
  if (!posts?.length) {
    return (
      <article className="paper thread">
        <h2>記事を、続けて投稿する形に分ける</h2>
        <p className="meta">1件は日本語で140字までです。分けた後に、直す、つなぐ、並べ替えることができます。元の記事は変わりません。</p>
        {error && <p className="problem" role="alert">{error}</p>}
        {wait || <div className="ways">
          <button type="button" className="btn primary" disabled={making > 0} onClick={() => cutByHand(pics)}>段落から分ける</button>
          <button type="button" className="btn" disabled={making > 0} onClick={() => askPosts(pics)}>AIに短い案を頼む</button>
        </div>}
        <p className="meta">段落から分けると、記事の文をそのまま使います。AIの案は、記事の文を短く言い直します。</p>
      </article>
    )
  }
  return (
    <article className="paper thread">
      <div className="out-tools">
        <span className="meta">{posts.length}件　つかむか{mod === '⌘' ? '⌥' : 'Alt'}+↑↓で並べ替え、{mod}Enterで分ける</span>
        {!waiting && <MenuButton label="分け直す" text="分け直す" items={() => [{ label: '段落から分け直す', run: () => cutByHand(pics) }, { label: 'AIに短い案を頼む', run: () => askPosts(pics) }]} />}
      </div>
      {error && <p className="problem" role="alert">{error}</p>}
      {wait}
      {lost.length > 0 && <div className="checks"><b>確かめる所</b><ul><li>記事にある断りの言葉が、投稿には出てきません：{lost.slice(0, 8).join('、')}</li></ul></div>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
        const now = outOf(get().doc!, 'x').posts ?? []
        if (over && over.id !== active.id) commit(setPosts(get().doc!, movePost(now, String(active.id), now.findIndex((p) => p.id === over.id))))
      }} accessibility={{ screenReaderInstructions: { draggable: '' }, announcements: { onDragStart: () => '', onDragOver: () => '', onDragEnd: () => '', onDragCancel: () => '' } }}>
        <SortableContext items={posts.map((p) => p.id)} strategy={verticalListSortingStrategy}>
          <ol className="posts">{posts.map((p, i) => <PostCard key={p.id} p={p} i={i} tasks={tasks.filter((t) => t.post === p.id)} />)}</ol>
        </SortableContext>
      </DndContext>
    </article>
  )
}

const area = (id: string) => document.querySelector<HTMLTextAreaElement>(`[data-post="${id}"] textarea`)
const now = () => outOf(get().doc!, 'x').posts ?? []
const caret = (id: string, at: number) => requestAnimationFrame(() => { const el = area(id); el?.focus(); el?.setSelectionRange(at, at) })
export function splitHere(id: string) {
  const el = area(id)
  const at = el && document.activeElement === el ? el.selectionStart : 0
  if (!el || !el.value.slice(0, at).trim() || !el.value.slice(at).trim()) return toast('分けたい所にカーソルを置いてから押してください')
  const [posts, made] = splitPost(now(), id, at)
  commit(setPosts(get().doc!, posts))
  caret(made, 0)
}
function joinHere(id: string) {
  const got = joinPost(now(), id)
  if (!got) return void (now()[0]?.id !== id && toast('画像が4枚を超えるので、つなげません'))
  commit(setPosts(get().doc!, got[0]))
  caret(got[1], got[2])
}
export function shiftPost(id: string, dir: 1 | -1) {
  const el = area(id)
  const at = el && document.activeElement === el ? el.selectionStart : -1
  commit(setPosts(get().doc!, movePost(now(), id, now().findIndex((p) => p.id === id) + dir)))
  requestAnimationFrame(() => {
    if (at >= 0) caret(id, at)
    else document.querySelector<HTMLElement>(`[data-post="${id}"]`)?.focus()
    document.querySelector(`[data-post="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  })
}
export function dropPost(id: string) {
  const i = now().findIndex((p) => p.id === id)
  if (i < 0) return
  const next = now()[i + 1] ?? now()[i - 1]
  commit(setPosts(get().doc!, now().filter((p) => p.id !== id)))
  toast('投稿を消しました', { undo })
  if (next) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-post="${next.id}"]`)?.focus())
}
export function stepPost(dir: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLElement>('[data-post]')]
  const i = all.indexOf(document.activeElement?.closest('[data-post]') as HTMLElement)
  const to = all[i < 0 ? 0 : Math.max(0, Math.min(all.length - 1, i + dir))]
  to?.focus({ preventScroll: true })
  to?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
}
const patchPost = (id: string, patch: Partial<Post>) => setPosts(get().doc!, now().map((p) => (p.id === id ? { ...p, ...patch } : p)))

function PostCard({ p, i, tasks }: { p: Post; i: number; tasks: Task[] }) {
  const { doc, view, shots } = useOut()
  const [show, setShow] = useState(false)
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: p.id })
  const weight = xWeight(p.text)
  const over = weight > X_MAX
  const left = Math.floor(Math.abs(X_MAX - weight) / 2)
  const warn = checkPost(doc, view, p).filter((x) => !x.startsWith('長すぎ'))
  const stale = stalePost(doc, p)
  const done = tasks.length > 0 && tasks.every((t) => isSent(doc, 'x', t.id))
  const mine = p.images.map((id) => shots.find((s) => s.id === id)).filter((s): s is Shown => !!s)
  const used = new Set(now().flatMap((x) => x.images))
  const free = shots.filter((s) => !p.images.includes(s.id))
  const src = view.live.filter((b) => b.key in p.from)
  return (
    <li ref={setNodeRef} className={`post${over ? ' over' : ''}${done ? ' done' : ''}`} data-post={p.id} data-out={POST + p.id} data-flip={`x:${p.id}`} tabIndex={-1} style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.6 : undefined, zIndex: isDragging ? 5 : undefined }}>
      <header>
        <MenuButton icon="grip" label={`${i + 1}件目の操作`} grip={{ ref: setActivatorNodeRef, listeners }} items={() => [
          { label: '上へ動かす', hint: '⌥↑', run: () => shiftPost(p.id, -1) }, { label: '下へ動かす', hint: '⌥↓', run: () => shiftPost(p.id, 1) },
          { label: '前の投稿とつなぐ', gap: true, run: () => joinHere(p.id) }, { label: '消す', danger: true, gap: true, run: () => dropPost(p.id) },
        ]} />
        <b>{i + 1}件目</b>
        {done && <span className="tag fact">コピー済み</span>}
        <span className={`left-count${over ? ' bad' : ''}`} title={`数え方：日本語と絵文字は2、英数字は1、URLは23。${weight}/${X_MAX}`}>{over ? `${Math.ceil((weight - X_MAX) / 2)}字多いので、投稿できません` : `あと${left}字`}</span>
      </header>
      <AutoText aria-label={`${i + 1}件目の文`} value={p.text} onChange={(text) => write(patchPost(p.id, { text }), `post:${p.id}`)} onKeyDown={(e) => {
        if (composing(e)) return
        const el = e.currentTarget
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); splitHere(p.id) }
        else if (e.key === 'Backspace' && !el.selectionStart && !el.selectionEnd && i > 0) { e.preventDefault(); joinHere(p.id) }
      }} />
      {mine.length > 0 && <div className="post-pics">{mine.map((s) => (
        <figure key={s.id}><img src={s.pic.url} alt={s.alt} /><button type="button" className="icon-btn" aria-label={`画像${s.at}を${i + 1}件目から外す`} onClick={() => commit(patchPost(p.id, { images: p.images.filter((x) => x !== s.id) }))}><Icon name="close" size={16} /></button></figure>
      ))}</div>}
      {stale && <div className="out-stale" role="status"><p><b>この投稿を作った後に、元の記事が変わりました</b></p><div className="acts"><button type="button" className="btn small" onClick={() => setShow(true)}>今の記事を見る</button><button type="button" className="btn small text" onClick={() => commit(patchPost(p.id, { from: Object.fromEntries(Object.keys(p.from).map((k) => [k, p.from[k] && signOf(get().doc!, k)])) }))}>このまま使う</button></div></div>}
      {warn.length > 0 && <div className="checks"><b>確かめる所</b><ul>{warn.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <div className="acts">
        <button type="button" className="btn small" disabled={over || !p.text.trim()} onClick={() => void tasks[0]?.run()}>文をコピー</button>
        {mine.map((s, k) => <button key={s.id} type="button" className="btn small" onClick={() => void tasks.filter((t) => t.group === 'image')[k]?.run()}>画像{mine.length > 1 ? k + 1 : ''}をコピー</button>)}
        <button type="button" className="btn small text" onMouseDown={(e) => e.preventDefault()} onClick={() => splitHere(p.id)}>ここで分ける</button>
        {free.length > 0 && p.images.length < IMAGES && <MenuButton label={`${i + 1}件目に画像を付ける`} text="画像を付ける" items={() => free.map((s) => ({ label: `画像${s.at}　${s.alt.slice(0, 24)}${used.has(s.id) ? '（使用中）' : ''}`, run: () => commit(patchPost(p.id, { images: [...p.images, s.id] })) }))} />}
        {(src.length > 0 || TITLE in p.from) && <button type="button" className="btn small text" aria-expanded={show} onClick={() => setShow(!show)}>元の文</button>}
      </div>
      {show && <div className="said">{TITLE in p.from && <p>{view.title.text}</p>}{ANSWER in p.from && <p>{view.answer.text}</p>}{src.map((b) => <p key={b.key}>{readable(b.body)}</p>)}</div>}
    </li>
  )
}

// 右の欄 ------------------------------------------------------------------

export function OutSide() {
  const { doc, view, making, shots, tasks, finds, rest } = useOut()
  const { dest } = view
  const saving = useS((s) => s.busy.includes('out'))
  const thread = dest === 'x' && outOf(doc, 'x').form !== 'long'
  const files = dest === 'html' || dest === 'md'
  const next = tasks.find((t) => !isSent(doc, dest, t.id))
  const done = tasks.filter((t) => isSent(doc, dest, t.id)).length
  const long = thread ? (outOf(doc, 'x').posts ?? []).filter((p) => xWeight(p.text) > X_MAX).length : 0
  const look = !files && rest.length > 0 && (!thread || tasks.length > 0)
  return (
    <aside className="chat out-side" aria-label="書き出しの手順と点検">
      <div className="log">
        <h2>{files ? '保存する' : 'すること'}</h2>
        {files ? (
          <>
            <button type="button" id="out-next" className="btn primary" disabled={saving || making > 0} onClick={() => void (dest === 'html' ? saveHtml(doc, view) : saveMarkdown(view, shots))}>
              {saving || making > 0 ? <><span className="spin" />{making > 0 ? '画像にしています' : '作っています'}</> : dest === 'html' ? 'HTMLを保存する' : shots.length ? 'ZIPで保存する' : 'Markdownを保存する'}
            </button>
            <p className="meta">{dest === 'html' ? '前提と材料は入りません。人に渡す時は、下の点検も見てください。' : `${shots.length ? `文章のファイル1つと、画像${shots.length}枚が入ります。` : '文章のファイル1つです。'}人に渡す時は、下の点検も見てください。`}</p>
          </>
        ) : thread && !tasks.length ? <p className="meta">先に、記事を投稿に分けます。</p> : (
          <>
            <ol className="steps">
              <Step n={1} done={!rest.length} now={look} name="公開前の点検を見る" note={rest.length ? `${rest.length}件` : finds.length ? '見終わりました' : '見つかっていません'} />
              {thread ? <Step n={2} done={!next} now={!look && !!next} name="1件目から順にコピーして貼る" note={`${done}/${tasks.length}`} /> : (
                <>
                  {tasks.filter((t) => t.group !== 'image').map((t, i) => <Step key={t.id} n={i + 2} task={t} done={isSent(doc, dest, t.id)} now={!look && next === t} name={`${t.name}を貼る`} />)}
                  {shots.length > 0 && <Step n={4} done={tasks.filter((t) => t.group === 'image').every((t) => isSent(doc, dest, t.id))} now={!look && next?.group === 'image'} name={`【ここに画像】の印を、画像${shots.length}枚に替える`} note={`${tasks.filter((t) => t.group === 'image' && isSent(doc, dest, t.id)).length}/${shots.length}`} />}
                  {shots.length > 0 && <Step n={5} name="印が残っていないか確かめる" done={false} now={!look && !next} />}
                </>
              )}
            </ol>
            {long > 0 && <p className="problem">長すぎる投稿が{long}件あります。分けるか、短くしてください。</p>}
            <div className="acts">
              {look ? <button type="button" id="out-next" className="btn primary" onClick={firstFind}>点検を見る</button>
                : next ? <button type="button" id="out-next" className="btn primary" disabled={making > 0 || long > 0} onClick={() => { reveal(next); void next.run() }}>{next.name}をコピー<kbd>C</kbd></button>
                  : <span className="tag fact">すべてコピーしました</span>}
              {look && next && <button type="button" className="btn text" disabled={making > 0 || long > 0} onClick={() => void next.run()}>{next.name}をコピー</button>}
              {done > 0 && <button type="button" className="btn small text" onClick={() => clearSent(dest)}>最初からやり直す</button>}
            </div>
            {!thread && shots.length > 1 && <button type="button" className="btn small wide" disabled={saving} onClick={() => void saveImages(view, shots)}>画像{shots.length}枚をまとめて保存</button>}
            {!thread && <p className="meta">貼った後の見え方は、{DEST_NAME[dest]}の側で変わることがあります。見出し、太字、リンクの形を、下書きで確かめてください。</p>}
          </>
        )}
        <Finds />
      </div>
    </aside>
  )
}
/** まだ見ていない最初の点検へ移り、記事の中の場所も光らせる。 */
const firstFind = () => {
  const row = document.querySelector<HTMLElement>('.find-group li:not(.seen)')
  row?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  const b = row?.querySelector<HTMLButtonElement>('button')
  b?.focus({ preventScroll: true })
  if (b?.textContent === '見る') b.click()
  row?.classList.remove('lit')
  requestAnimationFrame(() => row?.classList.add('lit'))
}
/** これからコピーするものを、真ん中に見せる。 */
const reveal = (t: Task) => {
  const el = t.post ? document.querySelector(`[data-post="${t.post}"]`) : t.shot ? document.querySelector(`[data-shot="${t.shot}"]`) : t.group === 'title' ? document.querySelector(`[data-out="${TITLE}"]`) : null
  el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}
/** Cで、次にすることを進める。 */
export const nextOut = () => document.querySelector<HTMLButtonElement>('#out-next')?.click()

function Step({ n, name, note, done, now, task }: { n: number; name: string; note?: string; done: boolean; now: boolean; task?: Task }) {
  return (
    <li className={`${done ? 'done' : ''}${now ? ' now' : ''}`} aria-current={now ? 'step' : undefined}>
      <span className="step-no">{done ? <Icon name="check" size={16} /> : n}</span><span>{name}</span>
      {note && <span className="meta">{note}</span>}
      {task && done && <button type="button" className="btn small text" onClick={() => void task.run()}>もう一度</button>}
    </li>
  )
}

function Finds() {
  const { doc, view, finds, rest } = useOut()
  const { dest } = view
  const [all, setAll] = useState(false)
  const waiting = useS((s) => s.waiting.includes(LOOKING))
  const error = useS((s) => s.planErrors[LOOKING])
  const looked = doc.advice?.looked?.[dest]
  const list = all ? finds : rest
  const kinds = [...new Set(list.map((f) => f.kind))]
  const seen = finds.length - rest.length
  const ok = (ids: string[]) => commit(withOut(get().doc!, dest, { ok: [...new Set([...(outOf(get().doc!, dest).ok ?? []), ...ids])] }))
  return (
    <section className="finds">
      <h2>公開前の点検{rest.length > 0 && <span className="num">{rest.length}件</span>}</h2>
      {!rest.length && <p className="meta">{finds.length ? '見つけた所は、すべて見終わりました。' : '決まった形で見つけられるものは、ありませんでした。'}安全だという意味ではありません。</p>}
      {kinds.map((k) => {
        const mine = list.filter((f) => f.kind === k)
        const open = mine.filter((f) => rest.includes(f))
        return (
          <div key={k} className="find-group">
            <h3>{KIND_NAME[k][0]}{mine.length > 1 && <span className="num">{mine.length}</span>}</h3>
            <p className="meta">{KIND_NAME[k][1]}</p>
            <ul>{mine.map((f) => <FindRow key={f.id} f={f} seen={!open.includes(f)} ok={() => ok([f.id])} />)}</ul>
            {open.length > 1 && <button type="button" className="btn small text" onClick={() => ok(open.map((f) => f.id))}>{open.length}件とも、このままでよい</button>}
          </div>
        )
      })}
      {seen > 0 && <button type="button" className="btn small text" onClick={() => setAll(!all)}>{all ? '見終わったものを隠す' : `見終わった${seen}件も見る`}</button>}
      <div className="out-ai">
        {error && <p className="problem" role="alert">{error}</p>}
        {waiting ? <Waiting id={LOOKING} text="書き出す文を読んでいます" /> : (
          <button type="button" className="btn small" onClick={() => askLook(dest)}>{looked ? 'AIにもう一度見てもらう' : 'AIにも見てもらう'}</button>
        )}
        {looked && !waiting && <p className="meta">{looked.sign !== signOut(doc, view) ? 'AIに見てもらった後に、文が変わっています。' : looked.finds.length ? `AIは${looked.finds.length}件を挙げました。見逃しもあります。` : 'AIは何も挙げませんでした。見逃しもあります。'}</p>}
        {!looked && !waiting && <p className="meta">押した時だけ、書き出す文をClaude Codeに送ります。私的な情報と、強い断定を探します。</p>}
      </div>
    </section>
  )
}

function FindRow({ f, seen, ok }: { f: Find; seen: boolean; ok: () => void }) {
  const { view } = useOut()
  const [to, setTo] = useState<string | null>(null)
  const at = useRef(0)
  const { dest } = view
  const go = () => {
    const key = f.keys[at.current++ % f.keys.length]
    flash([...document.querySelectorAll<HTMLElement>('[data-out]')].find((e) => e.dataset.out === key))
  }
  const blocks = f.keys.filter((k) => view.live.some((b) => b.key === k) || k.startsWith('src:'))
  const swap = () => {
    if (to === null || to === f.forms![0]) return setTo(null)
    commit(rephrase(get().doc!, dest, f.keys, f.forms!, to))
    toast(to ? `${f.keys.length}か所を「${to}」に言い換えました。元の記事は変えていません` : `${f.keys.length}か所から消しました。元の記事は変えていません`, { undo })
    setTo(null)
  }
  return (
    <li className={seen ? 'seen' : ''}>
      <p>{f.text}{f.keys.length > 1 && <span className="num">{f.keys.length}か所</span>}</p>
      {f.why && <p className="meta">{f.why}</p>}
      {to !== null ? (
        <form onSubmit={(e) => { e.preventDefault(); swap() }}>
          <input autoFocus className="field" aria-label={`「${f.text}」を言い換える言葉`} value={to} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => {
            if (composing(e) && e.key === 'Enter') e.preventDefault()
            if (e.key === 'Escape') { e.stopPropagation(); setTo(null) }
          }} />
          <button className="btn small">{to ? '言い換える' : 'その言葉を消す'}</button>
        </form>
      ) : (
        <div className="acts">
          {f.keys.length > 0 && <button type="button" className="btn small text" onClick={go}>見る</button>}
          {f.forms && <button type="button" className="btn small text" onClick={() => setTo(f.forms![0])}>言い換える</button>}
          {!f.forms && blocks.length > 0 && <button type="button" className="btn small text" onClick={() => { commit(blocks.reduce((d, k) => edit(d, dest, k, { off: true }), get().doc!)); toast('書き出しから外しました。元の記事には残っています', { undo }) }}>外す</button>}
          {(f.kind === 'todo' || f.kind === 'recast') && <button type="button" className="btn small text" onClick={() => setView('article')}>記事に戻る</button>}
          {seen ? <button type="button" className="btn small text" onClick={() => commit(withOut(get().doc!, dest, { ok: outOf(get().doc!, dest).ok!.filter((x) => x !== f.id) }))}>見終わった印を外す</button> : <button type="button" className="btn small text" onClick={ok}>このままでよい</button>}
        </div>
      )}
    </li>
  )
}
