import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { INBOX, type Inquiry, type Resource, type Source } from '../shared/types'
import { api, type Content } from './api'
import { carry } from './dnd'
import { Icon } from './icons'
import { cleanQuote } from './model'
import { questionOf } from './checks'
import { foreign } from './paras'
import { AidBar, BookBar, notePage, Paired, pairOf, Photo, snap } from './ReadAid'
import { loadContent, readImages, useReading } from './reading'
import { PicksView, picksFor } from './PicksView'
import { AfterReading } from './StepBar'
import { canPick, fail, get, openResource, placeClip, renameResource, set, setView, useS, type Clip, type ReaderAt } from './state'
import { AutoText, InlineEdit, useKeepPlace } from './ui'

const PdfView = lazy(() => import('./PdfView').then((x) => ({ default: x.PdfView })))

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function showAt(el: Element | null | undefined) {
  if (!el) return
  el.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' })
  el.classList.remove('flash')
  void (el as HTMLElement).offsetWidth
  el.classList.add('flash')
}

/** 選んでいる範囲から、文と、原文に戻るための場所を取り出す。 */
export function readSelection(root: HTMLElement, r: Resource, file?: string): Clip | null {
  const sel = getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0).cloneRange()
  // 最後の段落を3回押して選ぶと、範囲の終わりが欄のすぐ外になる。欄の中だけを読む。
  const over = root.contains(range.startContainer) && !root.contains(range.endContainer)
  if (over) range.setEnd(root, root.childNodes.length)
  if (!root.contains(range.commonAncestorContainer)) return null
  const pair = pairOf(root, range)
  if (pair) {
    const el = (range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement)?.closest<HTMLElement>('.k-two') ?? root.querySelector<HTMLElement>('.k-two')!
    const same = pair.text === pair.quote
    const source: Source = { resourceId: r.id, title: r.title, url: r.url, quote: pair.quote, ...(el.dataset.page && { page: Number(el.dataset.page) }), ...(el.dataset.block && { block: Number(el.dataset.block) }) }
    return { text: pair.text, rect: range.getBoundingClientRect(), source, who: r.site, ...(!same && { ja: true as const }) }
  }
  const code = root.querySelector('.code') !== null
  const raw = over ? range.toString() : sel.toString()
  const text = code ? raw.replace(/^\n+|\s+$/g, '') : cleanQuote(raw)
  if (!text) return null
  const start = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
  const num = (attr: string) => {
    const v = start?.closest(`[data-${attr}]`)?.getAttribute(`data-${attr}`)
    return v ? Number(v) : undefined
  }
  const read = start?.closest('.ocrLayer')?.closest<HTMLElement>('.page')
  const source: Source = { resourceId: r.id, title: r.title || '題名のない本', url: r.url, quote: text, page: num('page'), block: num('block'), line: num('line'), file, ...(read && { ocr: true as const }) }
  return { text, rect: range.getBoundingClientRect(), source, who: r.site, ...(read && { image: snap(read, range) }) }
}

