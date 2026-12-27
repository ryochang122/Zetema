import type { Inquiry, Quote, Resource } from '../shared/types'
import { questionOf } from './checks'
import { focusOf } from './next'
import { useReading } from './reading'
import { askPicks, openResource, place, set, stopPlanning, used, useS } from './state'
import { MenuButton } from './ui'
import { Icon } from './icons'
import { Elapsed } from './Waiting'

const flat = (t: string) => t.replace(/\s+/g, '')
/** 材料を探す問い。選んでいない時は、続きを始める問いにする。 */
export const picksFor = (doc: Inquiry, about: string | null) => questionOf(doc, about) ?? focusOf(doc) ?? doc.questions[0]

/** 資料から選ばれた、材料の候補。原文は資料の文そのもので、選んだものだけが机に入る。 */
export function PicksView({ r, doc }: { r: Resource; doc: Inquiry }) {
  const q = picksFor(doc, useS((s) => s.about))
  const key = `quotes:${r.id}:${q?.id}`
  const busy = useS((s) => s.waiting.includes(key))
  const error = useS((s) => s.planErrors[key])
  const got = useReading(r.id).data?.picks?.[q?.id ?? '']
  if (!q) return <p className="hint">机に小さな問いを足すと、材料の候補を出せます</p>
  const quotes = (ids: string[]) => new Set(ids.map((id) => doc.cards[id]).filter((c) => c?.source?.resourceId === r.id && c.source.quote).map((c) => flat(c.source!.quote!)))
  const had = quotes(doc.columns[q.id] ?? [])
  const other = quotes(Object.entries(doc.columns).flatMap(([k, ids]) => (k === q.id ? [] : ids)))
  const list = got?.list ?? []
  const put = (p: Quote, at: HTMLElement) => {
    const check = q.checks?.some((c) => c.id === p.check) ? p.check : undefined
    used('pick')
    place([{ kind: p.kind, text: p.text, who: r.site, ...(p.ja && { ja: true as const }), source: { resourceId: r.id, title: r.title, url: r.url, quote: p.quote, page: p.page, block: p.block } }], q.id, undefined, at.closest('li')!.getBoundingClientRect(), false, check)
  }
  return (
    <div className="k-picks">
      <header>
        <div className="k-filter"><MenuButton label="どの問いの材料を探すか" text={<><span className="k-cut">{q.text}</span><Icon name="next" size={14} /></>} items={() => doc.questions.map((x) => ({ label: x.text, on: x.id === q.id, run: () => set({ about: x.id }) }))} /></div>
        {got && !busy && <button type="button" className="btn small text" onClick={() => askPicks(r.id, q.id)}>探し直す</button>}
      </header>
      {!got && !busy && !error && <div className="k-none"><p>この資料から、上の問いに使えそうな所を、原文のまま抜き出します。</p><button type="button" className="btn" onClick={() => askPicks(r.id, q.id)}>候補を出す</button></div>}
      {list.length > 0 && <p className="meta">使うものだけを選んで置きます。{list.some((p) => p.ja) && '訳はAIによるものです。'}</p>}
      <ul>{list.map((p) => {
        const on = had.has(flat(p.quote))
        const goal = q.checks?.find((c) => c.id === p.check)
        return (
          <li key={p.id} className={on ? 'did' : ''}>
            {p.why && <h4>{p.why}</h4>}
            <p className="k-ja">{p.text}</p>
            {p.ja && <p className="k-src" lang="en">{p.quote}</p>}
            <p className="meta">{[p.page && `${p.page}ページ`, p.kind === 'fact' ? '事実' : '見解', goal && `確かめること：${goal.text}`, !on && other.has(flat(p.quote)) && 'ほかの問いに置いてあります'].filter(Boolean).join('・')}</p>
            <div className="k-acts">
              {on ? <span className="k-done"><Icon name="check" size={14} />置きました</span> : <button type="button" className="btn small" onClick={(e) => put(p, e.currentTarget)}>材料に置く</button>}
              <button type="button" className="btn small text" onClick={() => openResource(r.id, { at: { quote: p.quote, page: p.page, block: p.block } })}>原文で見る</button>
            </div>
          </li>
        )
      })}</ul>
      {busy ? <p className="k-wait" role="status"><span className="spin" />使えそうな所を探しています<Elapsed /><button type="button" className="btn text small" onClick={() => stopPlanning(key)}>止める</button></p>
        : error ? <p className="problem" role="alert">{error}<button type="button" className="btn small" onClick={() => askPicks(r.id, q.id)}>もう一度</button></p>
        : got && <>
          {!list.length && <p className="hint">この問いに使えそうな所は、見つかりませんでした</p>}
          {got.note && <p className="k-note">{got.note}</p>}
          {got.next !== undefined && <button type="button" className="btn small" onClick={() => askPicks(r.id, q.id, { from: got.next })}>{got.range ? `${got.range[1]}ページから先も探す` : '続きも探す'}</button>}
        </>}
    </div>
  )
}
