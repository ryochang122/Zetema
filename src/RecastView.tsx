import { useMemo, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { Article, Inquiry, Part, Recast } from '../shared/types'
import { ago, day, useLabels } from './ArticleView'
import { Undrawn } from './Blocks'
import { onCite, OddNumbers, Still } from './Figure'
import { compare, compose, contains, handmade, HEAD, nameOf, openRecast, undrawn, type Piece } from './recast'
import { Labels } from './Rich'
import { get, set, setView, useS, type State } from './state'
import { digits } from './safehtml'
import { stopped } from './draft'
import { drawSlot, dropRecast, pickSlot, recasting, restoreEdition, setPick, stopRecast, takeRecast, writeRecast } from './writing'

/** 前と後を切り替える。読んでいたまとまりが、同じ高さに来るようにする。 */
export function lookAt(look: State['look']) {
  const s = get()
  if (s.look === look) return
  const box = document.querySelector<HTMLElement>('.article')
  const top = box?.getBoundingClientRect().top ?? 0
  const bar = 56
  const r = openRecast(s.doc)
  const marks = () => [...document.querySelectorAll<HTMLElement>('.article [data-sec], .article .part.h:not(.small), .article .part.sources')]
  const id = (el: HTMLElement) => el.dataset.sec ?? el.dataset.part!
  const here = marks().filter((el) => el.getBoundingClientRect().top < top + bar + 60).at(-1)
  const gap = here ? here.getBoundingClientRect().top - top : 0
  const from = here && (r?.sections.find((x) => x.key === id(here))?.from ?? id(here))
  flushSync(() => set({ look, part: null, cite: null, slash: null, peek: null }))
  const now = document.querySelector<HTMLElement>('.article')
  if (!now) return
  const to = from && marks().find((el) => id(el) === from || r?.sections.find((x) => x.key === id(el))?.from === from)
  now.scrollTop = to ? now.scrollTop + to.getBoundingClientRect().top - now.getBoundingClientRect().top - Math.max(gap, -200) : 0
}

/** ⌘Kから、記事全体への頼みを書き始める。 */
export function askWhole() {
  setView('article')
  set({ part: null, cite: null, slash: null, peek: null })
  requestAnimationFrame(() => document.getElementById('ask')?.focus())
}

/** 案がある間、上に留まる帯 */
export function RecastBar({ doc }: { doc: Inquiry }) {
  const look = useS((s) => s.look)
  const planning = useS((s) => s.waiting.includes('recast'))
  const filling = useS((s) => s.waiting.filter((k) => k.startsWith('r:')).length)
  const r = openRecast(doc)
  if (!r) {
    return planning ? (
      <div className="writing recast-bar" role="status">
        <span className="spin" /><span className="meta">記事全体の口調と見出しを決めています。記事はそのまま書けます</span>
        <button type="button" className="btn small text" onClick={stopped(stopRecast)}>止める</button>
      </div>
    ) : null
  }
  const done = r.sections.filter((s) => s.slots).length
  const left = r.sections.length - done
  const figures = undrawn(r).length
  const { head, pieces } = compose(doc.article!, r)
  const now = [head, ...pieces.filter((x) => x.sec?.slots).map((x) => x.use)].filter((x) => x === 'now').length
  const draft = look === 'draft'
  return (
    <div className="writing recast-bar" role="status">
      <div className="seg" role="radiogroup" aria-label="見る記事">
        <button type="button" role="radio" aria-checked={!draft} onClick={() => lookAt(null)}>今の記事</button>
        <button type="button" role="radio" aria-checked={draft} onClick={() => lookAt('draft')}>書き直した案</button>
      </div>
      <span className="meta">
        {planning ? '次の案の方針を決めています' : filling ? (left ? `${r.sections.length}のうち${done}まで書けました` : `文章は書けました。図を${figures}つ作っています`) : left ? `${left}か所は、まだ書けていません` : figures ? `図${figures}つは、まだ作れていません` : draft ? '' : '案ができています'}
      </span>
      {(planning || filling > 0) && <button type="button" className="btn small text" onClick={stopped(stopRecast)}>止める</button>}
      {!planning && !filling && left + figures > 0 && <button type="button" className="btn small" onClick={() => void writeRecast()}>残りを書いてもらう</button>}
      {draft && !planning && !filling && (
        <>
          <button type="button" className="btn small text" onClick={dropRecast}>案をやめる</button>
          <button type="button" className="btn small primary" disabled={!done && head === 'now'} onClick={takeRecast}>{now || left ? '選んだ内容で置き換える' : '全部使う'}</button>
        </>
      )}
    </div>
  )
}

function Paper({ doc, article, children }: { doc: Inquiry; article: Article; children: ReactNode }) {
  const shown = useMemo(() => ({ ...doc, article }), [doc, article])
  const labels = useLabels(shown)
  return (
    <Labels value={labels}>
      <div className={`article reading${article.hideCites ? ' quiet' : ''}`} onClick={onCite}>
        {children}
      </div>
    </Labels>
  )
}
const Blocks = ({ parts, article }: { parts: Part[]; article: Article }) =>
  parts.map((p) => <div key={p.id} className={`part ${p.type}${p.level === 3 ? ' small' : ''}`}>{p.draft ? <p className="meta">作りかけの図（そのまま残します）</p> : <Still body={p} article={article} />}</div>)

function Choose({ id, use, label }: { id: string; use: 'new' | 'now'; label: string }) {
  return (
    <div className="seg pick" role="radiogroup" aria-label={`${label}に使う文`}>
      <button type="button" role="radio" aria-checked={use === 'new'} onClick={() => setPick([id], 'new')}>案を使う</button>
      <button type="button" role="radio" aria-checked={use === 'now'} onClick={() => setPick([id], 'now')}>今のまま</button>
    </div>
  )
}

const Checks = ({ list }: { list: string[] }) => list.length > 0 && (
  <div className="checks">
    <b>確かめる所</b>
    <ul>{list.slice(0, 6).map((x) => <li key={x}>{x}</li>)}{list.length > 6 && <li>ほか{list.length - 6}件</li>}</ul>
  </div>
)

export function Draft({ doc, premises }: { doc: Inquiry; premises: ReactNode }) {
  const r = openRecast(doc)!
  const a = doc.article!
  const { head, staleHead, pieces, article } = useMemo(() => compose(a, r), [a, r])
  const same = a.title === r.title && a.answer === r.answer
  const odd = [...new Set(digits(`${r.title} ${r.answer}`))].filter((n) => !(digits(`${a.title} ${a.answer} ${doc.plan?.chapters.map((c) => c.conclusion).join(' ') ?? ''}`) as string[]).includes(n))
  return (
    <Paper doc={doc} article={article}>
      <RecastBar doc={doc} />
      <article className="paper">
        <section className="piece" data-sec={HEAD}>
          {!same && <div className="piece-bar"><span className="meta">{staleHead ? '頼んだ後に書き直した所です' : '題名と今の答え'}</span><Choose id={HEAD} use={head} label="題名と今の答え" /></div>}
          <h1 className="art-title">{article.title}</h1>
          {article.answer && <div className="answer-box"><b className="answer-label">今の答え</b><p className="answer-text">{article.answer}</p></div>}
          {head === 'new' && a.answer !== r.answer && <Said was={a.answer} label="前の答え" />}
          {head === 'new' && <Checks list={odd.length ? [`前の文にも結論にもない数字：${odd.join('、')}`] : []} />}
        </section>
        <div className="art-head">{premises}<p className="checked">確かめた日　{day(a.checkedAt)}</p></div>
        {pieces.map((x) => <PieceView key={x.key} doc={doc} r={r} x={x} article={article} />)}
      </article>
    </Paper>
  )
}
const Said = ({ was, label }: { was: string; label: string }) => <p className="said"><b>{label}</b>{was}</p>

function PieceView({ doc, r, x, article }: { doc: Inquiry; r: Recast; x: Piece; article: Article }) {
  const waiting = useS((s) => s.waiting.includes(recasting(x.key)))
  const busy = useS((s) => s.waiting.some((k) => k.startsWith('r:')))
  const error = useS((s) => s.planErrors[recasting(x.key)])
  const conclusion = doc.plan?.chapters.find((c) => c.id === x.now.find((p) => p.chapterId)?.chapterId)?.conclusion.trim()
  const checks = useMemo(() => {
    if (!x.sec?.slots || !x.next) return []
    const list = compare(doc, x.now, x.next, { asked: r.asked })
    // 新しく足した導入と締めは、記事全体を元に比べる。
    const own = x.sec.from ? list : compare(doc, [...doc.article!.parts, { id: '', type: 'p', text: [{ t: `${doc.article!.answer} ${doc.plan?.chapters.map((c) => c.conclusion).join(' ') ?? ''}` }] }], x.next, { asked: r.asked }).filter((t) => /^前の文/.test(t))
    if (conclusion && x.sec.from && r.sections.length && (!x.sec.conclusion || !contains(x.next, x.sec.conclusion)) && !contains(x.next, conclusion)) own.unshift('結論の文が見当たりません')
    return own
  }, [doc.cards, x.sec, x.now, x.next])
  const name = nameOf(x.parts.length ? x.parts : x.next ?? x.now)
  if (!x.sec) {
    if (!x.parts.length) return null
    return (
      <section className="piece" data-sec={x.key}>
        {x.stale && <div className="piece-bar"><span className="meta">頼んだ後に書いた所です。そのまま残します</span></div>}
        <Blocks parts={x.parts} article={article} />
      </section>
    )
  }
  const intro = !x.sec.from
  return (
    <section className="piece" data-sec={x.key} aria-label={name}>
      {x.sec.slots ? (
        <div className="piece-bar">
          <span className="meta">{x.stale ? (x.now.length ? '頼んだ後に書き直した所です。今の文を残しています' : '頼んだ後に消した所です') : intro ? '新しく足す所' : handmade(x.now.slice(2)) ? '自分で直した文があります' : ''}</span>
          <Choose id={x.key} use={x.use} label={name} />
        </div>
      ) : (
        <div className="piece-bar">
          {waiting && <span className="spin" />}
          <span className="meta">{waiting ? '書いています。それまで今の文を出しています' : busy ? '順番を待っています' : error ?? 'まだ書けていません'}</span>
        </div>
      )}
      {x.sec.slots && x.use === 'new' && conclusion && x.sec.conclusion && x.sec.conclusion.replace(/。$/, '') !== conclusion.replace(/。$/, '') && <Said was={conclusion} label="自分の結論" />}
      {x.use === 'new' && <Checks list={checks} />}
      {x.sec.note && x.use === 'new' && <p className="ai-note"><span className="tag ai">AIから</span>{x.sec.note}</p>}
      {x.use === 'new' && x.sec.slots?.some((s) => s.want) ? <WithFigures r={r} x={x} article={article} /> : x.parts.length ? <Blocks parts={x.parts} article={article} /> : (
        intro && !x.sec.slots ? <div className="skeleton">{[92, 100, 64].map((w) => <span key={w} style={{ width: `${w}%` }} />)}</div> : <p className="meta">{intro ? '足しません' : 'この所は入りません'}</p>
      )}
    </section>
  )
}

/** 新しく足す図は、文章とは別に、入れるかどうかを選べる。 */
function WithFigures({ r, x, article }: { r: Recast; x: Piece; article: Article }) {
  const slots = x.sec!.slots!
  const shown = new Set<string>()
  const rows = slots.map((s) => {
    const p = x.parts.find((p) => p.id === (s.keep ?? s.id))
    if (p) shown.add(p.id)
    if (!s.want) return p ? <Blocks key={s.id} parts={[p]} article={article} /> : null
    return (
      <div key={s.id} className={`item${s.off ? ' off' : ''}`}>
        <label className="check"><input type="checkbox" checked={!s.off} onChange={(e) => pickSlot(s.id, e.target.checked)} /><span>この図を足す</span>{s.off && <span className="meta">{s.want.title}</span>}</label>
        {s.off ? null : p ? <><Blocks parts={[p]} article={article} /><OddNumbers body={p} asked={r.asked} cards={s.want.cards} /></> : <Undrawn id={recasting(s.id)} title={s.want.title} retry={() => void drawSlot(s.id)} />}
      </div>
    )
  })
  return <>{rows}<Blocks parts={x.parts.filter((p) => !shown.has(p.id))} article={article} /></>
}

/** 前の記事を読む。戻すまで、今の記事は変わらない。 */
export function Old({ doc, at }: { doc: Inquiry; at: number }) {
  const e = doc.article!.olds![at]
  const article = useMemo<Article>(() => ({ ...doc.article!, ...e, hideCites: e.hideCites }), [doc.article, e])
  return (
    <Paper doc={doc} article={article}>
      <div className="writing recast-bar" role="status">
        <span className="meta">前の版を見ています（{ago(e.at)}）</span>
        <button type="button" className="btn small text" onClick={() => lookAt(null)}>今の記事に戻る</button>
        <button type="button" className="btn small primary" onClick={() => restoreEdition(at)}>この版に戻す</button>
      </div>
      <article className="paper">
        <h1 className="art-title">{e.title}</h1>
        {e.answer && <div className="answer-box"><b className="answer-label">今の答え</b><p className="answer-text">{e.answer}</p></div>}
        <div className="old-body"><Blocks parts={e.parts} article={article} /></div>
      </article>
    </Paper>
  )
}