export function Reader({ doc, at }: { doc: Inquiry; at: ReaderAt }) {
  const r = doc.resources.find((x) => x.id === at.id)
  const root = useRef<HTMLDivElement>(null)
  const down = useRef(false)
  useKeepPlace(root, '[data-step], .page')

  const update = useCallback(() => {
    if (!r || !root.current || down.current) return
    // 読み取った文を直している間は、選んだ箇所を保つ。
    if (document.activeElement?.closest('.clipbar')) return
    const clip = readSelection(root.current, r, at.file)
    if (clip || get().clip) set({ clip })
  }, [r, at.file])

  useEffect(() => {
    const up = () => {
      down.current = false
      setTimeout(update)
    }
    const key = () => setTimeout(update)
    // Jで進んだ直後の数字キーが、前の段落を置かないよう、待たずに読み取る。
    addEventListener('step-block', update)
    document.addEventListener('pointerup', up)
    document.addEventListener('selectionchange', key)
    return () => {
      document.removeEventListener('pointerup', up)
      document.removeEventListener('selectionchange', key)
      removeEventListener('step-block', update)
      set({ clip: null })
    }
  }, [update])

  const got = useReading(at.id)
  const [pair, setPair] = useState(false)
  const [picks, setPicks] = useState(at.show === 'picks')
  const about = useS((s) => s.about)
  const clip = useS((s) => !!s.clip)
  useEffect(() => { setPair(false); void loadContent(at.id) }, [at.id])
  // 候補の「原文で見る」や、材料から開いた時は、その場所を見せる。
  useEffect(() => { setPicks(at.show === 'picks'); if (at.at?.quote) setPair(false) }, [at.id, at.nonce])
  const texts = useMemo(() => got.data?.blocks?.map((b) => b.text) ?? got.data?.pages ?? [], [got.data])
  const abroad = useMemo(() => foreign(texts), [texts])
  // 前から机にある画像のPDFも、開いた時に読み取る。
  useEffect(() => { if (r?.type === 'pdf' && got.data?.pages?.length) void readImages(r.id, got.data.pages, at.at?.page) }, [at.id, !!got.data?.pages?.length])
  if (!r) return null
  return (
    <section className="reader" aria-label={`資料「${r.title}」`}>
      <header>
        <button type="button" className="icon-btn" aria-label="資料を閉じて机に戻る" onClick={() => set({ reader: null })}>
          <Icon name="close" />
        </button>
        <div className="reader-title">
          {at.file ? (
            <>
              <h2>{at.file}</h2>
              <p className="meta">{r.title}</p>
            </>
          ) : r.book ? <h2 className="k-photo-name">本の写真</h2> : (
            <ReaderTitle key={r.id} r={r} />
          )}
        </div>
        {at.file && (
          <button type="button" className="btn text" onClick={() => openResource(r.id)}>
            ファイル一覧
          </button>
        )}
        {r.url && (
          <a className="btn text" href={r.url} target="_blank" rel="noreferrer">
            元のページ
          </a>
        )}
      </header>
      {r.book && <BookBar r={r} doc={doc} />}
      <AidBar r={r} foreign={abroad} pair={pair} setPair={(on) => { if (!picks) notePage(root.current); set({ clip: null }); setPicks(false); setPair(on) }}
        picks={canPick(r) && !at.file && picksFor(doc, about) ? { on: picks, n: got.data?.picks?.[picksFor(doc, about)!.id]?.list.length, set: (on) => { set({ clip: null }); setPicks(on) } } : undefined} />
      <div
        className="reader-body"
        ref={root}
        tabIndex={-1}
        onPointerDown={() => {
          down.current = true
          if (get().clip) set({ clip: null })
        }}
        onDragStart={(e) => {
          const clip = readSelection(e.currentTarget, r, at.file)
          if (clip) carry(e, { kind: get().clipKind, text: clip.text, who: clip.who, source: clip.source, ...(clip.ja && { ja: true as const }) })
        }}
      >
        {picks ? <PicksView r={r} doc={doc} /> : pair && (r.type === 'pdf' || got.data?.blocks) ? <Paired key={r.id} r={r} at={at} doc={doc} /> : <Body key={`${r.id}:${at.file ?? ''}`} r={r} at={at} doc={doc} />}
      </div>
      {!clip && canPick(r) && <AfterReading doc={doc} r={r} />}
      <ClipBar doc={doc} />
    </section>
  )
}

function ReaderTitle({ r }: { r: Resource }) {
  const [editing, setEditing] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  if (!editing) {
    return (
      <h2>
        <button ref={btn} type="button" title="題名を変える" onClick={() => setEditing(true)}>
          <span>{r.title}</span>
          <span className="meta">{r.site ?? { pdf: 'PDF', text: '取り込んだ文章', image: '写真', file: 'このパソコンのファイル', folder: 'このパソコンのフォルダ', web: '' }[r.type]}</span>
        </button>
      </h2>
    )
  }
  return (
    <InlineEdit value={r.title} label="資料の題名" done={(t, byKey) => {
      flushSync(() => setEditing(false))
      if (t !== null) renameResource(r.id, t)
      if (byKey) btn.current?.focus()
    }} />
  )
}

function Body({ r, at, doc }: { r: Resource; at: ReaderAt; doc: Inquiry }) {
  if (r.type === 'pdf') return <Suspense fallback={<Loading />}><PdfView r={r} at={at} /></Suspense>
  if (r.type === 'image') return <Photo r={r} at={at} />
  if (r.type === 'folder' && !at.file) return <Tree r={r} />
  if (r.type === 'file' || r.type === 'folder') return <Code r={r} at={at} doc={doc} />
  return <Prose r={r} at={at} doc={doc} />
}

