import { closestCenter, defaultDropAnimationSideEffects, DndContext, DragOverlay, MeasuringStrategy, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { KINDS, type Chapter, type Inquiry, type Part } from '../shared/types'
import { bodyOf, caution, changed, citesOf, head, indexOf, isEmpty, movePart, numbers, partOf, patchArticle, ready, textOf, TYPE_NAME } from './article'
import { addAt, enter, PartView, pick, snippet } from './Blocks'
import { onCite, Still } from './Figure'
import { Icon } from './icons'
import { conclusionKey } from './model'
import { compose, hasSources, openRecast } from './recast'
import { Draft, lookAt, Old, RecastBar } from './RecastView'
import { Bubble, Labels } from './Rich'
import { stillTrue } from './shelf'
import type { Label } from './richdom'
import { backToDesk, commit, get, openSource, reveal, set, setView, toast, undo, useS, write } from './state'
import { useDraft } from './draft'
import { AutoText, composing, MenuButton, useKeepPlace } from './ui'
import { Waiting } from './Waiting'
import { addImages, addTodo, applyRewrite, askAnswer, askRecast, backRecast, bodiesOf, dropRewrite, fixPart, keepChapter, putSources, setTodos, showCites, stopRecast, stopWriting, working, writeChapters, writing } from './writing'
import { artId } from './slots'

export const day = (iso: string) => new Date(iso).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' })

/** 根拠の番号の付け方。番号が変わらない間は、同じ関数を返して欄を描き直させない。 */
export function useLabels(doc: Inquiry): Label {
  const no = useMemo(() => numbers(doc.article), [doc.article])
  const all = Object.fromEntries([...no].map(([id, n]) => [id, [n, caution(doc.cards[id])]]))
  const sign = JSON.stringify(all)
  return useMemo<Label>(() => {
    const map = JSON.parse(sign) as Record<string, [number, string | null]>
    // 作りかけの案の材料は、まだ番号がない。
    return (ids) => ids.map((id) => {
      const [n, weak] = map[id] ?? ['新', caution(get().doc?.cards[id]) ?? null]
      return { id, n, text: `${n}${weak ? ` ${weak}` : ''}`, weak: !!weak }
    }).sort((a, b) => Number(a.n) - Number(b.n) || 0)
  }, [sign])
}

// 真ん中 ------------------------------------------------------------------

/** 画面を行き来しても、読んでいた所へ戻る。 */
const places = new Map<string, number>()

export function ArticleView({ doc, premises }: { doc: Inquiry; premises: ReactNode }) {
  const labels = useLabels(doc)
  const ref = useRef<HTMLDivElement>(null)
  useKeepPlace(ref, '.part, .art-head > *')
  const has = !!doc.article
  useLayoutEffect(() => {
    if (has && ref.current) ref.current.scrollTop = places.get(artId(doc)) ?? 0
  }, [artId(doc), has])
  const look = useS((s) => s.look)
  if (!doc.article) return <Begin doc={doc} />
  if (look === 'draft' && openRecast(doc)) return <Draft doc={doc} premises={premises} />
  if (typeof look === 'number' && doc.article.olds?.[look]) return <Old doc={doc} at={look} />
  return (
    <Labels value={labels}>
      <div ref={ref} className={`article${doc.article.hideCites ? ' quiet' : ''}`} onScroll={(e) => places.set(artId(doc), e.currentTarget.scrollTop)} onClick={onCite} onMouseDown={(e) => {
        // 余白を押したら、選んでいるものを外す。
        if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('paper')) set({ part: null, cite: null, slash: null, peek: null })
      }}>
        <RecastBar doc={doc} />
        <Progress doc={doc} />
        <article className="paper">
          <Head doc={doc} premises={premises} />
          <Parts doc={doc} />
        </article>
      </div>
      <Bubble />
    </Labels>
  )
}

