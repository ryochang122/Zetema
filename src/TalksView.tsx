import { useState } from 'react'
import type { Inquiry } from '../shared/types'
import { questionOf } from './checks'
import { changeTalk, dropTalk, showTalk, used } from './state'
import { findTalks, type TalkInfo, talksOf } from './talks'
import { InlineEdit, MenuButton, composing } from './ui'

/** 並べるのは、今日と昨日は時刻まで、それより前は日付だけ。 */
function when(at?: string, now = new Date()) {
  if (!at) return ''
  const d = new Date(at)
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000)
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  return days === 0 ? `今日 ${time}` : days === 1 ? `昨日 ${time}` : `${d.getMonth() + 1}月${d.getDate()}日`
}

/** この机で話した会話の一覧。今の問いの会話を先に出す。 */
export function History({ doc, now, q, close }: { doc: Inquiry; now: string; q: string | null; close: () => void }) {
  const [words, setWords] = useState('')
  const [naming, setNaming] = useState<string | null>(null)
  const all = talksOf(doc)
  const gone = talksOf(doc, true)
  const hits = findTalks(doc, all, words)
  const mine = q ? hits.filter((t) => t.q === q) : []
  const rest = hits.filter((t) => !mine.includes(t))
  const go = (id: string) => { showTalk(id); used('chat'); close() }
  const row = (t: TalkInfo) => (
    <li key={t.id} className={t.id === now ? 't-now' : undefined} data-talk={t.id}>
      {naming === t.id ? (
        <InlineEdit value={t.name} label="会話の名前" done={(v) => { setNaming(null); if (v?.trim()) changeTalk(t.id, { title: v.trim() }) }} />
      ) : (
        <button type="button" className="t-go" aria-current={t.id === now || undefined} onClick={() => go(t.id)}>
          <b>{t.name}</b>
          <span className="meta">{[when(t.last), `質問${t.asks}つ`, t.q !== q && t.q && questionOf(doc, t.q)?.text].filter(Boolean).join('・')}</span>
        </button>
      )}
      <MenuButton label={`「${t.name}」の操作`} items={() => [
        { label: '名前を変える', run: () => setNaming(t.id) },
        { label: '会話を消す', danger: true, gap: true, run: () => dropTalk(t.id) },
      ]} />
    </li>
  )
  return (
    <div className="t-list" onKeyDown={(e) => { if (e.key === 'Escape' && !composing(e) && naming === null) { e.stopPropagation(); close() } }}>
      <input className="field" type="search" autoFocus aria-label="会話を探す" placeholder="題名と中身から探す" value={words} onChange={(e) => setWords(e.target.value)} />
      <p className="sr" role="status">{words ? `${hits.length}件見つかりました` : ''}</p>
      {!hits.length && <p className="meta t-zero">{words ? '見つかりません。別の言葉で試してください' : 'まだ会話はありません'}</p>}
      {mine.length > 0 && <section><h3>この問いの会話</h3><ul>{mine.map(row)}</ul></section>}
      {rest.length > 0 && <section>{mine.length > 0 && <h3>ほかの会話</h3>}<ul>{rest.map(row)}</ul></section>}
      {gone.length > 0 && !words && <details><summary>消した会話<span className="num">{gone.length}</span></summary><ul>{gone.map((t) => (
        <li key={t.id}><span className="t-go"><b>{t.name}</b></span><button type="button" className="btn small text" onClick={() => changeTalk(t.id, { gone: undefined })}>戻す</button></li>
      ))}</ul></details>}
    </div>
  )
}
