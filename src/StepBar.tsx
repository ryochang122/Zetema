import type { Inquiry, Resource } from '../shared/types'
import { questionOf } from './checks'
import { leadsOf } from './leads'
import { nextStep, type Step, stepText } from './next'
import { useReading } from './reading'
import { focusColumn, markLead, readLead, readPicks, seek, set, setView, showLeads, used, useS } from './state'

const DO: Record<Step['kind'], string> = {
  back: '見直す', plan: '組み立てる', move: 'この問いへ', answer: '答えを書く', weigh: '答えを書く', read: '読む', pick: '候補を出す', choose: '手がかりを見る', seek: '資料を探す',
}

export function runStep(s: Step, q?: string) {
  used('next')
  const write = (id: string) => { set({ reader: null }); focusColumn(id); setTimeout(() => dispatchEvent(new CustomEvent('write-answer', { detail: id })), 60) }
  switch (s.kind) {
    case 'back': return set({ panel: 'review' })
    case 'plan': return setView('plan')
    case 'move': return focusColumn(s.q.id)
    case 'answer': case 'weigh': return q ? write(q) : undefined
    case 'read': return void readLead(s.lead)
    case 'pick': return readPicks(s.resource, q)
    case 'choose': return showLeads(q ?? null)
    case 'seek': return q ? seek(q, s.check ? { id: s.check, text: s.text } : undefined, s.gap && s.text) : undefined
  }
}

/** 今の問いと、次の一歩。机の様子が変わるたびに、一つだけ勧める。 */
export function useStep(doc: Inquiry, skip?: string) {
  const about = useS((s) => s.about)
  const step = nextStep(doc, about, skip)
  const q = questionOf(doc, about)?.id ?? doc.questions.find((x) => !x.answer?.trim())?.id
  return { step, q }
}

export function StepButton({ step, q, className = 'btn small' }: { step: Step; q?: string; className?: string }) {
  const busy = useS((s) => !!s.streaming)
  return <button type="button" className={className} disabled={step.kind === 'seek' && busy} onClick={() => runStep(step, q)}>{step.kind === 'seek' && busy ? '探しています' : step.kind === 'seek' && step.again ? '探し直す' : DO[step.kind]}</button>
}

/** 資料を読み終えた所に出す。切り出した後か、候補を見た後だけ出して、机へ戻らずに次へ進めるようにする。 */
export function AfterReading({ doc, r }: { doc: Inquiry; r: Resource }) {
  const { step, q } = useStep(doc, r.id)
  const looked = useReading(r.id).data?.picks?.[q ?? '']
  const cut = Object.values(doc.cards).some((c) => c.source?.resourceId === r.id)
  if (!step || (!cut && !looked)) return null
  const lead = !cut && leadsOf(doc).find((l) => l.resourceId === r.id && l.state !== 'skip')
  return (
    <div className="k-after">
      <p><b>次の一歩</b><span title={stepText(step)}>{stepText(step)}</span></p>
      {lead && <button type="button" className="btn small text" onClick={() => markLead(lead.key, { state: 'skip' }, 'この資料は使わないことにしました。資料の一覧には残っています')}>この資料は使わない</button>}
      <StepButton step={step} q={q} />
    </div>
  )
}
