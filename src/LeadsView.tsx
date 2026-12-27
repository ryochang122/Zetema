import { useRef, useState } from 'react'
import type { Inquiry } from '../shared/types'
import { questionOf } from './checks'
import { Icon } from './icons'
import { type Lead, leadsOf } from './leads'
import { boarding, importFor, markLead, openResource, readLead, seek, set, useS } from './state'
import { MenuButton, type Item } from './ui'

const FEW = 6
const site = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

/** AIの返事に出た論文やページの棚。次に読む1本を選び、残りは後で読むか見送る。 */
export function LeadsView({ doc }: { doc: Inquiry }) {
  const only = useS((s) => s.leadsOf)
  const all = leadsOf(doc)
  const list = only ? all.filter((l) => (only === 'none' ? !l.q : l.q === only)) : all
  const [open, setOpen] = useState<string[]>([])
  const left = list.filter((l) => !l.resourceId)
  const next = left.find((l) => l.state === 'next')
  const fresh = left.filter((l) => l.state === 'new')
  const later = left.filter((l) => l.state === 'later')
  const skip = left.filter((l) => l.state === 'skip')
  const taken = list.filter((l) => l.resourceId)
  const flip = (k: string) => setOpen(open.includes(k) ? open.filter((x) => x !== k) : [...open, k])
  const count = (q?: string) => all.filter((l) => l.q === q && !l.resourceId && l.state !== 'skip').length
  const name = only === 'none' ? '問いが未定' : only ? questionOf(doc, only)?.text ?? '' : 'すべての問い'
  const fold = (k: string, title: string, l: Lead[], start = false) => l.length > 0 && (
    <section className="k-group">
      <button type="button" className="k-fold" aria-expanded={open.includes(k) !== start} onClick={() => flip(k)}><Icon name="next" size={16} /><span>{title}</span><span className="meta">{l.length}件</span></button>
      {open.includes(k) !== start && <ul>{l.map((x) => <Row key={x.key} doc={doc} l={x} showQ={!only} />)}</ul>}
    </section>
  )
  return (
    <div className="k-shelf">
      {(doc.questions.length > 1 || count()) ? (
        <div className="k-filter"><MenuButton label="手がかりを問いで絞る" text={<><span className="k-cut">{name}</span><Icon name="next" size={14} /></>} items={() => [
          { label: 'すべての問い', on: !only, run: () => set({ leadsOf: null }) },
          ...doc.questions.map((q, i) => ({ label: `${q.text}（${count(q.id)}）`, on: only === q.id, gap: !i, run: () => set({ leadsOf: q.id }) })),
          ...(count() ? [{ label: `問いが未定（${count()}）`, on: only === 'none', gap: true, run: () => set({ leadsOf: 'none' }) }] : []),
        ]} /></div>
      ) : null}
      {!list.length && <div className="k-none"><p>{all.length ? 'この問いの手がかりは、まだありません。' : 'AIの返事に出た論文やページが、ここに残ります。'}</p>{only && only !== 'none' && <button type="button" className="btn small" onClick={() => seek(only)}>資料を探す</button>}</div>}
      {next && <section className="k-next" aria-label="次に読む"><h3>次に読む</h3><ul><Row doc={doc} l={next} showQ={!only} big /></ul></section>}
      {fresh.length > 0 && (
        <section className="k-group">
          <h3>{next ? 'ほかの手がかり' : '次に読む1本を選ぶ'}<span className="meta">{fresh.length}件</span></h3>
          <ul>{fresh.slice(0, open.includes('new') ? undefined : FEW).map((l) => <Row key={l.key} doc={doc} l={l} showQ={!only} />)}</ul>
          {fresh.length > FEW && !open.includes('new') && <button type="button" className="btn text small" onClick={() => flip('new')}>あと{fresh.length - FEW}件を見る</button>}
        </section>
      )}
      {fold('later', '後で読む', later, true)}
      {fold('taken', '資料にした', taken)}
      {fold('skip', '見送った', skip)}
    </div>
  )
}

