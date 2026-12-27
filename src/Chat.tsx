import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Inquiry, Message } from '../shared/types'
import { api } from './api'
import { History } from './TalksView'
import { carry } from './dnd'
import { useDraft } from './draft'
import { Icon } from './icons'
import { refsOf, splitAnswer } from './model'
import { ask, askAgain, canPick, decide, get, importUrl, newTalk, place, questionFor, readPicks, seek, set, setMode, showLeads, stopAsking, talkFor, talkNow, targets, toast, useS } from './state'
import { messagesOf, modeFor, modeOf, MODES, NEW, type Starter, starters, talksOf, type Way } from './talks'
import { AutoText, composing, type Item, MenuButton, mod, useKeepPlace } from './ui'
import { Elapsed } from './Waiting'

const strip = (s: string) => s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')

/** AIの返事は文字として扱い、リンク、太字、コードだけを形にする。 */
function inline(text: string, known: Set<string>): ReactNode[] {
  return text.split(/(\[[^\]]+\]\(https?:[^)\s]+\)|\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    const link = /^\[([^\]]+)\]\((https?:[^)\s]+)\)$/.exec(part)
    if (link) {
      return (
        <Fragment key={i}>
          <a href={link[2]} target="_blank" rel="noreferrer" draggable={false}>{link[1]}</a>
          {!known.has(link[2]) && (
            <button type="button" className="take" aria-label={`「${link[1]}」を資料に加える`} title="資料に加える" onClick={() => void importUrl(link[2], link[1])}>
              <Icon name="plus" size={14} />
            </button>
          )}
        </Fragment>
      )
    }
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>
    return part
  })
}

