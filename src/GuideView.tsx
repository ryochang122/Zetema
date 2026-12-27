import { useEffect, useState } from 'react'
import type { Feature, Used } from '../shared/types'
import { api } from './api'
import { loadDesks, useDesks } from './desks'
import { GUIDES, tidyPractice, tryOut } from './guide'
import { Icon } from './icons'
import { fail } from './state'
import back from './shots/back.webp'
import chat from './shots/chat.webp'
import checks from './shots/checks.webp'
import leads from './shots/leads.webp'
import next from './shots/next.webp'
import pick from './shots/pick.webp'
import read from './shots/read.webp'
import scout from './shots/scout.webp'
import table from './shots/table.webp'

const SHOT: Record<Feature, string> = { back, chat, checks, leads, next, pick, read, scout, table }
const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })

const useUsed = () => {
  const [t, setT] = useState<Used | null>(null)
  useEffect(() => void api.used().then(setT, fail), [])
  return t
}

/** 練習用の机がない場面 */
const REST: [string, string][] = [
  ['章に組み立てる', '「組み立てる」で材料を章に並べ、章ごとの結論を自分の言葉で書く'],
  ['記事にする', '「記事」で、結論のある章をAIが清書する。どの文も、元の材料をたどれる'],
  ['書き出す', '記事の右上の「書き出す」から、HTML、Markdown、note、Xの形で持ち出す'],
]

/** 使い方。調べ始めから書き出しまでの流れ、機能ごとの使い方、練習用の机への入口。 */
export function GuideView() {
  const t = useUsed()
  const has = useDesks((s) => s.list?.some((x) => x.id.startsWith('practice-')))
  const did = (id: Feature) => !!t?.used[id]
  const n = GUIDES.filter((g) => did(g.id)).length
  const next = GUIDES.find((g) => !did(g.id))
  return (
    <div className="o-guide">
      <section className="o-hero">
        <div>
          <h1>使い方</h1>
          <p>{next ? `問いを立て、材料を集め、記事にまとめるための机です。中身の入った練習用の机で、${GUIDES.length}つの機能を1つ1分ほどで試せます。` : 'すべて試しました。次は、自分の机で使ってみてください。'}</p>
          <div className="o-acts">
            {next ? (
              <>
                <button type="button" className="btn primary big" disabled={!t} onClick={() => void tryOut(next.id)}>「{next.name}」を試す</button>
                <button type="button" className="btn text" onClick={() => jump('o-diff')}>先に流れを見る</button>
              </>
            ) : (
              <>
                <a className="btn primary big" href="#">自分の机を開く</a>
                <button type="button" className="btn text" onClick={() => void tryOut(GUIDES[0].id)}>最初からもう一度試す</button>
              </>
            )}
          </div>
        </div>
        <nav className="o-list" aria-label="機能">
          <p><b>{n === GUIDES.length ? 'すべて使いました' : `${n}/${GUIDES.length} 使いました`}</b><span className="o-bar" aria-hidden="true"><i style={{ width: `${(n / GUIDES.length) * 100}%` }} /></span></p>
          <ol>{GUIDES.map((g, i) => (
            <li key={g.id}><button type="button" className={did(g.id) ? 'did' : ''} onClick={() => jump(`o-${g.id}`)}><span className="o-no" aria-hidden="true">{did(g.id) ? <Icon name="check" size={14} /> : i + 1}</span><span>{g.name}</span><span className="meta">{did(g.id) ? '使いました' : g.scene}</span></button></li>
          ))}</ol>
        </nav>
      </section>

      <section id="o-diff" className="o-diff">
        <h2>調べ始めから、書き出しまで</h2>
        <table>
          <thead><tr><th scope="col">場面</th><th scope="col">できること</th></tr></thead>
          <tbody>
            {GUIDES.map((g) => (
              <tr key={g.id}><th scope="row">{g.scene}</th><td>{g.after}<button type="button" className="btn text small" onClick={() => jump(`o-${g.id}`)}>{g.name}の使い方</button></td></tr>
            ))}
            {REST.map(([scene, text]) => <tr key={scene}><th scope="row">{scene}</th><td>{text}</td></tr>)}
          </tbody>
        </table>
      </section>

      <section className="o-how">
        <h2>機能ごとの使い方</h2>
        {GUIDES.map((g, i) => (
          <article key={g.id} id={`o-${g.id}`}>
            <div>
              <p className="o-scene"><span className="o-no" aria-hidden="true">{did(g.id) ? <Icon name="check" size={14} /> : i + 1}</span>{g.scene}</p>
              <h3>{g.name}</h3>
              <p className="o-when">{g.when}に使います。</p>
              <ol>{g.steps.map((s, k) => <li key={s.text}><span className="o-no" aria-hidden="true">{k + 1}</span><span>{s.text}</span></li>)}</ol>
              <p className="meta">{g.note}。</p>
              <div className="o-acts"><button type="button" className="btn" aria-label={`練習用の机で「${g.name}」を試す`} onClick={() => void tryOut(g.id)}>練習用の机で試す</button></div>
            </div>
            <img src={SHOT[g.id]} alt={g.shot} loading="lazy" width={1200} height={820} />
          </article>
        ))}
      </section>

      <section className="o-end">
        <h2>知っておくこと</h2>
        <dl>
          <div><dt>書いたものは、このパソコンの中に残ります</dt><dd>AIに頼んだ時だけ、頼みに要る文がClaude Codeを通してAnthropicに送られます。くわしくはREADMEにあります。</dd></div>
          <div><dt>練習用の机は、何度でもやり直せます</dt><dd>試すたびに、はじめの状態に戻ります。練習ではAIを使いません。{has && <button type="button" className="btn text small" onClick={() => void tidyPractice().then(loadDesks)}>練習用の机を片付ける</button>}</dd></div>
          <div><dt>キーだけでも使えます</dt><dd>どの画面でも、?を押すとキー操作の一覧が出ます。</dd></div>
        </dl>
      </section>
    </div>
  )
}

const HIDE = 'guide-card'
/** 最初の画面に出す、使い方への入口。閉じても、上の「使い方」からいつでも開ける。 */
export function GuideCard() {
  const [off, setOff] = useState(() => { try { return !!localStorage.getItem(HIDE) } catch { return false } })
  const t = useUsed()
  if (off || !t) return null
  const left = GUIDES.filter((g) => !t.used[g.id])
  if (!left.length) return null
  return (
    <aside className="o-card" aria-label="使い方の案内">
      <p>{left.length === GUIDES.length ? <b>はじめての方は、練習用の机で試せます</b> : <><b>まだ使っていない機能があります</b> <span className="meta">残り{left.length}つ</span></>}</p>
      <a className="btn text small" href="#guide">使い方を見る</a>
      <button type="button" className="icon-btn" aria-label="この案内を閉じる" title="閉じる。上の「使い方」から、いつでも開けます" onClick={() => { setOff(true); try { localStorage.setItem(HIDE, '1') } catch { /* 覚えられなくても、今は隠れる。 */ } }}><Icon name="close" size={18} /></button>
    </aside>
  )
}