function Row({ doc, l, showQ, big }: { doc: Inquiry; l: Lead; showQ: boolean; big?: boolean }) {
  const file = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const busy = useS((s) => s.busy.includes(l.url))
  const q = questionOf(doc, l.q)
  const goal = q?.checks?.find((c) => c.id === l.check)
  const items = (): Item[] => [
    { label: l.resourceId ? '開く' : '読む', run: () => void readLead(l) },
    { label: 'ブラウザで開く', run: () => window.open(l.url, '_blank', 'noopener') },
    ...(l.resourceId ? [] : [
      ...(l.state !== 'next' ? [{ label: '次に読む', gap: true, run: () => markLead(l.key, { state: 'next' }) }] : []),
      ...(l.state !== 'later' ? [{ label: '後で読む', gap: l.state === 'next', run: () => markLead(l.key, { state: 'later' }) }] : []),
      l.state !== 'skip' ? { label: '見送る', run: () => markLead(l.key, { state: 'skip' }, '見送りました。「見送った」から戻せます') } : { label: '棚に戻す', run: () => markLead(l.key, { state: undefined }) },
    ]),
    ...doc.questions.filter((x) => x.id !== l.q).map((x, i) => ({ label: `「${x.text}」の手がかりにする`, gap: !i, run: () => markLead(l.key, { q: x.id }) })),
  ]
  return (
    <li className={`k-lead${big ? ' big' : ''}${over ? ' hot' : ''}`} data-lead={l.key}
      onDragOver={(e) => { if (!l.resourceId && e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
      onDrop={(e) => { const f = e.dataTransfer.files[0]; setOver(false); if (!f || l.resourceId) return; e.preventDefault(); e.stopPropagation(); void importFor(l, f) }}>
      <div className="k-lead-top">
        <button type="button" className="k-title" title={`${l.title}\n${l.url}`} onClick={() => (l.resourceId ? openResource(l.resourceId) : void readLead(l))}><b>{l.title}</b><span className="meta">{site(l.url)}</span></button>
        <MenuButton label={`「${l.title}」の操作`} items={items} />
      </div>
      {l.note && !l.resourceId && l.state !== 'skip' && <p className="k-note">{l.note}</p>}
      {(goal || (showQ && q)) && !l.resourceId && <p className="meta k-for">{goal ? `確かめること：${goal.text}` : q!.text}</p>}
      {busy && <p className="k-wait" role="status"><span className="spin" />開いています</p>}
      {l.fail && !l.resourceId && !busy && l.state !== 'skip' && (
        <div className="k-fail" role="status">
          <p><b>アプリからは開けませんでした</b></p>
          <ol>
            <li><a className="btn small" href={l.url} target="_blank" rel="noreferrer">ブラウザで開く</a></li>
            <li>PDFを保存する</li>
            <li><button type="button" className="btn small" onClick={() => file.current?.click()}>保存したPDFを選ぶ</button><span className="meta">ここに落としてもつながります</span></li>
          </ol>
          <input ref={file} type="file" hidden accept="application/pdf,.pdf" aria-label={`「${l.title}」のPDF`} onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFor(l, f) }} />
        </div>
      )}
      {!l.resourceId && l.state !== 'skip' && (
        <div className="k-acts">
          {big ? <button type="button" className="btn small k-answer" disabled={busy} onClick={() => void readLead(l)}>{l.fail ? 'もう一度開く' : '読む'}</button> : <button type="button" className="btn small" onClick={() => markLead(l.key, { state: 'next' })}>次に読む</button>}
          {l.state === 'new' && <button type="button" className="btn small text" onClick={() => markLead(l.key, { state: 'later' })}>後で</button>}
          <button type="button" className="btn small text" onClick={() => markLead(l.key, { state: 'skip' }, '見送りました。「見送った」から戻せます')}>見送る</button>
        </div>
      )}
    </li>
  )
}

/** 板では、その板の問いだけに絞って始める。 */
export const leadsTab = () => set({ rail: 'leads', ...(boarding() && { leadsOf: boarding() }) })
