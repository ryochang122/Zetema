import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Summary } from '../shared/types'
import { api } from './api'
import { Icon } from './icons'
import { Articles } from './Articles'
import { archive, askDelete, desks, loadDesks, older, QUIET, restore, setDesks, STALE, toTrash, useDesks } from './desks'
import { GuideCard, GuideView } from './GuideView'
import { fold } from './search'
import { loadShelf, useShelf } from './shelf'
import { fail, get, set, TAB_NAME, tabHash, useS, type Tab } from './state'
import { composing, Dialog, MenuButton, mod, type Item } from './ui'

const when = (iso: string) => {
  const d = new Date(iso)
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000)
  if (days <= 0) return `今日 ${d.toLocaleTimeString('ja-JP', { hour: 'numeric', minute: '2-digit' })}`
  if (days === 1) return '昨日'
  if (days < 7) return `${days}日前`
  return d.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' })
}

/** 一覧ごとの、見ていた位置 */
const places: Record<Tab, number> = { inquiries: 0, archive: 0, trash: 0, articles: 0, guide: 0 }

export function Home() {
  const tab = useS((s) => s.home)
  const ref = useRef<HTMLElement>(null)
  const ready = useShelf((s) => !!s.items)
  const listed = useDesks((s) => !!s.list)
  useEffect(() => void loadShelf(), [])
  useEffect(() => void loadDesks(), [])
  useEffect(() => { setDesks({ picked: null }); set({ coach: null }) }, [tab])
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = places[tab]
    // 開いていたものから戻った時は、続けて矢印で移れるよう、そこに戻す。
    const { hero, last } = get()
    if (tab === 'articles' && hero) document.querySelector<HTMLElement>(`[data-tile="${hero}"] > a`)?.focus({ preventScroll: true })
    else if (tab !== 'articles' && last) document.querySelector<HTMLElement>(`[data-desk="${last}"] > [data-go]`)?.focus({ preventScroll: true })
  }, [tab, tab === 'articles' ? ready : listed])
  return (
    <div className="front">
      <header className="top">
        <nav className="tabs" aria-label="一覧">
          <a href="#" aria-current={tab !== 'articles' && tab !== 'guide' ? 'page' : undefined}>問い</a>
          <a href="#articles" aria-current={tab === 'articles' ? 'page' : undefined}>記事</a>
          <a href="#guide" aria-current={tab === 'guide' ? 'page' : undefined}>使い方</a>
        </nav>
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label="キー操作の一覧" title="キー操作 ?" onClick={() => set({ panel: 'help' })}><Icon name="key" /></button>
        <button type="button" className="btn find" onClick={() => set({ panel: 'palette' })}><Icon name="search" />探す<kbd>{mod}K</kbd></button>
      </header>
      <main key={tab === 'articles' || tab === 'guide' ? tab : 'desks'} ref={ref} className={`home${tab === 'articles' || tab === 'guide' ? ` ${tab}` : ''}`} onScroll={(e) => (places[tab] = e.currentTarget.scrollTop)}>
        {tab === 'articles' ? <Articles /> : tab === 'guide' ? <GuideView /> : <Inquiries tab={tab} />}
      </main>
      <PickBar tab={tab} />
    </div>
  )
}

/** これより多い時だけ、絞る欄と区切りを出す。 */
const FEW = 6