function useLoad<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({})
  useEffect(() => {
    let live = true
    load().then(
      (data) => live && setState({ data }),
      (e: Error) => live && setState({ error: e.message }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state
}

const Loading = () => (
  <div className="skeleton" role="status" aria-label="読み込んでいます">
    {[90, 100, 96, 60, 98, 84].map((w, i) => (
      <span key={i} style={{ width: `${w}%` }} />
    ))}
  </div>
)

const TAG = { h: 'h3', p: 'p', li: 'p', quote: 'blockquote', pre: 'pre' } as const

function Prose({ r, at, doc }: { r: Resource; at: ReaderAt; doc: Inquiry }) {
  const { data, error } = useLoad<Content>(() => api.content(r.id), r.id)
  const ref = useRef<HTMLDivElement>(null)
  const clipped = useMemo(
    () => new Set(Object.values(doc.cards).filter((c) => c.source?.resourceId === r.id).map((c) => c.source!.block)),
    [doc.cards, r.id],
  )
  useLayoutEffect(() => {
    if (data && at.at?.block !== undefined) showAt(ref.current?.querySelector(`[data-block="${at.at.block}"]`))
  }, [data, at])
  if (error) return <p className="problem">{error}</p>
  if (!data) return <Loading />
  return (
    <div className="prose" ref={ref}>
      {data.blocks?.map((b, i) => {
        const Tag = TAG[b.type]
        return (
          <Tag key={i} data-block={i} data-step className={`${b.type === 'li' ? 'li' : ''}${clipped.has(i) ? ' clipped' : ''}`}>
            {b.text}
          </Tag>
        )
      })}
    </div>
  )
}

function Code({ r, at, doc }: { r: Resource; at: ReaderAt; doc: Inquiry }) {
  const { data, error } = useLoad(() => api.file(r.id, at.file), r.id + (at.file ?? ''))
  const ref = useRef<HTMLDivElement>(null)
  const clipped = useMemo(
    () => new Set(Object.values(doc.cards).filter((c) => c.source?.resourceId === r.id && c.source.file === at.file).map((c) => c.source!.line)),
    [doc.cards, r.id, at.file],
  )
  useLayoutEffect(() => {
    if (data && at.at?.line) showAt(ref.current?.querySelector(`[data-line="${at.at.line}"]`))
  }, [data, at])
  if (error) return <p className="problem">{error}</p>
  if (!data) return <Loading />
  return (
    <div className="code" ref={ref}>
      {data.text.split('\n').map((l, i) => (
        <div key={i} data-line={i + 1} data-step className={clipped.has(i + 1) ? 'clipped' : undefined}>
          {l || '\u200b'}
        </div>
      ))}
    </div>
  )
}

function Tree({ r }: { r: Resource }) {
  const { data, error } = useLoad(() => api.tree(r.id), r.id)
  const [q, setQ] = useState('')
  if (error) return <p className="problem">{error}</p>
  if (!data) return <Loading />
  const hits = data.files.filter((f) => f.toLowerCase().includes(q.toLowerCase()))
  return (
    <div className="tree">
      <input autoFocus className="field" aria-label="ファイル名で絞る" placeholder="ファイル名で絞る" value={q} onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hits[0]) openResource(r.id, { file: hits[0] })
        }}
      />
      <ul>
        {hits.slice(0, 400).map((f) => (
          <li key={f}>
            <button type="button" onClick={() => openResource(r.id, { file: f })}>
              <Icon name="file" size={16} />
              {f}
            </button>
          </li>
        ))}
      </ul>
      {!hits.length && <p className="hint">合うファイルはありません</p>}
      {(data.truncated || hits.length > 400) && <p className="meta">多いため一部だけを出しています。名前で絞ってください。</p>}
    </div>
  )
}

/** ⇧と数字で、確かめることへ直接置く。並びはClipBarと同じ */
export function placeCheck(n: number) {
  document.querySelectorAll<HTMLButtonElement>('.k-dest button')[n - 1]?.click()
}

/** JとKで、段落を一つずつ選んで進む。 */
export function stepBlock(dir: 1 | -1) {
  const all = [...document.querySelectorAll<HTMLElement>('.reader-body [data-step]')]
  if (!all.length) return
  const sel = getSelection()!
  const node = sel.rangeCount ? sel.getRangeAt(0).startContainer : null
  const el = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-step]')
  const body = document.querySelector('.reader-body')!.getBoundingClientRect()
  const from = el && all.includes(el) ? all.indexOf(el) + dir : all.findIndex((x) => x.getBoundingClientRect().bottom > body.top + 8)
  const next = all[Math.max(0, Math.min(all.length - 1, from))]
  sel.selectAllChildren(next)
  dispatchEvent(new Event('step-block'))
  next.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' })
}

