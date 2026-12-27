import { Fragment, memo, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Article, Body, Look, Run } from '../shared/types'
import { api } from './api'
import { plain, safeHref } from './article'
import { dressOf, faults, figureDoc, readable } from './figlook'
import { Labels } from './Rich'
import { sourcesOf } from './recast'
import { figureText, strangeNumbers } from './safehtml'
import { set, useS } from './state'

/** 図の中身ごとの、前に描いた時の高さ */
const tall = new Map<string, number>()

/**
 * AIが書いた図を見せる枠。スクリプトは許さない。allow-same-originは高さを測るためだけに付ける。
 * allow-scriptsと一緒に付けると隔離が破れるので、決して足さない。
 */
export const Figure = memo(function Figure({ html, look, title, onAlign }: { html: string; look?: Look; title: string; onAlign?: () => void }) {
  // 前に作った図は、揃えると字が重なる時だけ、元の見た目のまま出す。
  const [plain, setPlain] = useState<'no' | 'try' | 'keep'>('no')
  const src = useMemo(() => figureDoc(html, dressOf(), look, plain !== 'no'), [html, look, plain])
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const bad = useRef(0)
  // 一度描いた図は、次は初めから同じ高さで出し、下の文が動かないようにする。
  const [height, setHeight] = useState(() => tall.get(html) ?? 200)
  const fit = () => {
    const body = frame.current?.contentDocument?.body
    if (!body?.childNodes.length) return
    const h = Math.min(4000, Math.ceil(body.getBoundingClientRect().height))
    tall.set(html, h)
    setHeight(h)
  }
  const loaded = async () => {
    const doc = frame.current?.contentDocument
    if (!doc?.body) return
    fit()
    await doc.fonts.ready
    if (frame.current?.contentDocument !== doc || !doc.defaultView) return
    fit()
    if (plain === 'no') readable(doc, dressOf().tokens)
    if (look || bad.current < 0) return
    const n = faults(doc)
    if (plain === 'no' && n) bad.current = n, setPlain('try')
    else if (plain === 'try') {
      const better = n < bad.current
      bad.current = -1
      setPlain(better ? 'keep' : 'no')
    }
  }
  useEffect(() => {
    bad.current = 0
    setPlain('no')
  }, [html, look])
  useEffect(() => {
    const o = new ResizeObserver(fit)
    o.observe(box.current!)
    return () => o.disconnect()
  }, [])
  return (
    <>
      <div ref={box} className="figure">
        <iframe ref={frame} sandbox="allow-same-origin" srcDoc={src} title={title} tabIndex={-1} style={{ height }} onLoad={() => void loaded()} />
      </div>
      {onAlign && (look === 'own' || plain === 'keep') && (
        <p className="meta look-note">{look === 'own' ? '見た目を指定した図です。' : '揃えると字が重なるので、前の見た目のままです。'}<button type="button" className="btn small text" onClick={(e) => { e.stopPropagation(); onAlign() }}>アプリの見た目に{look === 'own' ? '戻す' : '揃える'}</button></p>
      )}
    </>
  )
})

export function Cites({ ids }: { ids: string[] }) {
  const label = useContext(Labels)
  return (
    <span className="cites">
      {label(ids).map((x) => (
        <button key={x.id} type="button" className={`cite${x.weak ? ' weak' : ''}`} title="根拠の材料を見る" data-cite={x.id}>[{x.text}]</button>
      ))}
    </span>
  )
}

/** 読むだけの文。HTMLとしては差し込まない。 */
export function Runs({ runs = [] }: { runs?: Run[] }) {
  return runs.map((r, i) => {
    if (r.c) return <Cites key={i} ids={r.c} />
    const href = safeHref(r.a)
    const text = r.g ? <span data-g="">{r.t}</span> : r.t
    const strong = r.b ? <strong>{text}</strong> : text
    return href ? <a key={i} href={href} target="_blank" rel="noreferrer">{strong}</a> : <Fragment key={i}>{strong}</Fragment>
  })
}