function Inquiries({ tab }: { tab: Exclude<Tab, 'articles' | 'guide'> }) {
  const all = useDesks((s) => s.list)
  const trash = useDesks((s) => s.trash)
  const picked = useDesks((s) => s.picked)
  const [title, setTitle] = useState('')
  const [table, setTable] = useState(false)
  const [q, setQ] = useState('')
  const create = async (scout = false) => {
    if (!title.trim()) return
    try {
      location.hash = (await api.create(title, scout, table)).id
    } catch (e) {
      fail(e)
    }
  }
  const lists = useMemo(() => ({ inquiries: all?.filter((x) => !x.archivedAt) ?? [], archive: (all?.filter((x) => x.archivedAt) ?? []).sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!)), trash }), [all, trash])
  const words = fold(q).split(/\s+/).filter(Boolean)
  const match = (x: Summary) => { const f = fold([x.title, x.article ?? '', ...x.questions].join('\n')); return words.every((w) => f.includes(w)) }
  const list = words.length ? lists[tab].filter(match) : lists[tab]
  const elsewhere = words.length ? (['inquiries', 'archive', 'trash'] as const).filter((t) => t !== tab).map((t) => [t, lists[t].filter(match).length] as const).filter(([, n]) => n) : []
  const split = tab === 'inquiries' && !words.length && lists.inquiries.length > FEW
  const quiet = split ? list.filter((x) => older(x, QUIET)) : []
  const fresh = split ? list.filter((x) => !older(x, QUIET)) : list
  const rows = (l: Summary[], slim = false, from = 0) => (
    <ul className={`inquiries${slim ? ' slim' : ''}`}>{l.map((x, i) => <Row key={x.id} x={x} tab={tab} slim={slim} i={i + from} picked={picked} ids={list.map((y) => y.id)} />)}</ul>
  )
  return (
    <>
      <form onSubmit={(e) => { e.preventDefault(); void create() }}>
        <h1>何を調べますか</h1>
        <div className="ask-row">
          <input autoFocus={!location.hash.slice(1) && !get().last} className="field big" aria-label="調べたい問い" placeholder="気になっている問いか、テーマを書く" value={title} onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && composing(e)) e.preventDefault()
            }}
          />
          <button className="btn primary big" disabled={!title.trim()}>机を開く</button>
        </div>
        {/* 一覧を見に来ただけの時は邪魔をしないよう、問いを書き始めてから出す。 */}
        {title.trim() && <div className="kinds" role="radiogroup" aria-label="材料の並べ方">
          {([[false, '列で整理', '問いを分けて、1つずつ答える', <><i /><i /><i /></>], [true, '表で整理', 'いくつかを、同じ項目で比べる', [...Array(9)].map((_, i) => <i key={i} />)]] as const).map(([v, name, say, pic]) => (
            <label key={name} className="kind">
              <input type="radio" name="layout" checked={table === v} onChange={() => setTable(v)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void create() } }} />
              <span className={`mini${v ? ' grid' : ''}`} aria-hidden="true">{pic}</span>
              <span><b>{name}</b><span className="meta">{say}</span></span>
            </label>
          ))}
        </div>}
        <p className="k-or">まだテーマだけなら<button type="button" className="btn text" disabled={!title.trim()} onClick={() => void create(true)}>下見から始める</button><span className="meta">論点と、最初に読む資料だけを見られます</span></p>
      </form>
      {tab === 'inquiries' && <GuideCard />}
      {all && all.length + trash.length > 0 && (
        <section aria-label={TAB_NAME[tab]} className="desks">
          <header>
            <nav className="tabs" aria-label="問いの置き場">
              {([['inquiries', '調べている'], ['archive', 'しまった'], ['trash', 'ゴミ箱']] as const).map(([t, name]) => (
                <a key={t} href={`#${tabHash(t)}`} aria-current={t === tab ? 'page' : undefined}>{name}<span className="num">{lists[t].length}</span></a>
              ))}
            </nav>
            {(lists[tab].length > FEW || q) && (
              <span className="narrow"><Icon name="search" /><input className="field" type="search" aria-label="題名で絞る" placeholder="題名で絞る" value={q} onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (composing(e)) return
                  if (e.key === 'Escape') { e.preventDefault(); if (q) setQ(''); else e.currentTarget.blur() }
                  if (e.key === 'ArrowDown') { e.preventDefault(); document.querySelector<HTMLElement>('.desks [data-go]')?.focus() }
                }} /></span>
            )}
            {lists[tab].length > 1 && <button type="button" className="btn small text" aria-pressed={!!picked} onClick={() => setDesks({ picked: picked ? null : new Set() })}>{picked ? '選ぶのをやめる' : '選ぶ'}</button>}
          </header>
          {tab === 'archive' && lists.archive.length > 0 && <p className="meta lead">一覧から外した問いです。記事、検索、「聞く」では、そのまま使えます。</p>}
          {tab === 'trash' && trash.length > 0 && <p className="meta lead">消した問いです。自動では消えません。戻すと、材料、章、記事がすべて元の通りになります。</p>}
          {tab === 'inquiries' && !words.length && !picked && <Tidy list={lists.inquiries} />}
          <p className="sr" role="status">{words.length ? `${list.length}件見つかりました` : ''}</p>
          {split && fresh.length > 0 && quiet.length > 0 && <h2>最近</h2>}
          {rows(fresh)}
          {quiet.length > 0 && <><h2 className="later">2週間以上前</h2>{rows(quiet, true, fresh.length)}</>}
          {!list.length && <p className="empty">{words.length ? 'ここには見つかりません。' : { inquiries: '調べている問いはありません。上に書くと、新しい机が開きます。', archive: '調べ終えた問いをしまうと、ここに入ります。記事はそのまま残ります。', trash: 'ゴミ箱は空です。' }[tab]}</p>}
          {elsewhere.map(([t, n]) => <p key={t} className="elsewhere"><a className="btn small" href={`#${tabHash(t)}`}>{TAB_NAME[t]}に{n}件あります</a></p>)}
        </section>
      )}
      {all?.length === 0 && !trash.length && (
        <p className="first"><Icon name="grip" />問いを一つ書くと、材料を広げるための机が開きます。</p>
      )}
    </>
  )
}