export function askClip() {
  const { clip } = get()
  if (!clip) return
  if (get().view === 'plan') setView('desk')
  const input = document.querySelector<HTMLTextAreaElement>('#ask')
  if (!input) return fail(new Error('AIの欄が開いていません'))
  dispatchEvent(new CustomEvent('draft', { detail: `「${clip.text}」\n` }))
  getSelection()?.removeAllRanges()
  set({ clip: null })
  input.focus()
}

function ClipBar({ doc }: { doc: Inquiry }) {
  const clip = useS((s) => s.clip)
  const kind = useS((s) => s.clipKind)
  const plan = useS((s) => s.view === 'plan')
  const aim = useS((s) => s.aim)
  const bar = useRef<HTMLDivElement>(null)
  // 帯が選んだ所に重なる時は、見比べられるように資料の方をずらす。
  useLayoutEffect(() => {
    const el = bar.current
    if (!el || !clip) return
    const over = clip.rect.bottom + 12 - el.getBoundingClientRect().top
    const body = el.parentElement!.querySelector('.reader-body')!
    const room = clip.rect.top - body.getBoundingClientRect().top - 12
    if (over > 0 && room > 0) body.scrollBy({ top: Math.min(over, room), behavior: calm() ? 'auto' : 'smooth' })
  }, [clip?.source])
  const board = useS((s) => s.board ?? s.about)
  if (!clip) return null
  // 今考えている問いの、確かめることを一番目に出す。探していたものがあれば、その先頭に置く。
  const q = plan ? undefined : questionOf(doc, aim?.q ?? board) ?? (doc.questions.length === 1 ? doc.questions[0] : undefined)
  const checks = [...(q?.checks ?? [])].sort((a, b) => Number(b.id === aim?.check) - Number(a.id === aim?.check)).slice(0, 5)
  return (
    <div ref={bar} className="clipbar" role="toolbar" aria-label="選んだ箇所の切り出し" onPointerDown={(e) => { if (!(e.target as HTMLElement).closest('textarea')) e.preventDefault() }}>
      {clip.source.ocr && (
        <div className="k-proof">
          {clip.image && <img src={clip.image} alt="選んだ所の画像" />}
          <AutoText aria-label="読み取った文" value={clip.text} onChange={(text) => set({ clip: { ...clip, text } })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') e.currentTarget.blur() }} />
          <p className="meta">画像と見比べて、違う字があれば直せます</p>
        </div>
      )}
      {clip.ja && <p className="k-both"><b>{clip.text}</b><span lang="en">{clip.source.quote}</span></p>}
      <div className="seg" role="radiogroup" aria-label="材料の種類">
        {(['view', 'fact'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => set({ clipKind: k })}>
            {k === 'fact' ? '事実' : '見解'}
          </button>
        ))}
        <kbd>T</kbd>
        <span className="meta">どこへ置きますか</span>
      </div>
      {q && checks.length > 0 && (
        <div className="k-dest" role="group" aria-label={`「${q.text}」の確かめること`}>
          <p className="meta">確かめること</p>
          {checks.map((c, i) => <button key={c.id} type="button" className={c.id === aim?.check ? 'on' : ''} onClick={() => placeClip(q.id, undefined, c.id)}><kbd>⇧{i + 1}</kbd><span>{c.text}</span></button>)}
        </div>
      )}
      <div className="dest">
        {(plan ? (doc.plan?.chapters ?? []).map((c) => ({ id: c.id, text: c.title || '名前のない章' })) : doc.questions).slice(0, 9).map((q, i) => (
          <button key={q.id} type="button" onClick={() => placeClip(q.id)}>
            <kbd>{i + 1}</kbd>
            <span>{q.text}</span>
          </button>
        ))}
        <button type="button" onClick={() => placeClip(INBOX)}>
          <kbd>0</kbd>
          <span>{plan ? 'まだ使っていない材料' : '未整理'}</span>
        </button>
        <button type="button" onClick={askClip}>
          <kbd>A</kbd>
          <span>AIに聞く</span>
        </button>
      </div>
    </div>
  )
}
