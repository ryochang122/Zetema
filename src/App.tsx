import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { Inquiry, Resource } from '../shared/types'
import { ArticleSide, ArticleView } from './ArticleView'
import { Chat } from './Chat'
import { Coach } from './Coach'
import { BoardView, Flow, Others } from './BoardView'
import { Desk } from './Desk'
import { read } from './dnd'
import { BinView } from './BinView'
import { archive, askDelete, desks, loadDesks, useDesks } from './desks'
import { DeleteAsk, Home } from './Home'
import { Icon, type IconName } from './icons'
import { onKey, onPaste } from './keys'
import { Add, Help, Palette, ToastView } from './Panels'
import { Advice, Chapters, PlanBoard, Unused } from './Plan'
import { OutPage, OutScope, OutSide } from './OutView'
import { Checks } from './ChecksView'
import { waitingLeads, leadsOf } from './leads'
import { LeadsView, leadsTab } from './LeadsView'
import { Reader } from './Reader'
import { BigBar, Review } from './BigView'
import { ReadSide, ReadView, swapRead } from './ReadView'
import { closeInquiry, commit, dropped, get, rescue, TAB_NAME, tabHash, type Tab, importFiles, importUrl, newArticleSlot, openBoard, openInquiry, openOut, openResource, place, redo, removeArticle, removeResource, renameResource, set, setLayout, setView, undo, useS, VIEW_NAME, VIEWS, type View } from './state'
import { SlotBar } from './SlotBar'
import { Stage } from './Stage'
import { isTable } from './tabledesk'
import { AutoText, composing, InlineEdit, MenuButton, mod } from './ui'

export function App() {
  const doc = useS((s) => s.doc)
  const panel = useS((s) => s.panel)
  useEffect(() => {
    const route = () => {
      const [id, view, part] = location.hash.slice(1).split('/')
      const home = (id in TAB_NAME ? id : 'inquiries') as Tab
      void (id && !(id in TAB_NAME) ? openInquiry(id, view === 'read' || view === 'out' || VIEWS.includes(view as View) ? (view as View) : 'desk', part) : closeInquiry(home))
    }
    route()
    const stop = (e: DragEvent) => e.preventDefault()
    addEventListener('hashchange', route)
    addEventListener('keydown', onKey)
    addEventListener('paste', onPaste)
    // 受け取る場所を外しても、ブラウザがファイルを開いて机が消えることがないようにする。
    addEventListener('dragover', stop)
    addEventListener('drop', stop)
    return () => {
      removeEventListener('hashchange', route)
      removeEventListener('keydown', onKey)
      removeEventListener('paste', onPaste)
      removeEventListener('dragover', stop)
      removeEventListener('drop', stop)
    }
  }, [])
  return (
    <>
      {doc ? <Work doc={doc} /> : <Home />}
      {panel === 'palette' && <Palette doc={doc} />}
      {panel === 'help' && <Help />}
      <Coach />
      <DeleteAsk />
      <ToastView />
    </>
  )
}

