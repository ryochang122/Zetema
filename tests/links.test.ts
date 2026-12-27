import { describe, expect, it } from 'vitest'
import type { Inquiry, Link } from '../shared/types'
import { buildPrompt } from '../server/ai'
import { putBack, track } from '../src/bin'
import * as l from '../src/links'
import { merge } from '../src/merge'
import * as m from '../src/model'

const card = (id: string, kind: 'fact' | 'memo' = 'fact') => ({ id, kind, text: `${id}の文`, createdAt: '' })
const base = (): Inquiry => ({
  id: 'x', rev: 1, title: '問い', premises: [], questions: [{ id: 'q1', text: '一つ目' }, { id: 'q2', text: '二つ目' }],
  columns: { q1: ['a', 'b', 'n', 'm'], q2: ['c'], inbox: [] },
  cards: { a: card('a'), b: card('b'), n: card('n', 'memo'), m: card('m', 'memo'), c: card('c') },
  resources: [], chat: [], createdAt: '', updatedAt: '',
})
const tie = (d: Inquiry, ...pairs: [string, string][]) => pairs.reduce((x, [a, b]) => l.addLink(x, a, b)[0], d)
const pairs = (d: Inquiry) => (d.links ?? []).map((x) => x.a + x.b)

describe('問いの板', () => {
  it('前の版の保存データも、そのまま開ける', () => {
    expect(l.cardsOn(base(), 'q1')).toEqual(['a', 'b', 'n', 'm'])
    expect(l.linksOn(base(), 'q1')).toEqual([])
  })
  it('自分の文とつなぐ線は材料から考察へ向き、同じ組の線は増えない', () => {
    const d = tie(base(), ['n', 'a'], ['a', 'n'], ['a', 'a'])
    expect(pairs(d)).toEqual(['an'])
    expect(l.ideasOn(d, 'q1')).toEqual(['n'])
    expect(l.isIdea(l.updateLinks(d, [d.links![0].id], { heads: 'none' }), l.updateLinks(d, [d.links![0].id], { heads: 'none' }).links!, 'n')).toBe(false)
  })
  it('考察から考察へたどれ、輪になった線でも止まる', () => {
    const d = tie(base(), ['a', 'n'], ['n', 'm'])
    expect([...l.rootsOf(d.links!, 'm')]).toEqual(['n', 'a'])
    const ring = { ...d, links: [...d.links!, { id: 'z', a: 'm', b: 'n' }] }
    expect(l.rootsOf(ring.links, 'm').size).toBe(3)
    expect(Object.keys(l.arrange(ring, 'q1', () => 100))).toHaveLength(4)
  })
  it('端を付け替える。同じ相手への線がもうある時は変えない', () => {
    const d = tie(base(), ['a', 'n'], ['b', 'n'])
    const [x] = d.links as Link[]
    expect(l.relink(d, x.id, 'a', 'b')).toBe(d)
    expect(l.relink(d, x.id, 'a', 'n')).toBe(d)
    expect(pairs(l.relink(d, x.id, 'b', 'm'))).toEqual(['am', 'bn'])
  })
  it('材料を消すと線と置き場所も消え、ゴミ箱から戻すと元に戻る', () => {
    const d = l.setPos(tie(base(), ['a', 'n']), 'q1', { a: { x: 5, y: 6 } })
    const gone = track(d, m.removeCards(d, ['a']))
    expect(gone.links).toEqual([])
    expect(gone.boards!.q1.pos.a).toBeUndefined()
    const back = putBack(gone, gone.removed![0].id)
    expect(pairs(back)).toEqual(['an'])
    expect(back.boards!.q1.pos.a).toEqual({ x: 5, y: 6 })
  })
  it('問いを消して戻しても、板の並びが残る', () => {
    const d = l.setPos(base(), 'q1', { a: { x: 5, y: 6 } })
    const gone = track(d, m.removeQuestion(d, 'q1'))
    expect(gone.boards).toEqual({})
    expect(putBack(gone, gone.removed![0].id).boards!.q1.pos.a).toEqual({ x: 5, y: 6 })
  })
  it('写すと、中の線も一緒に写る', () => {
    const [d, made] = l.duplicate(l.setPos(tie(base(), ['a', 'n'], ['b', 'n']), 'q1', { a: { x: 0, y: 0 } }), 'q1', ['a', 'n'], 10, 10)
    expect(d.links).toHaveLength(3)
    expect(d.links!.at(-1)).toMatchObject({ a: made.a, b: made.n })
    expect(d.boards!.q1.pos[made.a]).toEqual({ x: 10, y: 10 })
  })
  it('借りた材料は元の問いに残り、移すと借りた印は数えない', () => {
    const d = l.borrow(base(), 'q1', ['c'])
    expect(l.cardsOn(d, 'q1')).toContain('c')
    expect(d.columns.q2).toEqual(['c'])
    expect(l.cardsOn(m.moveCards(d, ['c'], 'q1'), 'q1').filter((x) => x === 'c')).toHaveLength(1)
    expect(l.cardsOn(l.giveBack(d, 'q1', ['c']), 'q1')).not.toContain('c')
  })
  it('考察だけを並べ替え、ほかの材料の場所は変えない', () => {
    const d = tie(base(), ['a', 'n'], ['b', 'm'])
    expect(l.orderIdeas(d, 'q1', ['m', 'n']).columns.q1).toEqual(['a', 'b', 'm', 'n'])
  })
  it('章にする。もう一度しても章は増えず、足した材料と別の章の材料は残る', () => {
    let d = tie(base(), ['a', 'n'])
    d = { ...d, questions: d.questions.map((q) => (q.id === 'q1' ? { ...q, answer: '答え' } : q)) }
    const one = l.toChapter(d, 'q1')
    expect(one.doc.plan!.chapters).toMatchObject([{ title: '一つ目', cards: ['a', 'n'], conclusion: '答え', from: 'q1' }])
    const two = l.toChapter(m.moveToChapter(one.doc, ['c'], one.id), 'q1')
    expect(two.doc.plan!.chapters).toHaveLength(1)
    expect(two.doc.plan!.chapters[0].cards).toEqual(['a', 'n', 'c'])
    const other = l.toChapter(l.borrow(tie(two.doc, ['a', 'c']), 'q2', ['a', 'n']), 'q2')
    expect(other.doc.plan!.chapters[0].cards).toEqual(['a', 'n', 'c'])
    expect(other.left).toBeGreaterThan(0)
  })
  it('並べると、つながりの有無と枚数によらず重ならない', () => {
    let d = base()
    for (let i = 0; i < 40; i++) [d] = m.addCards(d, [{ kind: i % 5 ? 'fact' : 'memo', text: String(i) }], 'q1')
    const ids = d.columns.q1.slice(4)
    ids.forEach((id, i) => { if (i % 5 && i % 7) d = l.addLink(d, id, ids[i - (i % 5)])[0] })
    ;[[0, 5], [5, 10], [10, 25]].forEach(([a, b]) => { d = l.addLink(d, ids[a], ids[b])[0] })
    const H = (id: string) => 90 + (ids.indexOf(id) % 6) * 40
    const put = l.arrange(d, 'q1', H)
    const all = Object.entries(put).map(([id, p]) => ({ ...p, w: l.W, h: H(id) }))
    expect(all).toHaveLength(44)
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h).toBe(true)))
  })
  it('重なった時だけ、空いている所へずらす', () => {
    const box = (x: number, y: number) => ({ x, y, w: 300, h: 100 })
    expect(l.settle([box(0, 0)], [box(400, 0)])).toEqual({ x: 0, y: 0 })
    const d = l.settle([box(0, 0)], [box(0, 60), box(0, -160)])
    expect(Math.abs(d.x) + Math.abs(d.y)).toBeGreaterThan(0)
  })
  it('二つのタブで引いた線を両方残し、相手が消した材料への線は残さない', () => {
    const b = tie(base(), ['a', 'n'])
    const mine = tie(b, ['b', 'm'])
    const theirs = { ...m.removeCards(tie(b, ['b', 'm']), ['a']), rev: 2 }
    expect(pairs(merge(b, mine, theirs).doc)).toEqual(['bm'])
  })
  it('AIには、引いた線と今の小さな問いも渡す', () => {
    const d = l.updateLinks(tie(base(), ['a', 'n']), [], {})
    const text = buildPrompt({ ...d, links: d.links!.map((x) => ({ ...x, label: '食い違う' })) }, '聞く', ['a', 'n'], undefined, 'q1')
    expect(text).toContain('# 今、考えている小さな問い\n一つ目')
    expect(text).toContain('- 「aの文」 → 「nの文」（考察の根拠、食い違う）')
  })
})
