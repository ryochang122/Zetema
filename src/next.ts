import type { Inquiry, Question } from '../shared/types'
import { changed, progress, questionOf, stateOf } from './checks'
import { type Lead, leadsOf } from './leads'
import { gaps, isTable, rowsOf } from './tabledesk'

/** 次の一歩。机の様子だけから決めるので、待たずに出せて、日が空いても続きが分かる。 */
export type Step =
  | { kind: 'back' }
  | { kind: 'plan' }
  | { kind: 'move'; q: Question }
  | { kind: 'answer'; n: number }
  | { kind: 'read'; lead: Lead }
  | { kind: 'pick'; resource: string; title: string }
  | { kind: 'choose'; n: number }
  | { kind: 'seek'; /** 表の、まだ材料のないマス */ gap?: { row: string; q: string }; check?: string; text: string; again?: true }
  | { kind: 'weigh'; n: number }

const done = (q: Question) => !!q.answer?.trim()

/** 続きを始める問い。答えがまだで、最後に触った問いを選ぶ。 */
export function focusOf(d: Inquiry): Question | undefined {
  const open = d.questions.filter((q) => !done(q))
  if (open.length < 2) return open[0]
  const last = (q: Question) => [
    ...(d.columns[q.id] ?? []).map((id) => d.cards[id]?.createdAt ?? ''), ...d.chat.filter((m) => m.q === q.id).map((m) => m.at ?? ''),
  ].reduce((a, b) => (a > b ? a : b), '')
  return open.map((q) => [q, last(q)] as const).reduce((a, b) => (b[1] > a[1] ? b : a))[0]
}

/** skipは、今読み終えようとしている資料。続きの候補から外す。 */
export function nextStep(d: Inquiry, id?: string | null, skip?: string): Step | undefined {
  if (!d.questions.length || (isTable(d) && !rowsOf(d).length)) return
  const q = questionOf(d, id) ?? focusOf(d)
  if (changed(d).length && (!q || done(q))) return { kind: 'back' }
  if (!q || done(q)) {
    const other = focusOf(d)
    return other ? { kind: 'move', q: other } : { kind: 'plan' }
  }
  const cards = (d.columns[q.id] ?? []).length
  const p = progress(d, q.id)
  if (p.ready) return p.done && cards ? { kind: 'answer', n: cards } : { kind: 'weigh', n: p.all }
  const leads = leadsOf(d).filter((l) => l.q === q.id || (!l.q && l.state === 'next'))
  // 開いたのに、まだ何も切り出していない資料を先に終える。
  const used = new Set(Object.values(d.cards).map((c) => c.source?.resourceId))
  const half = leads.find((l) => l.resourceId && l.resourceId !== skip && l.state !== 'skip' && !used.has(l.resourceId))
  if (half) return { kind: 'pick', resource: half.resourceId!, title: half.title }
  // 表では、空いているマスが、そのまま確かめることになる。一度探した所は飛ばす。
  const sought = (t: string) => d.chat.some((m) => m.role === 'user' && m.mode === 'find' && m.q === q.id && m.text.includes(`「${t}」`))
  const gap = isTable(d) ? gaps(d, q.id).find((r) => !sought(gapName(r.text, q.text))) : undefined
  if (gap && !leads.some((l) => !l.resourceId && l.state === 'next')) return { kind: 'seek', text: gapName(gap.text, q.text), gap: { row: gap.text, q: q.text } }
  if (isTable(d) && !gap && cards && !p.all) return { kind: 'answer', n: cards }
  if (!p.all && cards >= 3) return { kind: 'answer', n: cards }
  const wait = leads.filter((l) => !l.resourceId && l.state !== 'skip')
  const next = wait.find((l) => l.state === 'next')
  if (next) return { kind: 'read', lead: next }
  if (wait.length) return { kind: 'choose', n: wait.length }
  const open = q.checks?.find((c) => stateOf(d, q.id, c) === 'open')
  // 一度探した後は、同じことを勧め続けず、見切りを付ける道も示す。
  const tried = (check?: string) => d.chat.some((m) => m.role === 'ai' && !m.error && m.mode === 'find' && m.q === q.id && m.check === check)
  const seek = (text: string, check?: string): Step => ({ kind: 'seek', text, ...(check && { check }), ...(tried(check) && { again: true }) })
  if (open) return seek(open.text, open.id)
  return cards ? { kind: 'answer', n: cards } : seek(q.text)
}

const gapName = (row: string, q: string) => `${row}：${q}`

/** 一覧に出す、一行の言い方 */
export function stepLine(d: Inquiry): string | undefined {
  const s = nextStep(d)
  const q = focusOf(d)
  if (!s) return d.scout?.on && d.scout.points?.length ? '下見の論点から、問いを選ぶ' : undefined
  if (s.kind === 'back') return '小さな答えを、大きな問いに返す'
  if (s.kind === 'plan') return d.article || d.plan?.chapters.length ? undefined : '答えがそろいました。章に組み立てる'
  return q && (s.kind === 'seek' && s.gap ? stepText(s) : `「${q.text}」${stepText(s)}`)
}
const cut = (t: string, n = 28) => (t.length > n ? `${t.slice(0, n)}…` : t)
export function stepText(s: Step): string {
  switch (s.kind) {
    case 'back': return '答えが変わりました。大きな問いに返す'
    case 'plan': return 'すべてに答えが出ました。章に組み立てる'
    case 'move': return `この問いは答えました。次は「${cut(s.q.text)}」`
    case 'answer': return `材料が${s.n}枚あります。分かったことを一文で書く`
    case 'weigh': return '探しても見つかりませんでした。分かる範囲で答えるか、確かめることを変える'
    case 'read': return `「${cut(s.lead.title)}」を読む`
    case 'pick': return `「${cut(s.title)}」から、使える所を選ぶ`
    case 'choose': return `手がかり${s.n}件から、読む1本を選ぶ`
    case 'seek': return s.gap ? `「${cut(s.gap.row)}」の「${cut(s.gap.q)}」が、まだありません` : s.again ? (s.check ? `「${cut(s.text)}」をもう一度探す。なければ「見つからない」にする` : 'もう一度探す。なければ、問いの言い方を変えてみる') : s.check ? `「${cut(s.text)}」を確かめる資料を探す` : '読む資料を探す'
  }
}