function Work({ doc }: { doc: Inquiry }) {
  const reader = useS((s) => s.reader)
  const panel = useS((s) => s.panel)
  const saving = useS((s) => s.saving)
  const canUndo = useS((s) => s.canUndo)
  const canRedo = useS((s) => s.canRedo)
  const view = useS((s) => s.view)
  const home = useS((s) => s.home)
  const reads = view === 'read'
  const outs = view === 'out' && !!doc.article
  const from = useS((s) => s.from)
  const look = useS((s) => s.look)
  const board = useS((s) => s.board)
  const flow = useS((s) => s.flow)
  const q = view === 'desk' ? doc.questions.find((x) => x.id === board) : undefined
  const [over, setOver] = useState(false)
  return (
    <div
      className={`work${reader ? ' reading' : ''}${over ? ' over' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list')) setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false)
      }}
      onDropCapture={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        const got = read(e)
        if (got.files) void importFiles(got.files)
        else if (got.url) void importUrl(got.url)
        else if (got.card) place([got.card])
      }}
    >
      <header className="top">
        {outs ? <button type="button" className="btn text back" onClick={() => setView(from)}><Icon name="back" />{from === 'read' ? '読む表示に戻る' : '記事に戻る'}</button> : <a className={reads ? 'btn text back' : 'icon-btn'} href={`#${tabHash(home)}`} aria-label={`${TAB_NAME[home]}に戻る`}><Icon name="back" />{reads && TAB_NAME[home]}</a>}
        {reads ? <span className="spacer" /> : <><Title doc={doc} /><DeskMenu doc={doc} /></>}
        {!reads && !outs && <nav className="tabs" aria-label="画面">
          {VIEWS.map((v) => <button key={v} type="button" aria-current={v === view ? 'page' : undefined} title={`${VIEW_NAME[v]}　Sで次へ、⇧Sで前へ`} onClick={() => (v === 'desk' && v === view ? openBoard(null) : setView(v))}>{VIEW_NAME[v]}</button>)}
        </nav>}
        {(reads || (view === 'article' && doc.article && look === null)) && <button type="button" className="btn text swap" title={reads ? '編集する　E' : '読むための表示にする　E'} onClick={swapRead}>{reads ? '編集する' : '読む'}</button>}
        {(reads || (view === 'article' && doc.article && look === null)) && <button type="button" className="btn text swap" title="note、X、HTML、Markdownに書き出す　X" onClick={() => openOut()}>書き出す</button>}
        <span className={`meta${saving === 'error' || saving === 'gone' ? ' bad' : ''}`} role="status">
          {{ saved: 'このパソコンに保存済み', saving: '保存しています', error: '保存できていません', gone: '保存できていません' }[saving]}
        </span>
        {(!reads || canUndo || canRedo) && <>
        <button type="button" className="icon-btn" aria-label="取り消す" title={`取り消す ${mod}Z`} disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>
        <button type="button" className="icon-btn" aria-label="やり直す" title={`やり直す ⇧${mod}Z`} disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>
        </>}
        <button type="button" className="icon-btn" aria-label="キー操作の一覧" title="キー操作 ?" onClick={() => set({ panel: 'help' })}><Icon name="key" /></button>
        <button type="button" className="btn find" onClick={() => set({ panel: 'palette' })}><Icon name="search" />探す<kbd>{mod}K</kbd></button>
      </header>
      {saving === 'gone' ? (
        <div className="notice" role="alert"><p>この問いは、別の画面でゴミ箱に移されました。ここで書いた文は、まだ残っています。</p><button type="button" className="btn small" onClick={() => void rescue()}>戻して続ける</button></div>
      ) : !reads && !outs && <Shut id={doc.id} />}
      {outs ? (
        <OutScope doc={doc}>
          <Stage key="out" names={{ left: '', center: '本文', right: 'すること' }} side="none" reader={null} chat={<OutSide />}><OutPage /></Stage>
        </OutScope>
      ) : reads && doc.article ? (
        <Stage key="read" names={{ left: '', center: '記事', right: '目次とつながり' }} side="none" reader={reader && <Reader doc={doc} at={reader} />} chat={<ReadSide doc={doc} />}>
          <ReadView doc={doc} />
        </Stage>
      ) : view === 'article' || reads ? (
        <Stage key="article" names={{ left: '', center: '記事', right: 'AIと直す' }} side="none" reader={reader && <Reader doc={doc} at={reader} />} chat={<ArticleSide doc={doc} />}>
          <SlotBar doc={doc} />
          <ArticleView doc={doc} premises={<Premises doc={doc} />} />
        </Stage>
      ) : view === 'plan' ? (
        <PlanBoard doc={doc}>
          <Stage key="plan" names={{ left: '使っていない材料', center: '章', right: 'AIの案' }} side="unused" rail={<Unused doc={doc} hidden={!!reader} />} reader={reader && <Reader doc={doc} at={reader} />} chat={<Advice doc={doc} />}>
            <SlotBar doc={doc} />
            <Premises doc={doc} />
            <Chapters doc={doc} />
          </Stage>
        </PlanBoard>
      ) : (
        <Stage key="desk" names={{ left: q ? 'ほかの問い' : '資料', center: q ? '板' : '机', right: q && flow ? '章の流れ' : 'AIと話す' }} side="rail" rail={<Rail doc={doc} q={q?.id} />} reader={reader && <Reader doc={doc} at={reader} />} chat={q && flow ? <Flow doc={doc} q={q} /> : <Chat doc={doc} />}>
          {q ? <BoardView doc={doc} q={q} /> : <><BigBar doc={doc} /><Premises doc={doc} slim={!!doc.questions.length || !!doc.scout?.on} /><Desk doc={doc} /></>}
        </Stage>
      )}
      {panel === 'add' && <Add />}
      {panel === 'bin' && <BinView doc={doc} />}
      {panel === 'review' && <Review doc={doc} />}
    </div>
  )
}

/** 一覧と同じ、しまう、消す。机の中で消したものも、ここから戻せる。 */
function DeskMenu({ doc }: { doc: Inquiry }) {
  const shut = useDesks((s) => s.list?.find((x) => x.id === doc.id)?.archivedAt)
  const n = doc.removed?.length ?? 0
  return <MenuButton label="この問いの操作" items={() => [
    { label: `この机のゴミ箱${n ? `（${n}）` : ''}`, run: () => set({ panel: 'bin' }) },
    { label: '大きな問いを見直す', run: () => set({ panel: 'review' }) },
    ...(doc.scout?.points && !doc.scout.on ? [{ label: '下見の地図を開く', run: () => { setView('desk'); commit({ ...get().doc!, scout: { ...get().doc!.scout!, on: true } }) } }] : []),
    isTable(doc) ? { label: '列で整理する', sub: '小さな問いごとに、材料を縦に並べます', gap: true, run: () => setLayout(false) } : { label: '表で整理する', sub: 'いくつかを、同じ問いで比べます', gap: true, run: () => setLayout(true) },
    ...(doc.article || doc.plan?.chapters.length ? [{ label: '別の記事を作る', sub: '同じ材料から、もう1本書きます', run: newArticleSlot }] : []),
    shut ? { label: '一覧に戻す', gap: true, run: () => void archive([doc.id], false) } : { label: 'しまう', gap: true, run: () => void archive([doc.id]) },
    ...(doc.article ? [{ label: '記事だけを消す', danger: true, gap: true, run: () => removeArticle() }] : []),
    { label: '問いごと消す…', danger: true, gap: !doc.article, run: () => void askDelete(doc.id) },
  ]} />
}

/** しまった問いを開いている時の知らせ */
function Shut({ id }: { id: string }) {
  const shut = useDesks((s) => s.list?.find((x) => x.id === id)?.archivedAt)
  useEffect(() => void (desks().list?.some((x) => x.id === id) || loadDesks()), [id])
  if (!shut) return null
  return <div className="notice calm"><p>しまった問いです。このまま直せます。</p><button type="button" className="btn small" onClick={() => void archive([id], false)}>一覧に戻す</button></div>
}

function Title({ doc }: { doc: Inquiry }) {
  const [text, setText] = useState<string | null>(null)
  if (text === null) {
    return <h1><button type="button" title={`${doc.title}\n押すと書き直せます`} onClick={() => setText(doc.title)}>{doc.title}</button></h1>
  }
  const done = (keep: boolean) => {
    const t = text.trim()
    setText(null)
    if (keep && t && t !== doc.title) commit({ ...doc, title: t })
  }
  return (
    <input autoFocus className="title-input" aria-label="調べている問い" value={text} onChange={(e) => setText(e.target.value)} onBlur={() => done(true)}
      onKeyDown={(e) => {
        if (composing(e)) return
        if (e.key === 'Enter') done(true)
        if (e.key === 'Escape') done(false)
      }}
    />
  )
}

function Premises({ doc, slim }: { doc: Inquiry; slim?: boolean }) {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    const on = () => setText(doc.premises.join('\n'))
    addEventListener('edit-premises', on)
    return () => removeEventListener('edit-premises', on)
  }, [doc.premises])
  const done = (keep: boolean) => {
    if (text === null) return
    const next = text.split('\n').map((t) => t.trim()).filter(Boolean)
    setText(null)
    if (next.join('\n') === doc.premises.join('\n')) return
    if (keep) commit({ ...doc, premises: next })
    else if (next.length) dropped(() => { const now = get().doc; if (now?.id === doc.id) commit({ ...now, premises: next }) })
  }
  // 空の時は場所を取らない。書く入口は、大きな問いの帯にある。
  if (slim && text === null && !doc.premises.length) return null
  return (
    <section className="premises" aria-label="前提">
      <h2>前提</h2>
      {text !== null ? (
        <AutoText autoFocus className="field" aria-label="前提を一行に一つずつ" placeholder="自分の条件を、一行に一つずつ（例：東向きの窓）" value={text} onChange={setText} onBlur={() => done(true)}
          onKeyDown={(e) => {
            if (composing(e)) return
            if (e.key === 'Escape') done(false)
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) done(true)
          }}
        />
      ) : (
        <>
          <ul>{doc.premises.map((p, i) => <li key={i}>{p}</li>)}</ul>
          {!doc.premises.length && <span className="meta">自分の条件を書いておくと、AIがそれを踏まえて答えます</span>}
          <button type="button" className="btn text" onClick={() => setText(doc.premises.join('\n'))}>{doc.premises.length ? '直す' : '書く'}<kbd>P</kbd></button>
        </>
      )}
    </section>
  )
}

