import { useEffect, useState } from 'react'
import type { Inquiry, Point } from '../shared/types'
import { api } from './api'
import { Icon } from './icons'
import { keyOf } from './leads'
import { addQuestion } from './model'
import { commit, get, openResource, readLead, request, setView, stopPlanning, toast, undo, used, useS } from './state'
import { AutoText, composing } from './ui'
import { Elapsed } from './Waiting'

export const askMap = () => {
  used('scout')
  return request('map', (signal) => api.assist({ inquiryId: get().doc!.id, kind: 'map' }, signal), (got) => {
    const d = get().doc!
    commit({ ...d, scout: { on: d.scout?.on ?? true, points: got.points, note: got.note } })
  })
}

/** 下見。論点と資料の地図だけを見て、少し読んでから問いの形にする。 */
export function ScoutView({ doc }: { doc: Inquiry }) {
  const busy = useS((s) => s.waiting.includes('map'))
  const error = useS((s) => s.planErrors.map)
  const points = doc.scout?.points
  const picked = points?.filter((p) => p.picked) ?? []
  const [title, setTitle] = useState('')
  const [premises, setPremises] = useState(doc.premises.join('\n'))
  const begun = !!points || busy || !!error
  useEffect(() => { if (!begun) void askMap() }, [])
  const patch = (id: string, p: Partial<Point>) => { const d = get().doc!; commit({ ...d, scout: { ...d.scout!, points: d.scout!.points!.map((x) => (x.id === id ? { ...x, ...p } : x)) } }) }
  const start = () => {
    const now = get().doc!
    let d: Inquiry = { ...now, title: title.trim() || now.title, premises: premises.split('\n').map((t) => t.trim()).filter(Boolean), scout: { ...now.scout!, on: false } }
    for (const p of picked) if (!d.questions.some((q) => q.text === p.text)) d = addQuestion(d, p.text)[0]
    commit(d)
    used('scout')
    setView('desk')
    toast('問いの形にしました。下見の地図は、題名の横のメニューからまた開けます', { undo })
  }
  const back = () => { const d = get().doc!; stopPlanning('map'); commit({ ...d, scout: { ...d.scout, on: false } }) }
  const read = new Set(doc.resources.filter((r) => r.url).map((r) => keyOf(r.url!)))
  return (
    <div className="k-scout">
      <header>
        <h2>下見</h2>
        <p>「{doc.title}」の論点と、入口になる資料です。気になるものを読んでから、問いの形にします。</p>
      </header>
      {busy ? (
        <div className="k-map-wait" role="status"><p className="k-wait"><span className="spin" />論点と資料を探しています。1〜3分かかります<Elapsed /><button type="button" className="btn text small" onClick={() => stopPlanning('map')}>止める</button></p><div className="skeleton">{[70, 92, 60, 84].map((w, i) => <span key={i} style={{ width: `${w}%` }} />)}</div></div>
      ) : error || !points ? (
        <div className="k-map-wait">{error && <p className="problem" role="alert">{error}</p>}<button type="button" className="btn" onClick={() => void askMap()}>地図を作ってもらう</button></div>
      ) : (
        <>
          <ul className="k-points">
            {points.map((p) => (
              <li key={p.id} className={p.picked ? 'on' : ''}>
                <h3>{p.text}</h3>
                <p>{p.why}</p>
                {p.links.map((l) => (
                  <button key={l.url} type="button" className="k-link" title={l.url} onClick={() => {
                    const r = doc.resources.find((x) => x.url && keyOf(x.url) === keyOf(l.url))
                    if (r) openResource(r.id)
                    else void readLead({ key: keyOf(l.url), url: l.url, title: l.title, note: '', state: 'new' })
                  }}><Icon name={read.has(keyOf(l.url)) ? 'check' : 'web'} size={16} /><span>{l.title}</span><span className="meta">{read.has(keyOf(l.url)) ? '開いた' : '読む'}</span></button>
                ))}
                <button type="button" role="checkbox" aria-checked={!!p.picked} className="k-care" onClick={() => patch(p.id, { picked: p.picked ? undefined : true })}><span className="tick" aria-hidden="true">{p.picked && <Icon name="check" />}</span>気になる</button>
              </li>
            ))}
          </ul>
          {doc.scout?.note && <p className="meta">この地図で見ていない範囲：{doc.scout.note}</p>}
        </>
      )}
      <form className="k-form" onSubmit={(e) => { e.preventDefault(); start() }}>
        <h3>問いの形にする</h3>
        <label><span>いちばん知りたいこと</span>
          <AutoText className="field" placeholder={`${doc.title}について、なぜ／どうすれば／どのくらい…なのか`} value={title} onChange={setTitle} onKeyDown={(e) => { if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); if (title.trim()) start() } }} /></label>
        <label><span>自分の条件<span className="meta">なくても始められます</span></span>
          <AutoText className="field" placeholder="一行に一つずつ（例：東向きの窓）" value={premises} onChange={setPremises} /></label>
        {picked.length > 0 && <p className="meta">「気になる」の{picked.length}つは、小さな問いになります：{picked.map((p) => p.text).join('、')}</p>}
        <div className="k-acts"><button className="btn primary" disabled={!title.trim()}>この問いで始める</button><button type="button" className="btn text" onClick={back}>下見をやめる</button></div>
      </form>
    </div>
  )
}
