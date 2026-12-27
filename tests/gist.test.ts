import { describe, expect, it } from 'vitest'
import type { Card, Inquiry } from '../shared/types'
import { beside, gistOf, near, opensFor, pathTo, restKey, seenColumns, shift, swap } from '../src/gist'

const kinds: Record<string, Card['kind']> = { top: 'memo', sub: 'memo', solo: 'memo' }
const ids = ['a', 'b', 'c', 'eg', 'solo', 'sub', 'top', 'idle']
const doc = {
  id: 'd', rev: 1, title: '', premises: [], questions: [{ id: 'q', text: 'Q' }, { id: 'p', text: 'P' }],
  columns: { q: ids, p: ['x'], inbox: [] },
  cards: Object.fromEntries([...ids, 'x'].map((id) => [id, { id, kind: kinds[id] ?? 'view', text: id, createdAt: '' }])),
  // b → sub → top、a → b（くわしく）、b → eg（例）、a → solo、c → top（食い違う）
  links: [['b', 'sub'], ['sub', 'top'], ['a', 'b', 'くわしく'], ['b', 'eg', '例'], ['a', 'solo'], ['c', 'top', '食い違う']].map(([a, b, label], i) => ({ id: `l${i}`, a, b, ...(label && { label }) })),
  resources: [], chat: [], createdAt: '', updatedAt: '',
} as unknown as Inquiry

describe('分かったことが見える列', () => {
  it('考察から考えた考察を先に出し、件数は根拠だけを数える', () => {
    const g = gistOf(doc, 'q', [], [])!
    expect(g.tops.map((l) => l.id)).toEqual(['top', 'solo'])
    expect(g.tops[0].count).toEqual({ ideas: 1, cards: 3, against: 1 })
    expect(g.tops[0].under).toEqual(['sub'])
    expect(g.rest.map((l) => l.id)).toEqual(['idle'])
  })
  it('考察がない列と、すべて並べると決めた列は、まとめない', () => {
    expect(gistOf(doc, 'p', [], [])).toBeNull()
    expect(gistOf(doc, 'q', [], ['q'])).toBeNull()
  })
  it('開くと、元になった材料と例を分けて見せる。2回目に出る材料は、写しとして扱う', () => {
    const open = ['q/top', 'q/top/sub', 'q/top/sub/b', 'q/solo']
    const g = gistOf(doc, 'q', open, [])!
    const b = g.tops[0].groups[0].leaves[0].groups[0].leaves[0]
    expect(b.groups.map((x) => [x.title, x.leaves.map((l) => l.id)])).toEqual([['元になった材料', ['a']], ['例', ['eg']]])
    expect(g.tops[1].groups[0].leaves[0]).toMatchObject({ id: 'a', main: false })
    expect(seenColumns(doc, open, []).q).toEqual(['top', 'sub', 'b', 'a', 'eg', 'c', 'solo'])
  })
  it('畳んだ材料までの道を返す', () => {
    expect(pathTo(doc, 'eg', [], [])).toEqual(['q/top', 'q/top/sub', 'q/top/sub/b'])
    expect(pathTo(doc, 'idle', [], [])).toEqual([restKey('q')])
    expect(pathTo(doc, 'top', [], [])).toEqual([])
    expect(pathTo(doc, 'x', [], [])).toEqual([])
  })
  it('矢印は見えている物だけをたどる。畳んだ中からは列の先頭へ移る', () => {
    expect(near(doc, 'top', 'down', [], [])).toBe('solo')
    expect(near(doc, 'top', 'right', [], [])).toBe('x')
    expect(near(doc, 'a', 'down', [], [])).toBe('top')
  })
  it('考察は、同じ段の考察とだけ入れ替わる', () => {
    expect(beside(doc, 'q', 'top', 1)).toBeUndefined()
    expect(shift(doc, 'top', 'down', [], [])).toBe(doc)
    expect(swap(doc, 'q', 'a', 'idle').columns.q).toEqual(['idle', 'b', 'c', 'eg', 'solo', 'sub', 'top', 'a'])
    expect(shift(doc, 'solo', 'right', [], []).columns.p).toContain('solo')
  })
  it('考察が輪になっていても、見失わず、止まらない', () => {
    const loop = { ...doc, links: [['top', 'sub'], ['sub', 'top']].map(([a, b], i) => ({ id: `m${i}`, a, b })) } as Inquiry
    const g = gistOf(loop, 'q', ['q/sub', 'q/sub/top'], [])!
    expect(g.tops.map((l) => l.id)).toEqual(['sub'])
  })
  it('新しく入った材料が、使っていない材料に入る時は開く', () => {
    const next = { ...doc, columns: { ...doc.columns, q: [...ids, 'x'], p: [] } }
    expect(opensFor(doc, next)).toEqual([restKey('q')])
    expect(opensFor(doc, doc)).toEqual([])
  })
})