const ICON: Record<Resource['type'], IconName> = { web: 'web', pdf: 'pdf', text: 'file', image: 'image', file: 'file', folder: 'folder' }

function Rail({ doc, q }: { doc: Inquiry; q?: string }) {
  const busy = useS((s) => s.busy)
  const reader = useS((s) => s.reader)
  const tab = useS((s) => s.rail)
  const now = doc.questions.find((x) => x.id === q)
  const leads = waitingLeads(leadsOf(doc), q).length
  const count = (id: string) => Object.values(doc.cards).filter((c) => c.source?.resourceId === id).length
  return (
    <nav className="rail" aria-label="資料" inert={!!reader}>
      {now && <Checks doc={doc} q={now} wide />}
      {q && <Others doc={doc} q={q} />}
      <header>
        <div className="k-tabs" role="tablist" aria-label="左の欄">
          <button type="button" role="tab" aria-selected={tab === 'resources'} onClick={() => set({ rail: 'resources' })}>資料<span className="num">{doc.resources.length}</span></button>
          <button type="button" role="tab" aria-selected={tab === 'leads'} onClick={leadsTab}>手がかり<span className="num">{leads}</span></button>
        </div>
        {tab === 'resources' && <button type="button" className="icon-btn k-plus" aria-label="資料を足す" title="資料を足す　R" onClick={() => set({ panel: 'add' })}><Icon name="plus" /></button>}
      </header>
      {tab === 'leads' ? <LeadsView doc={doc} /> : <><ul className="k-res">
        {doc.resources.map((r) => <Row key={r.id} r={r} cut={count(r.id)} />)}
        {busy.map((b, i) => (
          <li key={i} className="loading" role="status"><span className="spin" /><span className="meta">{b}</span></li>
        ))}
      </ul>
      <button type="button" className="dropzone" onClick={() => set({ panel: 'add' })}>
        <b>ここにドロップ</b>
        <span className="meta">PDF、写真、文字のファイル、URL。元のファイルは変更しません。</span>
      </button></>}
    </nav>
  )
}