const LATER = 'tidy-later'
/** 長く触っていない問いがある時だけ、控えめに勧める。勝手にはしまわない。 */
function Tidy({ list }: { list: Summary[] }) {
  const [off, setOff] = useState(() => { try { return Date.now() < Number(localStorage.getItem(LATER)) } catch { return false } })
  const old = list.filter((x) => older(x, STALE))
  if (off || list.length <= FEW || old.length < 3) return null
  return (
    <div className="tidy">
      <p>2か月以上触っていない問いが{old.length}件あります。しまうと、一覧が短くなります。記事は残ります。</p>
      <button type="button" className="btn small" onClick={() => { setDesks({ picked: new Set(old.map((x) => x.id)) }); requestAnimationFrame(() => document.querySelector(`[data-desk="${old[0].id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })) }}>選んで確かめる</button>
      <button type="button" className="btn small text" onClick={() => { setOff(true); try { localStorage.setItem(LATER, String(Date.now() + 30 * 86400_000)) } catch { /* 覚えられなくても、今は隠れる。 */ } }}>今はしない</button>
    </div>
  )
}

/** Shiftを押しながら選ぶと、前に選んだ所からまとめて選ぶ。 */
let anchor = ''
export function togglePick(id: string, ids: string[], range = false) {
  const now = new Set(desks().picked ?? [])
  const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)]
  if (range && a >= 0) ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((x) => now.add(x))
  else if (!now.delete(id)) now.add(id)
  anchor = id
  setDesks({ picked: now })
}

export const deskMenu = (x: Pick<Summary, 'id' | 'archivedAt'>): Item[] => [
  x.archivedAt ? { label: '一覧に戻す', hint: 'E', run: () => void archive([x.id], false) } : { label: 'しまう', hint: 'E', run: () => void archive([x.id]) },
  { label: '消す…', hint: '⌫', danger: true, gap: true, run: () => void askDelete(x.id) },
]

function Row({ x, tab, slim, i, picked, ids }: { x: Summary; tab: Tab; slim: boolean; i: number; picked: Set<string> | null; ids: string[] }) {
  const on = !!picked?.has(x.id)
  const date = tab === 'trash' ? `${when(x.trashedAt!)}に消しました` : tab === 'archive' ? `${when(x.archivedAt!)}にしまいました` : when(x.updatedAt)
  const body = (
    <>
      <b>{x.title}</b>
      {!slim && (x.next && tab === 'inquiries' ? <span className="qs k-row-next"><strong>次の一歩</strong>{x.next}</span> : x.questions.length > 0 && <span className="qs">{x.questions.join('　')}</span>)}
      <span className="meta">{[!slim && `材料${x.cards}枚・資料${x.resources}件`, x.article && '記事あり', date].filter(Boolean).join('・')}</span>
    </>
  )
  const pick = (e: { shiftKey: boolean }) => togglePick(x.id, ids, e.shiftKey)
  return (
    <li data-desk={x.id} className={on ? 'on' : undefined} style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}>
      {picked ? (
        <button type="button" data-go role="checkbox" aria-checked={on} className="row" onClick={pick}><span className="tick" aria-hidden="true">{on && <Icon name="check" />}</span><span className="row-in">{body}</span></button>
      ) : tab === 'trash' ? (
        <div data-go tabIndex={-1} className="row still"><span className="row-in">{body}</span></div>
      ) : (
        <a data-go className="row" href={`#${x.id}`}><span className="row-in">{body}</span></a>
      )}
      {!picked && (tab === 'trash'
        ? <button type="button" className="btn small" aria-label={`「${x.title}」を戻す`} onClick={() => void restore([x.id])}>戻す</button>
        : <>
          {x.article && <a className="btn small text" href={`#${x.id}/read`} aria-label={`「${x.article}」を読む`}>記事を読む</a>}
          <MenuButton label={`「${x.title}」の操作`} items={() => deskMenu(x)} />
        </>)}
    </li>
  )
}

/** 選んでいる間だけ、画面の下に出す。 */
function PickBar({ tab }: { tab: Tab }) {
  const picked = useDesks((s) => s.picked)
  if (!picked || tab === 'articles' || tab === 'guide') return null
  const ids = [...picked]
  return (
    <div className="pick-bar" role="region" aria-label="選んだ問い">
      <span role="status">{ids.length ? `${ids.length}件を選んでいます` : `${tab === 'inquiries' ? 'しまう' : '戻す'}問いを選んでください`}</span>
      <button type="button" className="btn text" onClick={() => setDesks({ picked: null })}>やめる</button>
      <button type="button" className="btn primary" disabled={!ids.length} onClick={() => void (tab === 'trash' ? restore(ids) : archive(ids, tab === 'inquiries'))}>{tab === 'inquiries' ? 'しまう' : '戻す'}</button>
    </div>
  )
}

/** 消す前に、何が一緒に見えなくなるかを、数と題名で確かめる。 */
export function DeleteAsk() {
  const x = useDesks((s) => s.asking)
  if (!x) return null
  const close = () => setDesks({ asking: null })
  const parts = [x.article && `記事「${x.article}」`, x.cards && `材料${x.cards}枚`, x.resources && `資料${x.resources}件`, x.chapters && `章${x.chapters}つ`].filter(Boolean) as string[]
  return (
    <Dialog label="問いを消す" close={close} className="confirm">
      <h2>「{x.title}」を消しますか</h2>
      {parts.length > 0 && <><p>一緒にゴミ箱へ移るもの</p><ul>{parts.map((t) => <li key={t}>{t}</li>)}</ul></>}
      <p className="meta">「問い」の「ゴミ箱」から、いつでも元の通りに戻せます。自動では消えません。</p>
      <div className="acts">
        <button type="button" className="btn text" autoFocus onClick={close}>やめる</button>
        {!x.archivedAt && <button type="button" className="btn" title="一覧から外すだけにします" onClick={() => { close(); void archive([x.id]) }}>{x.article ? '記事を残して、しまう' : '消さずに、しまう'}</button>}
        <button type="button" className="btn danger" onClick={() => void toTrash(x)}>ゴミ箱に移す</button>
      </div>
    </Dialog>
  )
}