/** 図の中に、材料に見当たらない数字があれば知らせる。 */
export function OddNumbers({ body, asked = [], cards = [] }: { body: Body; asked?: string[]; cards?: string[] }) {
  const doc = useS((s) => s.doc!)
  if (body.type !== 'figure') return null
  const odd = strangeNumbers(`${figureText(body.html ?? '')} ${plain(body.text)}`, [...[...(body.cards ?? []), ...cards].flatMap((id) => doc.cards[id]?.text ?? []), ...doc.premises, ...asked])
  return odd.length ? <p className="meta odd">材料の文に見当たらない数字：{odd.slice(0, 12).join('、')}。目盛りや数えた数ならそのままで大丈夫です。</p> : null
}

/** 出典の一覧。中身は、記事が使っている材料からいつも作り直す。 */
export function SourceList({ article }: { article?: Article }) {
  const doc = useS((s) => s.doc!)
  const a = article ?? doc.article
  const { rows, unread, without } = useMemo(() => sourcesOf(doc, a), [doc.cards, doc.resources, a])
  return (
    <div className="sources">
      {!rows.length && !unread.length && <p className="meta">本文の根拠に、出典のある材料を使うと、ここに並びます。</p>}
      {rows.length > 0 && (
        <ul>
          {rows.map((r) => (
            <li key={r.key}>
              <p>{!a?.hideCites && <span className="nums">{r.numbers.map((n) => `[${n}]`).join('')}</span>}{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.title}</a> : <b>{r.title}</b>}</p>
              <p className="meta">{[r.site, ...r.who, ...r.places, r.addedAt && `${new Date(r.addedAt).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' })}に取り込み`].filter(Boolean).join('　')}</p>
              {r.url && <p className="meta url">{r.url}</p>}
            </li>
          ))}
        </ul>
      )}
      {unread.length > 0 && (
        <>
          <h4>AIが挙げたページ（内容は確かめていません）</h4>
          <ul>{unread.map((u) => <li key={u.url}><p><a href={u.url} target="_blank" rel="noreferrer">{u.title}</a></p><p className="meta url">{u.url}</p></li>)}</ul>
        </>
      )}
      {without.length > 0 && <p className="meta omitted">自分のメモ、出典のない材料、AIの回答{without.length}枚は、出典に入れていません。</p>}
    </div>
  )
}

/** 読むだけのブロック。案や前の版を、今のものと見比べる時に使う。 */
export function Still({ body, article }: { body: Body; article?: Article }) {
  const text = <Runs runs={body.text} />
  if (body.type === 'h') return body.level === 3 ? <h4 className="h3">{text}</h4> : <h3 className="h2">{text}</h3>
  if (body.type === 'sources') return <><h3 className="h2">{text}</h3><SourceList article={article} /></>
  if (body.type === 'quote') return <blockquote className="quote">{text}</blockquote>
  if (body.type === 'code') return <pre className="codebox">{body.code}</pre>
  if (body.type === 'table') {
    const [head, ...rows] = body.rows ?? [[]]
    return (
      <div className="table-scroll">
        <table>
          <thead><tr>{head.map((c, i) => <th key={i}><Runs runs={c} /></th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k}><Runs runs={c} /></td>)}</tr>)}</tbody>
        </table>
      </div>
    )
  }
  if (body.type === 'figure') {
    return (
      <div className="still-figure">
        <Figure html={body.html ?? ''} look={body.look} title="図の案" />
        <p>{text}</p>
        {!!body.cards?.length && <p className="meta">もとにした材料 <Cites ids={body.cards} /></p>}
      </div>
    )
  }
  if (body.type === 'image') return <div className="still-figure">{body.imageId && <img src={api.raw(body.imageId)} alt="" />}<p>{text}</p></div>
  return <p>{text}</p>
}

/** 番号を押した時の動き。番号は文の中にも図の下にもあるので、記事全体でまとめて受ける。 */
export function onCite(e: React.MouseEvent) {
  const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-cite]')
  if (!hit) return
  const part = hit.closest<HTMLElement>('[data-part]')?.dataset.part
  set({ cite: hit.dataset.cite!, ...(part && { part }) })
  requestAnimationFrame(() => document.querySelector(`[data-evidence="${hit.dataset.cite}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
}