function Paragraph({ text, known, live }: { text: string; known: Set<string>; live?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const card = { kind: 'ai' as const, text: strip(text), who: 'Claude', refs: refsOf(text) }
  const board = useS((s) => s.view === 'desk' && !!s.board)
  return (
    <div className="para" ref={ref} draggable={!live} onDragStart={(e) => {
      if (getSelection()?.isCollapsed === false) return carry(e, { ...card, text: strip(getSelection()!.toString()) })
      carry(e, card)
    }}>
      <p>{inline(text, known)}</p>
      {!live && (
        <button type="button" className="put" onClick={() => place([card], undefined, undefined, ref.current!.getBoundingClientRect())}>
          <Icon name="grip" size={16} />
          {board ? '板に置く' : '机に置く'}
        </button>
      )}
    </div>
  )
}

/** 前の長い返事は、始めの2段落だけにしておく。読み返す時に、会話の流れを先に追えるようにする。 */
const LONG = 900

function Answer({ msg, known, asked, last, rewrite }: { msg: Message; known: Set<string>; asked: Set<string>; last: boolean; rewrite: (text: string) => void }) {
  const [open, setOpen] = useState(false)
  const busy = useS((s) => !!s.streaming)
  const hasQ = useS((s) => !!s.doc?.questions.some((q) => q.id === msg.q))
  if (msg.error) return <div className="failed"><p className={msg.stopped ? 'meta' : 'problem'} role={msg.stopped ? 'status' : 'alert'}>{msg.text}</p><button type="button" className="btn small" disabled={busy} onClick={() => askAgain(msg.id)}>同じことをもう一度聞く</button></div>
  const { paragraphs, ideas } = splitAnswer(msg.text)
  if (msg.pick) return (
    <div className="answer">
      {paragraphs.map((p, i) => <p key={i} className="para">{p}</p>)}
      <button type="button" className="k-kept" disabled={!known.has(msg.pick)} onClick={() => void readPicks(msg.pick!, msg.q)}><Icon name="list" size={16} />候補を見る</button>
    </div>
  )
  const folded = !last && !open && msg.text.length > LONG && paragraphs.length > 3
  const shown = folded ? paragraphs.slice(0, 2) : paragraphs
  const n = new Set((refsOf(msg.text) ?? []).map((x) => x.url)).size
  return (
    <div className="answer">
      {shown.map((p, i) => <Paragraph key={i} text={p} known={known} />)}
      {folded && <button type="button" className="btn small t-more" aria-expanded={false} onClick={() => setOpen(true)}>続きを開く（あと{paragraphs.length - 2}段落）</button>}
      {n > 0 && <button type="button" className="k-kept" onClick={() => showLeads(msg.q && hasQ ? msg.q : null)}><Icon name="list" size={16} />{n}件を手がかりの棚に残しました</button>}
      {!folded && ideas.length > 0 && (
        <div className="ideas">
          <h3>次に調べる観点</h3>
          {ideas.map((t) => {
            const how = msg.decided?.[t] ?? (asked.has(t) ? 'added' : undefined)
            return (
              <div key={t} className={`idea${how ? ' settled' : ''}`}>
                <p>{t}</p>
                {how ? (
                  <span className="meta">{how === 'added' ? '問いにあります' : how === 'check' ? '確かめることに入れました' : '見送りました'}</span>
                ) : (
                  <div className="acts">
                    {hasQ && <button type="button" className="btn small" onClick={() => decide(msg.id, t, 'check')}>確かめることに入れる</button>}
                    <button type="button" className={`btn small${hasQ ? ' text' : ''}`} onClick={(e) => decide(msg.id, t, 'added', e.currentTarget.closest('.idea')!.getBoundingClientRect())}>
                      {hasQ ? '新しい問いにする' : '問いに加える'}
                    </button>
                    <button type="button" className="btn small text" onClick={() => decide(msg.id, t, 'skipped')}>見送る</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      {msg.stopped && <p className="meta">途中で止めた返事です</p>}
      <div className="t-acts">
        <button type="button" className="btn small text" onClick={() => void copy(strip(paragraphs.join('\n\n')))}><Icon name="copy" size={16} />コピー</button>
        <MenuButton label="この質問を聞き直す" text={<>聞き直す<Icon name="next" size={14} /></>} items={() => again(msg, busy, rewrite)} />
        {msg.model && <span className="meta">{[modelName(msg.model), msg.sec && `${msg.sec}秒`].filter(Boolean).join('・')}</span>}
      </div>
    </div>
  )
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast('返事をコピーしました')
  } catch {
    toast('コピーできませんでした', { tone: 'error' })
  }
}

const modelName = (id: string) => /haiku|sonnet|opus|fable/.exec(id)?.[0].replace(/^./, (c) => c.toUpperCase()) ?? id

/** 聞き直しても前の返事は残す。手がかりと、机に置いた材料の元がなくならないようにする。 */
const again = (msg: Message, busy: boolean, rewrite: (text: string) => void): Item[] => [
  { label: '質問を書き直す', run: () => rewrite(questionFor(get().doc!, msg.id)?.text ?? '') },
  ...(busy ? [] : [
    ...MODES.filter((x) => x.id !== 'pick').map((x, i) => ({ label: x.id === (msg.mode ?? 'ask') ? `もう一度「${x.name}」` : `「${x.name}」に変えて頼む`, hint: x.web ? 'Web' : undefined, gap: !i, run: () => askAgain(msg.id, { mode: x.id }) })),
    { label: '時間をかけて、詳しく考えてもらう', hint: 'Opus', gap: true, run: () => askAgain(msg.id, { strong: true }) },
  ]),
]

export function Chat({ doc }: { doc: Inquiry }) {
  const streaming = useS((s) => s.streaming)
  const selected = useS((s) => s.selected)
  const reader = useS((s) => s.reader)
  const mode = useS((s) => s.mode)
  const about = useS((s) => s.about)
  const board = useS((s) => (s.view === 'desk' ? s.board : null))
  const talk = useS(talkNow)
  const [text, setText, sent] = useDraft(`chat:${doc.id}`)
  const [ai, setAi] = useState<{ ok: boolean } | null>(null)
  const [history, setHistory] = useState(false)
  const [away, setAway] = useState(false)
  const log = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLButtonElement>(null)
  const stick = useRef(true)
  useKeepPlace(log, '.para, .mine, .ideas', stick)
  const known = new Set(doc.resources.flatMap((r) => (r.url ? [r.url, r.id] : [r.id])))
  const asked = new Set(doc.questions.map((q) => q.text))
  const res = reader && doc.resources.find((r) => r.id === reader.id)
  const all = talksOf(doc)
  const here = all.find((t) => t.id === talk)
  const chat = messagesOf(doc, talk)
  const live = streaming?.talk === talk ? streaming : null
  const elsewhere = streaming && !live

  useEffect(() => void api.ai().then(setAi, () => setAi({ ok: false })), [])
  useEffect(() => {
    const on = (e: Event) => { setHistory(false); setText((t) => (e as CustomEvent<string>).detail + t) }
    addEventListener('draft', on)
    return () => removeEventListener('draft', on)
  }, [])
  // 長い返事を頭から読めるように、質問が欄の一番上に来たら、そこで止める。
  const follow = () => {
    const el = log.current
    const mine = [...(el?.querySelectorAll<HTMLElement>(':scope > .mine') ?? [])].at(-1)
    if (!el) return
    const top = mine ? mine.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8 : Infinity
    el.scrollTo({ top: Math.min(top, el.scrollHeight - el.clientHeight) })
    setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 160)
  }
  const down = () => { log.current?.scrollTo({ top: log.current.scrollHeight }); stick.current = true; setAway(false) }
  // 会話を移った時は、一番新しい所を見せる。
  useLayoutEffect(() => { setHistory(false); stick.current = true; follow() }, [talk])
  // 読み返すために上へ戻っている間は、返事が伸びても動かさない。
  useEffect(() => { if (stick.current) follow() }, [chat.length, live?.text])

  const seen = selected.length ? `選んだ材料${selected.length}枚を見せます`
    : res && (res.type !== 'folder' || reader.file) && res.type !== 'image' ? `開いている「${reader.file ?? res.title}」を見せます`
      : board ? 'この板の材料を見せます' : '机の材料すべてを見せます'
  const pickable = !!res && canPick(res)
  const way = modeFor(mode, text, pickable)
  const context = way === 'pick' ? (pickable ? `「${res!.title}」から、${modeOf(way)!.say}` : '左で資料を開くと、抜き出せます') : `${modeOf(way)!.say}。${seen}`

  const send = () => {
    if (!text.trim() || streaming) return
    stick.current = true
    void ask(text)
    sent()
  }
  const rewrite = (t: string) => {
    setText(t)
    requestAnimationFrame(() => { const el = document.querySelector<HTMLTextAreaElement>('#ask'); el?.focus(); el?.setSelectionRange(t.length, t.length) })
  }
  const parts = live && splitAnswer(live.text)
  const q = board ?? about
  const quick = starters(doc, q, { picked: selected.length, reading: res && res.type !== 'image' && (res.type !== 'folder' || reader.file) ? res.id : undefined })
  // 会話の途中で選んだ時は、今の会話の続きとして聞く。
  const start = (s: Starter) => {
    if (s.mode === 'find' && q && !s.text) return seek(q, doc.questions.find((x) => x.id === q)?.checks?.find((c) => c.id === s.check))
    stick.current = true
    void ask(s.text, s.label, undefined, { q: q ?? undefined, mode: s.mode, ...(q && talk === NEW && { talk: talkFor(q) }) })
  }
  const lastId = chat.findLast((x) => x.role === 'ai' && !x.error)?.id

  return (
    <aside className="chat" aria-label="AIと話す">
      <header className="t-head">
        <h2 title={here?.name}>{history ? '会話の履歴' : here?.name ?? 'AIと新しく話す'}</h2>
        {(all.length > 0 || history) && <button ref={list} type="button" className="btn small text" aria-expanded={history} onClick={() => setHistory(!history)}>{history ? '戻る' : <>履歴<span className="num">{all.length}</span></>}</button>}
        {talk !== NEW && !history && <button type="button" className="btn small" aria-label="新しい会話を始める" title="新しい会話を始める C" onClick={newTalk}><Icon name="plus" size={16} />新規</button>}
      </header>
      {history && <History doc={doc} now={talk} q={q} close={() => { setHistory(false); list.current?.focus() }} />}
      <div className="log" ref={log} hidden={history} onScroll={(e) => { const el = e.currentTarget; setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 160) }}>
        {!chat.length && !live && (
          <div className="chat-empty">
            {ai && !ai.ok ? (
              <p>Claude Codeが見つかりません。ターミナルで <code>claude</code> が動くか確かめて、アプリを開き直してください。材料を並べることはできます。</p>
            ) : (
              <>
                <p>会話を分けても、机の材料と小さな問いは、いつもAIに伝わります。返事は段落ごとに{board ? '板' : '机'}へ運べます。</p>
                <h3>すぐ頼めること</h3>
                <ul className="t-starts">
                  {quick.map((s) => (
                    <li key={s.label}><button type="button" disabled={!!streaming} onClick={() => start(s)}><span>{s.label}</span><span className="meta">{modeOf(s.mode)!.name}</span></button></li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {chat.map((msg) =>
          msg.role === 'user' ? (
            <div key={msg.id} className="mine">
              <p>{msg.text}</p>
              {(msg.mode || msg.cards || msg.resource) && <span className="meta">{[modeOf(msg.mode)?.name, msg.cards ? `材料${msg.cards}枚` : msg.resource].filter(Boolean).join('・')}</span>}
            </div>
          ) : (
            <Answer key={msg.id} msg={msg} known={known} asked={asked} last={msg.id === lastId && !live} rewrite={rewrite} />
          ),
        )}
        {live && parts && (
          <div className="answer live">
            {parts.paragraphs.map((p, i) => <Paragraph key={i} text={p} known={known} live />)}
            {live.status && <p className="thinking" role="status">{live.status}<Elapsed /><i /><i /><i /></p>}
          </div>
        )}
      </div>
      <form className="composer" hidden={history} onSubmit={(e) => { e.preventDefault(); send() }}>
        {away && <button type="button" className="t-down" aria-label="いちばん新しい所へ" title="いちばん新しい所へ" onClick={down}><Icon name="down" size={18} /></button>}
        <div className="t-tools">
        {doc.questions.length > 0 && !board && (
          <div className="k-about"><MenuButton label="どの問いについて話すか" text={<><span className="k-cut">{doc.questions.find((x) => x.id === about)?.text ?? '机の全体'}</span><Icon name="next" size={14} /></>} items={() => [
            { label: '机の全体', on: !about, run: () => set({ about: null }) },
            ...doc.questions.map((x, i) => ({ label: x.text, on: x.id === about, gap: !i, run: () => set({ about: x.id }) })),
          ]} /><span className="meta">について</span></div>
        )}
        {chat.length > 0 && !streaming && <MenuButton label="すぐ頼めることを開く" text={<>すぐ頼む<Icon name="next" size={14} /></>} items={() => quick.map((s) => ({ label: s.label, hint: modeOf(s.mode)!.name, run: () => start(s) }))} />}
        </div>
        <Ways mode={mode} now={way} typed={!!text.trim()} />
        <p className="meta t-seen" title={context}>{elsewhere ? '別の会話の返事を待っています' : context}</p>
        <div className="ask-row">
          <AutoText
            id="ask"
            aria-label="AIに聞く"
            placeholder={mode === 'auto' ? '知りたいこと、探したい資料、今の考えを書く' : modeOf(mode)!.hint}
            value={text}
            onChange={setText}
            onKeyDown={(e) => {
              if (composing(e)) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
              if (e.key === 'Escape') {
                e.stopPropagation()
                e.currentTarget.blur()
                const [id] = targets()
                if (id) document.querySelector<HTMLElement>(`[data-card="${id}"]`)?.focus()
              }
            }}
          />
          {streaming ? (
            <button type="button" className="send" aria-label="返事を止める" title="返事を止める" onClick={stopAsking}><Icon name="stop" /></button>
          ) : (
            <button className="send" aria-label={`聞く（${mod}Enterでも送れます）`} disabled={!text.trim()}><Icon name="up" /></button>
          )}
        </div>
      </form>
    </aside>
  )
}

/** 頼み方。はじめは文に合わせて決まるので、選ばなくても使える。選ぶ時は、使う時と返ってくるものを見比べられる。 */
function Ways({ mode, now, typed }: { mode: Way; now: Exclude<Way, 'auto'>; typed: boolean }) {
  const name = modeOf(now)!.name
  return (
    <div className="t-way"><MenuButton
      label={`頼み方を選ぶ。今は${mode === 'auto' ? `おまかせ${typed ? `（${name}）` : ''}` : name}`}
      text={<><span className="meta">頼み方</span><b>{mode === 'auto' ? (typed ? name : 'おまかせ') : name}</b>{mode === 'auto' && typed && <span className="meta">おまかせ</span>}<Icon name="next" size={14} /></>}
      items={() => [
        { label: 'おまかせ', sub: '書いた文に合わせて、下のどれかを選びます', on: mode === 'auto', run: () => setMode('auto') },
        ...MODES.map((x, i) => ({ label: x.name, sub: `${x.when}。${x.say}`, hint: x.web ? 'Web' : undefined, on: mode === x.id, gap: !i, run: () => setMode(x.id) })),
      ]}
    /></div>
  )
}
