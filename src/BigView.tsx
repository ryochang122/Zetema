import { useState } from 'react'
import type { Gap, Inquiry } from '../shared/types'
import { api } from './api'
import { bigAnswer, changed, markSeen, setBigAnswer } from './checks'
import { Icon } from './icons'
import { stepText } from './next'
import { StepButton, useStep } from './StepBar'
import { addQuestion } from './model'
import { commit, get, request, set, toast, undo, used, useS, write } from './state'
import { AutoText, composing, Dialog } from './ui'
import { Elapsed } from './Waiting'

/** 机の一番上の、大きな問いの今の答え。小さな答えが変わると、見直しを知らせる。 */
export function BigBar({ doc }: { doc: Inquiry }) {
  const news = changed(doc)
  const answer = bigAnswer(doc).trim()
  const { step, q } = useStep(doc)
  const reading = useS((s) => !!s.reader)
  if (!doc.questions.length) return null
  // 答えを出したばかりの時は見直しを、まだ調べている問いがある時は次の一歩を、先に出す。
  // 資料を開いている間は、資料の下に出す。
  if (reading && step?.kind !== 'back') return null
  if (step && step.kind !== 'back') return (
    <section className="k-big k-step" aria-label="次の一歩">
      <h2>次の一歩</h2>
      <p title={stepText(step)}>{stepText(step)}</p>
      <StepButton step={step} q={q} className="btn small primary" />
      <div className="k-whole">
        {news.length > 0 ? <button type="button" className="btn small" title={`「${news[0].text}」の答えが変わりました`} onClick={() => set({ panel: 'review' })}>大きな問いを見直す</button> : answer ? <button type="button" className="k-whole-text" title={answer} onClick={() => set({ panel: 'review' })}><b>大きな問いの答え</b><span>{answer}</span></button> : <button type="button" className="btn text small" onClick={() => set({ panel: 'review' })}>大きな問いの答えを書く</button>}
        {!doc.premises.length && <button type="button" className="btn text small" onClick={() => dispatchEvent(new Event('edit-premises'))}>前提を書く<kbd>P</kbd></button>}
      </div>
    </section>
  )
  return (
    <section className={`k-big${news.length ? ' k-new' : ''}`} aria-label="大きな問いの今の答え">
      <h2>大きな問いの答え</h2>
      <p className={answer ? '' : 'meta'} title={answer}>{news.length ? <span>「{news[0].text}」{news.length > 1 && `など${news.length}つ`}の答えが変わりました。大きな問いに返しましょう</span> : answer || 'まだ書いていません。小さな答えが出たら、ここに返します'}</p>
      {!doc.premises.length && <button type="button" className="btn text small" onClick={() => dispatchEvent(new Event('edit-premises'))}>前提を書く<kbd>P</kbd></button>}
      <button key={news.length ? 'news' : 'calm'} type="button" className={`btn small${news.length ? ' primary' : ''}`} onClick={() => set({ panel: 'review' })}>{news.length || answer ? '見直す' : '書く'}</button>
    </section>
  )
}

const FIT: Record<Gap['fit'], string> = { ok: '問いと答えは合っています', shift: '答えが、題名とは別の問いに答えています', short: '向きは合っていますが、まだ足りません' }

export function Review({ doc }: { doc: Inquiry }) {
  const [title, setTitle] = useState(doc.title)
  const [next, setNext] = useState('')
  const [gap, setGap] = useState<Gap | null>(null)
  const busy = useS((s) => s.waiting.includes('gap'))
  const error = useS((s) => s.planErrors.gap)
  const fresh = new Set(changed(doc).map((q) => q.id))
  const close = () => { rename(title); set({ panel: null }) }
  const rename = (t: string) => { const d = get().doc!; if (t.trim() && t.trim() !== d.title) commit({ ...d, title: t.trim() }) }
  const add = (t: string) => {
    if (!t.trim()) return
    commit(addQuestion(get().doc!, t.trim())[0])
    setNext('')
  }
  const has = new Set(doc.questions.map((q) => q.text))
  const ask = () => { rename(title); used('back'); void request('gap', (signal) => api.assist({ inquiryId: doc.id, kind: 'gap' }, signal), (got) => setGap(got.gap ?? null)) }
  const answered = doc.questions.filter((q) => q.answer?.trim())
  return (
    <Dialog label="大きな問いに返す" close={close} className="k-review">
      <header><h2>大きな問いに返す</h2><button type="button" className="icon-btn" aria-label="閉じる" onClick={close}><Icon name="close" /></button></header>
      <div className="k-sides">
        <section aria-label="小さな問いの答え">
          <h3>分かったこと</h3>
          <ul>{doc.questions.map((q) => (
            <li key={q.id} className={q.answer?.trim() ? '' : 'wait'}>
              <span className="k-q">{q.text}{fresh.has(q.id) && <span className="tag k-open">変わった</span>}</span>
              <p>{q.answer?.trim() || '答えはまだ'}</p>
              {q.guess && q.answer?.trim() && <p className="meta">予想：{q.guess}</p>}
            </li>
          ))}</ul>
        </section>
        <section aria-label="大きな問い">
          <label><span>大きな問い</span><AutoText className="field k-title-in" value={title} onChange={setTitle} onKeyDown={(e) => { if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); rename(title) } }} onBlur={() => rename(title)} /></label>
          <label><span>今の答え</span><AutoText autoFocus className="field" placeholder="ここまでで言えることを、一文か二文で" value={bigAnswer(doc)} onChange={(v) => write(setBigAnswer(get().doc!, v), 'big')} /></label>
          <div className="k-gap">
            {busy ? <p className="k-wait" role="status"><span className="spin" />問いと答えを見比べています<Elapsed /></p>
              : gap ? (
                <div className={`k-found ${gap.fit}`} role="status">
                  <b>{FIT[gap.fit]}</b><p>{gap.why}</p>
                  {gap.titles.filter((t) => t !== title).map((t) => <button key={t} type="button" className="k-pick" onClick={() => { setTitle(t); rename(t) }}><Icon name="swap" size={16} /><span>「{t}」に変える</span></button>)}
                </div>
              ) : <button type="button" className="btn small" disabled={!answered.length} onClick={ask}>問いと答えのずれを、AIに見てもらう</button>}
            {!answered.length && <p className="meta">小さな問いに答えが1つ入ると、見てもらえます</p>}
            {error && !busy && <p className="problem" role="alert">{error}</p>}
          </div>
          <div className="k-nexts">
            <label htmlFor="k-next">次の小さな問い</label>
            {gap?.next.filter((t) => !has.has(t)).map((t) => <button key={t} type="button" className="k-pick" onClick={() => add(t)}><Icon name="plus" size={16} /><span>{t}</span></button>)}
            <form onSubmit={(e) => { e.preventDefault(); add(next) }}>
              <input id="k-next" className="field" placeholder="次に知りたくなったこと（なければ空のまま）" value={next} onChange={(e) => setNext(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && composing(e)) e.preventDefault() }} />
              <button className="btn" disabled={!next.trim()}>足す</button>
            </form>
          </div>
        </section>
      </div>
      <footer><button type="button" className="btn primary" onClick={() => { rename(title); add(next); commit(markSeen(get().doc!), { panel: null }); used('back'); toast('見直しを終えました', { undo }) }}>見直しを終える</button></footer>
    </Dialog>
  )
}