function Begin({ doc }: { doc: Inquiry }) {
  const chapters = doc.plan?.chapters ?? []
  const list = ready(doc)
  return (
    <div className="article">
      <div className="start">
        <h2>結論と材料から、記事にする</h2>
        {list.length ? (
          <>
            <p>結論を書いた{list.length}章を、AIが材料をもとに清書します。結論はそのままの文で置き、後からどこでも直せます。</p>
            {list.length < chapters.length && <p className="hint">結論のない{chapters.length - list.length}章は、清書しません。</p>}
            <div className="ways">
              <button type="button" className="btn primary" onClick={() => void writeChapters(list.map((c) => c.id))}>{list.length}章を清書する</button>
              <button type="button" className="btn" onClick={blankArticle}>自分で書き始める</button>
            </div>
          </>
        ) : (
          <>
            <p>{chapters.length ? '章の結論を書くと、材料をもとに清書できます。' : '章を組み立てて結論を書くと、材料をもとに清書できます。'}</p>
            <div className="ways">
              <button type="button" className="btn primary" onClick={() => setView('plan')}>組み立てるに移る</button>
              <button type="button" className="btn" onClick={blankArticle}>自分で書き始める</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
function blankArticle() {
  commit(patchArticle(get().doc!, {}))
  addAt(0, false)
}

/** 清書している間、上に留まる帯。書いた所から読み始められる。 */
function Progress({ doc }: { doc: Inquiry }) {
  const waiting = useS((s) => s.waiting)
  const queued = useS((s) => s.queued)
  const now = waiting.filter((k) => k.startsWith('w:')).length
  if (!now && !queued.length) {
    // 知らせは章の先頭に出るので、離れた所を読んでいても気づけるようにする。
    const news = doc.plan?.chapters.filter((c) => doc.article!.parts.some((p) => p.chapterId === c.id) && (doc.advice?.rewrites?.[c.id] || changed(doc, c.id).length)) ?? []
    if (!news.length) return null
    const [c] = news
    return (
      <div className="writing" role="status">
        <span className="meta">「{c.title || '名前のない章'}」{news.length > 1 && `ほか${news.length - 1}章`}{doc.advice?.rewrites?.[c.id] ? 'に、清書し直した案があります' : 'が、組み立てるで変わりました'}</span>
        <button type="button" className="btn small text" onClick={() => document.querySelector(`[data-news="${c.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })}>見る</button>
      </div>
    )
  }
  const names = doc.plan?.chapters.filter((c) => waiting.includes(writing(c.id))).map((c) => `「${c.title || '名前のない章'}」`)
  return (
    <div className="writing" role="status">
      <span className="spin" /><span className="meta">清書しています：{names?.join('')}{queued.length ? `　あと${queued.length}章が順番を待っています` : ''}</span>
      <button type="button" className="btn small text" onClick={stopWriting}>止める</button>
    </div>
  )
}

function Head({ doc, premises }: { doc: Inquiry; premises: ReactNode }) {
  const a = doc.article!
  const waiting = useS((s) => s.waiting.includes('answer'))
  const error = useS((s) => s.planErrors.answer)
  const [open, setOpen] = useState(false)
  const answers = doc.advice?.answers
  const ask = () => {
    setOpen(true)
    void askAnswer()
  }
  const down = (e: React.KeyboardEvent, next: () => void) => {
    if (composing(e) || e.key !== 'Enter' || e.shiftKey) return
    e.preventDefault()
    next()
  }
  return (
    <header className="art-head">
      <AutoText className="art-title" aria-label="記事の題名" placeholder="記事の題名" value={a.title} onFocus={() => set({ part: null, cite: null })}
        onChange={(title) => write(patchArticle(get().doc!, { title: title.replace(/\n/g, ' ') }), 'title')} onKeyDown={(e) => down(e, () => document.getElementById('answer')?.focus())} />
      <div className="answer-box">
        <label htmlFor="answer">今の答え</label>
        <AutoText id="answer" placeholder={doc.plan?.scope?.rows || doc.plan?.scope?.qs ? "この記事で分かったことを、自分の言葉で" : "問い全体への答えを、自分の言葉で"} value={a.answer} onFocus={() => set({ part: null, cite: null })}
          onChange={(answer) => write(patchArticle(get().doc!, { answer }), 'answer')}
          onKeyDown={(e) => down(e, () => (get().doc!.article!.parts[0] ? enter(get().doc!.article!.parts[0].id, 'start') : addAt(0, false)))} />
        {waiting ? <Waiting id="answer" text="章の結論から案を考えています" /> : !open ? (
          ready(doc).length > 0 && <button type="button" className="btn small text" onClick={() => (answers ? setOpen(true) : ask())}>AIの案を見る</button>
        ) : (
          <div className="draft-list">
            {error && <p className="problem" role="alert">{error}</p>}
            {answers && <span className="tag ai">AIの案</span>}
            {answers?.map((d, i) => (
              <div key={i}>
                <p>{d.text}</p>
                <div className="acts">
                  {d.text === a.answer ? <span className="meta">今の答えです</span> : (
                    <button type="button" className="btn small" onClick={() => {
                      commit(patchArticle(get().doc!, { answer: d.text }))
                      setOpen(false)
                      toast('案を「今の答え」に入れました。そのまま書き直せます', { undo })
                    }}>この案を使う</button>
                  )}
                </div>
              </div>
            ))}
            <div className="acts">
              <button type="button" className="btn small text" onClick={ask}>{answers ? '別の案を出してもらう' : 'もう一度頼む'}</button>
              <button type="button" className="btn small text" onClick={() => setOpen(false)}>閉じる</button>
            </div>
          </div>
        )}
      </div>
      {premises}
      <p className="checked"><span>確かめた日　{day(a.checkedAt)}</span>
        {day(a.checkedAt) !== day(new Date().toISOString()) && (
          <button type="button" className="btn small text" onClick={() => {
            stillTrue()
          }}>今日確かめた</button>
        )}
      </p>
    </header>
  )
}

function Parts({ doc }: { doc: Inquiry }) {
  const parts = doc.article!.parts
  const fixes = doc.advice?.fixes
  const [drag, setDrag] = useState<Part | null>(null)
  const [at, setAt] = useState<number | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const ref = useRef<HTMLDivElement>(null)
  const ids = useMemo(() => parts.map((p) => p.id), [parts])
  const chapters = doc.plan?.chapters ?? []

  // 記事にまだない章は、章立ての順で入る所に出しておく。
  const order = chapters.map((c) => c.id)
  const gaps = new Map<number, Chapter[]>()
  chapters.forEach((c, i) => {
    if (parts.some((p) => p.chapterId === c.id)) return
    const before = parts.findLastIndex((p) => p.chapterId && order.indexOf(p.chapterId) >= 0 && order.indexOf(p.chapterId) < i)
    const after = parts.findIndex((p) => p.chapterId && order.indexOf(p.chapterId) > i)
    const k = before >= 0 ? before + 1 : after >= 0 ? after : parts.length
    gaps.set(k, [...(gaps.get(k) ?? []), c])
  })
  const seen = new Set<string>()
  const overAt = (y: number) => {
    const all = [...ref.current!.querySelectorAll<HTMLElement>('[data-part]')]
    const i = all.findIndex((el) => {
      const r = el.getBoundingClientRect()
      return y < r.top + r.height / 2
    })
    return i < 0 ? all.length : i
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={({ active }) => setDrag(partOf(get().doc!, String(active.id)) ?? null)}
      onDragEnd={({ active, over }) => {
        setDrag(null)
        if (over && over.id !== active.id) commit(movePart(get().doc!, String(active.id), indexOf(get().doc!, String(over.id))), { part: String(active.id) })
      }}
      onDragCancel={() => setDrag(null)}
      accessibility={{ screenReaderInstructions: { draggable: '' }, announcements: { onDragStart: () => '', onDragOver: () => '', onDragEnd: () => '', onDragCancel: () => '' } }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div
          ref={ref}
          className={`parts${at === 0 ? ' before' : ''}`}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = 'copy'
            setAt(overAt(e.clientY))
          }}
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setAt(null)}
          onDrop={(e) => {
            const i = overAt(e.clientY)
            setAt(null)
            if (!e.dataTransfer.files.length) return
            e.preventDefault()
            e.stopPropagation()
            const empty = (e.target as HTMLElement).closest('.image-empty')?.closest<HTMLElement>('[data-part]')?.dataset.part
            void addImages([...e.dataTransfer.files], i, empty)
          }}
        >
          {parts.map((p, i) => {
            const first = p.chapterId && !seen.has(p.chapterId) ? p.chapterId : undefined
            if (first) seen.add(first)
            return (
              <Fragment key={p.id}>
                {gaps.get(i)?.map((c) => <Missing key={c.id} c={c} />)}
                {first && <ChapterNews doc={doc} id={first} />}
                <PartView part={p} fix={fixes?.[p.id]} after={at === i + 1} />
              </Fragment>
            )
          })}
          {gaps.get(parts.length)?.map((c) => <Missing key={c.id} c={c} />)}
        </div>
      </SortableContext>
      <button type="button" className="tail" onClick={() => {
        const last = parts.at(-1)
        if (last?.type === 'p' && isEmpty(last)) enter(last.id, 'end')
        else addAt(parts.length, false)
      }}>{parts.length ? 'ここを押して続きを書く' : 'ここを押して書き始める'}</button>
      <DragOverlay zIndex={60} dropAnimation={{ duration: 320, easing: 'cubic-bezier(.2,.9,.25,1.12)', sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } }) }}>
        {drag && <div className="lifted-col part-lift">{snippet(drag)}</div>}
      </DragOverlay>
    </DndContext>
  )
}

/** まだ記事にない章。清書を待っているか、頼めるか、結論が要るかを見せる。 */
function Missing({ c }: { c: Chapter }) {
  const waiting = useS((s) => s.waiting.includes(writing(c.id)))
  const queued = useS((s) => s.queued.includes(c.id))
  const error = useS((s) => s.planErrors[writing(c.id)])
  const name = c.title || '名前のない章'
  if (waiting) {
    return (
      <div className="missing busy">
        <h2>{name}</h2>
        <Waiting id={writing(c.id)} text="材料をもとに書いています。できた章から読めます" />
      </div>
    )
  }
  const go = () => {
    const key = conclusionKey(c.id)
    setView('plan', { focus: key, selected: [], editing: key })
    requestAnimationFrame(() => reveal(`q:${c.id}`))
  }
  return (
    <div className="missing">
      <h2>{name}</h2>
      {error && <p className="problem" role="alert">{error}</p>}
      <div className="acts">
        {queued ? <span className="meta">順番を待っています</span> : c.conclusion.trim() ? (
          <><span className="meta">まだ記事に入っていません</span><button type="button" className="btn small" onClick={() => void writeChapters([c.id])}>{error ? 'もう一度清書する' : 'この章を清書する'}</button></>
        ) : (
          <><span className="meta">結論がないので、清書していません</span><button type="button" className="btn small" onClick={go}>結論を書く</button></>
        )}
      </div>
    </div>
  )
}

/** 章の先頭に出す知らせ。組み立てる側が変わったことと、清書し直した案を扱う。 */
function ChapterNews({ doc, id }: { doc: Inquiry; id: string }) {
  const waiting = useS((s) => s.waiting.includes(writing(id)))
  const queued = useS((s) => s.queued.includes(id))
  const error = useS((s) => s.planErrors[writing(id)])
  const c = doc.plan?.chapters.find((x) => x.id === id)
  if (waiting) return <div className="news"><Waiting id={writing(id)} text="清書し直しています。今の文はそのままです" /></div>
  if (queued) return <div className="news"><p className="meta">清書し直す順番を待っています</p></div>
  const got = doc.advice?.rewrites?.[id]
  if (got) return <Compare doc={doc} id={id} />
  const what = changed(doc, id)
  if (!error && !what.length) return null
  return (
    <div className="news" data-news={id} role="status">
      {error && <p className="problem" role="alert">{error}</p>}
      {what.length > 0 && <p><b>組み立てるの{what.join('と')}が変わりました。</b>記事は前のままです。</p>}
      <div className="acts">
        {c?.conclusion.trim() ? <button type="button" className="btn small" onClick={() => void writeChapters([id])}>{error ? 'もう一度頼む' : '清書し直して見比べる'}</button> : <span className="meta">結論を書くと清書し直せます</span>}
        {what.length > 0 && <button type="button" className="btn small text" onClick={() => keepChapter(id)}>このままにする</button>}
      </div>
    </div>
  )
}

/** 清書し直した案と、今の文を並べる。選んだものだけで章を作る。手で直したものは、はじめから残す方に入れておく。 */
function Compare({ doc, id }: { doc: Inquiry; id: string }) {
  const { bodies, stamp } = doc.advice!.rewrites![id]
  const old = doc.article!.parts.filter((p) => p.chapterId === id)
  const next = useMemo(() => [...head(stamp), ...bodies], [stamp, bodies])
  // 手で直した見出しと結論があれば、新しい方は初めから外しておく。
  const mine = old.filter((p) => !p.raw)
  const [keep, setKeep] = useState(() => new Set(mine.map((p) => p.id)))
  const [take, setTake] = useState(() => new Set(next.map((_, i) => i).filter((i) => !(i < 2 && old[i] && !old[i].raw && old[i].type === next[i].type))))
  const flip = <T,>(s: Set<T>, x: T) => {
    const n = new Set(s)
    if (!n.delete(x)) n.add(x)
    return n
  }
  const left = old.filter((p) => keep.has(p.id)).length
  return (
    <section className="compare" data-news={id} aria-label="清書し直した案と見比べる">
      <header>
        <h3>清書し直した案と見比べる</h3>
        <p className="meta">印を付けたものだけで、この章を作ります。{mine.length > 0 && '自分で直したものは、残す方に入れてあります。'}</p>
      </header>
      <div className="sides">
        <div>
          <h4>今の文</h4>
          {old.map((p) => (
            <label key={p.id} className={keep.has(p.id) ? 'in' : ''}>
              <span className="acts"><input type="checkbox" checked={keep.has(p.id)} onChange={() => setKeep(flip(keep, p.id))} /><span className="meta">残す{!p.raw && '・自分で直した'}</span></span>
              <Still body={bodyOf(p)} />
            </label>
          ))}
        </div>
        <div>
          <h4>清書し直した案</h4>
          {next.map((b, i) => (
            <label key={i} className={take.has(i) ? 'in' : ''}>
              <span className="acts"><input type="checkbox" checked={take.has(i)} onChange={() => setTake(flip(take, i))} /><span className="meta">使う</span></span>
              <Still body={b} />
            </label>
          ))}
        </div>
      </div>
      <div className="acts foot">
        <button type="button" className="btn small" disabled={!left && !take.size} onClick={() => applyRewrite(id, keep, next.filter((_, i) => take.has(i)))}>選んだもので章を作る</button>
        <button type="button" className="btn small text" onClick={() => dropRewrite(id)}>今の文のままにする</button>
        <span className="meta">残す{left}個、使う{take.size}個</span>
      </div>
    </section>
  )
}

// 右 ---------------------------------------------------------------------

export function ArticleSide({ doc }: { doc: Inquiry }) {
  const id = useS((s) => s.part)
  const part = partOf(doc, id)
  return (
    <aside className="chat advice art-side" aria-label="AIと直す">
      {!doc.article ? <div className="log"><h2>AIと直す</h2><p className="hint">記事ができると、記事全体やブロックを言葉で直したり、根拠を確かめたりできます。</p></div>
        : part ? <PartSide key={part.id} doc={doc} part={part} /> : <WholeSide key={doc.id} doc={doc} />}
    </aside>
  )
}

export const ago = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function PartSide({ doc, part }: { doc: Inquiry; part: Part }) {
  const waiting = useS((s) => s.waiting.includes(working(part.id)))
  const error = useS((s) => s.planErrors[working(part.id)])
  const cite = useS((s) => s.cite)
  const peek = useS((s) => (s.peek?.id === part.id ? s.peek.at : null))
  const [text, setText, sent] = useDraft(`p:${part.id}`, error, waiting)
  const fix = doc.advice?.fixes?.[part.id]
  const open = fix && (!fix.done || part.draft) ? fix : undefined
  const no = numbers(doc.article)
  const cites = [...new Set([...citesOf(part), ...(open ? bodiesOf(open).flatMap(citesOf) : []), ...(cite && !part.draft ? [cite] : [])])]
  const versions = (part.draft ? open?.versions : part.versions) ?? []
  const general = [...(part.text ?? []), ...(part.rows?.flat(2) ?? [])].some((r) => r.g)
  const can = !part.draft || !!open
  const blank = isEmpty(part) && !open
  if (part.type === 'sources') {
    return (
      <>
        <Target part={part} />
        <div className="log">
          <h2>出典の一覧</h2>
          <p className="hint">記事で使っている材料から、いつも作り直します。本文を直すと、ここも変わります。書き直せるのは題名だけです。</p>
          <label className="check"><input type="checkbox" checked={!doc.article!.hideCites} onChange={(e) => showCites(e.target.checked)} /><span>文中に番号を出す</span></label>
        </div>
      </>
    )
  }
  const send = () => {
    if (!text.trim() || waiting) return
    fixPart(part.id, text)
    sent()
  }
  return (
    <>
      <Target part={part} />
      <p className="meta side-what">{TYPE_NAME[part.type]}{textOf(part) && `「${textOf(part).slice(0, 24)}${textOf(part).length > 24 ? '…' : ''}」`}</p>
      <div className="log">
        {can && !blank && (
          <div className="order">
            <AutoText id="ask" aria-label="どう直すか" placeholder={part.type === 'figure' ? '例：日付を大きく。横に並べて' : '例：短くして。図解も入れた解説にして'} value={text} onChange={setText}
              onKeyDown={(e) => {
                if (composing(e)) return
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  pick(part.id)
                }
              }} />
            <button type="button" className="send" aria-label="直してもらう" disabled={!text.trim() || waiting} onClick={send}><Icon name="up" /></button>
          </div>
        )}
        {can && blank && <p className="hint">中身を書くと、言葉で頼んで直せます。</p>}
        {!can && !waiting && <p className="hint">左で材料と形を選ぶと、図の案を作ります。</p>}
        {waiting && can && <Waiting id={working(part.id)} text="直しています。文はそのまま書けます" />}
        {error && <p className="problem" role="alert">{error}</p>}
        {open && !waiting && !part.draft && <p className="hint">案は、左のブロックの下にあります。置き換えるまで、文は変わりません。</p>}
        {!!open?.asked.length && <ul className="asked">{open.asked.map((a, i) => <li key={i}>{a}</li>)}</ul>}

        <h2>根拠の材料</h2>
        {!cites.length && <p className="hint">{part.draft ? '図を作ると、もとにした材料がここに出ます。' : '番号の付いた根拠はありません。'}</p>}
        {general && <p className="hint">点線の下線は、材料にない一般的な説明です。書き直すと外れます。</p>}
        {cites.map((id) => <Evidence key={id} doc={doc} id={id} no={no.get(id)} />)}

        {versions.length > 0 && (
          <>
            <h2>これまでの版</h2>
            <ul className="versions">
              {versions.map((v, i) => (
                <li key={i}><button type="button" aria-pressed={peek === i} onClick={() => { set({ peek: peek === i ? null : { id: part.id, at: i } }); requestAnimationFrame(() => reveal(`fix:${part.id}`)) }}>
                  <b>{v.why}</b><span className="meta">{ago(v.at)}　{textOf(v.body).slice(0, 24)}</span>
                </button></li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  )
}

/** 右の欄の一番上。記事全体と、選んだブロックの、どちらを直すのかを示す。 */
function Target({ part }: { part?: Part }) {
  return (
    <div className="seg target" role="radiogroup" aria-label="AIと直す相手">
      <button type="button" role="radio" aria-checked={!part} onClick={() => pick(null)}>記事全体</button>
      <button type="button" role="radio" aria-checked={!!part} disabled={!part} title={part ? undefined : '本文のブロックを選ぶと使えます'}>選んだブロック</button>
    </div>
  )
}

const EXAMPLES = [
  ['ブログ風に', '記事全体を、カジュアルで熱量のあるブログ記事のようにして。出典は末尾にまとめて、参考にしたURLを一覧にして'],
  ['短くまとめる', '記事全体を、半分くらいの長さにまとめて'],
  ['落ち着いた説明文に', '記事全体を、落ち着いた説明文にして'],
]

function WholeSide({ doc }: { doc: Inquiry }) {
  const a = doc.article!
  const r = openRecast(doc)
  const look = useS((s) => s.look)
  const cite = useS((s) => s.cite)
  const planning = useS((s) => s.waiting.includes('recast'))
  const filling = useS((s) => s.waiting.some((k) => k.startsWith('r:')))
  const error = useS((s) => s.planErrors.recast)
  const [text, setText, sent] = useDraft(`w:${doc.id}`, error, planning)
  const draft = look === 'draft' && r
  const no = numbers(draft ? compose(a, r).article : typeof look === 'number' && a.olds?.[look] ? { ...a, ...a.olds[look] } : a)
  const busy = planning || filling
  const send = () => {
    if (!text.trim() || busy) return
    askRecast(text)
    sent()
  }
  const olds = doc.advice?.recasts ?? []
  return (
    <>
      <Target />
      <div className="log">
        <h2>{r ? '案を続けて直す' : '記事全体をAIと直す'}</h2>
        <div className="order">
          <AutoText id="ask" rows={3} aria-label="記事全体をどう直すか" placeholder={r ? '例：もう少し落ち着いた感じに' : '例：カジュアルなブログ記事にして。出典は末尾にまとめて'} value={text} onChange={setText}
            onKeyDown={(e) => {
              if (composing(e)) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                e.currentTarget.blur()
              }
            }} />
          <button type="button" className="send" aria-label="書き直してもらう" disabled={!text.trim() || busy} onClick={send}><Icon name="up" /></button>
        </div>
        {!r && !busy && (
          <div className="examples">
            {EXAMPLES.map(([name, t]) => <button key={name} type="button" className="btn small" title={t} onClick={() => { setText(t); document.getElementById('ask')?.focus() }}>{name}</button>)}
          </div>
        )}
        {planning && <Waiting id="recast" text="口調と見出しを決めています。記事はそのまま読み書きできます" />}
        {filling && <div className="acts"><span className="spin" /><span className="meta">案を書いています。できた所から読めます</span><button type="button" className="btn small text" onClick={stopRecast}>止める</button></div>}
        {error && <p className="problem" role="alert">{error}</p>}
        {!r && !busy && <p className="hint">案を見比べてから、使うかどうかを決めます。それまで記事は変わりません。</p>}
        {r && (
          <>
            <ul className="asked">{r.asked.map((x, i) => <li key={i}>{x}</li>)}</ul>
            {r.note && <p className="ai-note"><span className="tag ai">AIから</span>{r.note}</p>}
          </>
        )}
        {olds.length > 0 && r && (
          <>
            <h2>前の案</h2>
            <ul className="versions">
              {olds.map((o) => <li key={o.id}><button type="button" onClick={() => { backRecast(o.id); lookAt('draft') }}><b>{o.asked.at(-1)}</b><span className="meta">この案に戻る</span></button></li>)}
            </ul>
          </>
        )}
        {look !== null && cite && (
          <>
            <h2>根拠の材料</h2>
            <Evidence doc={doc} id={cite} no={no.get(cite)} />
          </>
        )}
        {look === null && (
          <>
            <h2>出典の見せ方</h2>
            <label className="check"><input type="checkbox" checked={!a.hideCites} onChange={(e) => showCites(e.target.checked)} /><span>文中に番号を出す</span></label>
            {hasSources(a) ? <p className="hint">{a.hideCites ? '番号を隠しています。段落を選ぶと、根拠はここに出ます。' : '末尾の一覧は、使っている材料に合わせて変わります。'}</p>
              : <button type="button" className="btn small" onClick={putSources}>末尾に出典の一覧を足す</button>}
          </>
        )}
        {!!a.olds?.length && !draft && (
          <>
            <h2>記事全体の版</h2>
            <ul className="versions">
              {a.olds.map((o, i) => <li key={o.at}><button type="button" aria-pressed={look === i} onClick={() => lookAt(look === i ? null : i)}><b>「{o.why.length > 14 ? `${o.why.slice(0, 14)}…` : o.why}」の前</b><span className="meta">{ago(o.at)}</span></button></li>)}
            </ul>
          </>
        )}
        {look === null && <Todos doc={doc} />}
      </div>
    </>
  )
}

function Todos({ doc }: { doc: Inquiry }) {
  const [text, setText] = useDraft(`t:${doc.id}`)
  const todos = doc.article!.todos
  const add = () => {
    if (text.trim()) addTodo(text.trim())
    setText('')
  }
  return (
    <>
      <h2>あとで確かめること</h2>
      <ul className="todos">
        {todos.map((t) => (
          <li key={t.id} className={t.done ? 'done' : ''}>
            <label><input type="checkbox" checked={!!t.done} onChange={() => setTodos((l) => l.map((x) => (x.id === t.id ? { ...x, done: !x.done } : x)))} /><span>{t.text}</span></label>
            <MenuButton label={`「${t.text}」の操作`} items={() => [
              { label: '消す', danger: true, run: () => { setTodos((l) => l.filter((x) => x.id !== t.id)); toast('消しました', { undo }) } },
            ]} />
            {!t.done && <button type="button" className="btn small text" title="この問いを机に足して、広げるに移る" onClick={() => backToDesk(t.text)}>机に足して調べる</button>}
          </li>
        ))}
      </ul>
      <div className="order">
        <AutoText aria-label="確かめることを書く" placeholder="確かめることを書く" value={text} onChange={setText} onKeyDown={(e) => {
          if (composing(e) || e.key !== 'Enter') return
          e.preventDefault()
          add()
        }} />
        <button type="button" className="btn small" disabled={!text.trim()} onClick={add}>足す</button>
      </div>
    </>
  )
}

export function Evidence({ doc, id, no }: { doc: Inquiry; id: string; no?: number }) {
  const now = useS((s) => s.cite === id)
  const c = doc.cards[id]
  const from = c && [c.who, c.source?.file ?? c.source?.title, c.source?.page && `${c.source.page}ページ`].filter(Boolean).join('、')
  return (
    <div data-evidence={id} className={`evidence${now ? ' now' : ''}`}>
      <div className="where"><b>[{no ?? '新'}]</b>{c && <span className={`tag ${c.kind}`}>{KINDS[c.kind]}</span>}</div>
      {c ? (
        <>
          <p>{c.text || '写真'}</p>
          {from && <p className="meta">{from}</p>}
          {!c.source && <p className="meta">{c.kind === 'ai' ? 'AIの回答です。元の資料は確かめられていません。' : c.kind === 'memo' ? '自分のメモです。' : '出典がありません。'}</p>}
          <div className="acts">
            {c.source && <button type="button" className="btn small" onClick={() => openSource(c)}>原文を開く</button>}
            <button type="button" className="btn small text" onClick={() => { setView('desk', { focus: id, selected: [id] }); requestAnimationFrame(() => reveal(id)) }}>机で見る</button>
          </div>
        </>
      ) : <p className="meta">材料が消されています。文はそのまま残しています。</p>}
    </div>
  )
}