function Row({ r, cut }: { r: Resource; cut: number }) {
  const [editing, setEditing] = useState(false)
  const open = useRef<HTMLButtonElement>(null)
  if (editing) {
    return (
      <li>
        <div className="res">
          <Icon name={ICON[r.type]} />
          <InlineEdit value={r.title} label="資料の題名" done={(t, byKey) => {
            flushSync(() => setEditing(false))
            if (t !== null) renameResource(r.id, t)
            if (byKey) open.current?.focus()
          }} />
        </div>
      </li>
    )
  }
  return (
    <li>
      <button ref={open} type="button" className="res" onClick={() => openResource(r.id)}>
        <Icon name={ICON[r.type]} />
        <span>
          <b>{r.title || '題名のない本'}{r.book?.page ? ` ${r.book.page}ページ` : ''}</b>
          <span className="meta">{[r.site, cut ? `切り出し${cut}枚` : 'まだ切り出していません'].filter(Boolean).join('・')}</span>
        </span>
      </button>
      <MenuButton label={`「${r.title}」の操作`} items={() => [
        { label: '開く', run: () => openResource(r.id) },
        { label: '題名を変える', run: () => setEditing(true) },
        { label: 'この机から外す', danger: true, gap: true, run: () => removeResource(r) },
      ]} />
    </li>
  )
}
