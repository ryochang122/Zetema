import { describe, expect, it } from 'vitest'
import type { Inquiry } from '../shared/types'
import { readJa, readAssist } from '../server/assist'
import { sizeOf, wrapJpeg } from '../server/ocr'
import { addChecks, assign, bigAnswer, changed, checkOf, markSeen, progress, setBigAnswer, updateCheck } from '../src/checks'
import { keyOf, leadsOf } from '../src/leads'
import { foreign, paras, split } from '../src/paras'

const desk = (p: Partial<Inquiry> = {}) => ({
  id: 'd', title: '大きな問い', premises: [], resources: [], chat: [],
  questions: [{ id: 'q1', text: '一つ目の問い' }, { id: 'q2', text: '二つ目の問い' }],
  cards: { a: { id: 'a', kind: 'memo', text: 'あ' }, b: { id: 'b', kind: 'memo', text: 'い' } },
  columns: { q1: ['a'], q2: ['b'], inbox: [] }, ...p,
} as unknown as Inquiry)
const check = (d: Inquiry, i: number) => d.questions[0].checks![i].id

describe('確かめること', () => {
  it('材料か「見つからない」で埋まる。同じ文は足さない', () => {
    let d = addChecks(desk(), 'q1', ['温度', '日差し', '温度', ' '])
    expect(progress(d, 'q1')).toEqual({ all: 2, done: 0, ready: false })
    d = assign(d, ['a'], 'q1', check(d, 0))
    d = updateCheck(d, 'q1', check(d, 1), { none: true })
    expect(progress(d, 'q1').ready).toBe(true)
  })
  it('別の問いの材料は移し、1枚は1つにだけ当てる', () => {
    let d = addChecks(desk(), 'q1', ['温度', '日差し'])
    d = assign(assign(d, ['b'], 'q1', check(d, 0)), ['b'], 'q1', check(d, 1))
    expect(d.columns.q1).toContain('b')
    expect(d.columns.q2).not.toContain('b')
    expect(checkOf(d, 'b')?.n).toBe(2)
    expect(d.questions[0].checks![0].cards).toEqual([])
  })
})

describe('大きな問い', () => {
  it('答えが変わった問いだけを知らせ、見直すと消える', () => {
    const d = desk({ questions: [{ id: 'q1', text: '一', answer: '答え' }, { id: 'q2', text: '二' }] as Inquiry['questions'] })
    expect(changed(d).map((q) => q.id)).toEqual(['q1'])
    expect(changed(markSeen(d))).toEqual([])
    expect(bigAnswer(setBigAnswer(d, '今の答え'))).toBe('今の答え')
  })
})

describe('手がかり', () => {
  it('同じページを一つに数え、扱いと資料を引き継ぐ', () => {
    expect(keyOf('https://www.a.jp/x/?utm_source=z')).toBe(keyOf('https://a.jp/x'))
    const chat = [
      { id: '1', role: 'user', text: '「一つ目の問い」を調べて' },
      { id: '2', role: 'ai', text: '[論文A](https://a.jp/x)は、下限の温度を書いています。\n[論文B](https://b.jp/y)もあります。' },
      { id: '3', role: 'ai', text: '[論文A](https://www.a.jp/x/)をもう一度。' },
    ] as Inquiry['chat']
    const l = leadsOf(desk({ chat, leads: { [keyOf('https://b.jp/y')]: { state: 'later' } } } as Partial<Inquiry>))
    expect(l.map((x) => [x.title, x.state])).toEqual([['論文A', 'new'], ['論文B', 'later']])
    expect(l[0].q).toBe('q1')
  })
})

describe('段落', () => {
  const at = (t: string, y: number) => ({ t, x: 0.1, y, w: 0.8, h: 0.02 })
  it('行をつなぎ、離れた所で分け、行番号だけの段落は外す', () => {
    expect(paras([at('Learning is a con-', 0.1), at('structive process that goes on', 0.13), at('for years.', 0.16), at('Next one here', 0.25), at('goes on too.', 0.28), at('12', 0.5)])).toEqual(['Learning is a constructive process that goes on for years.', 'Next one here goes on too.'])
  })
  it('長い段落を文で分けても、文字は減らない。略語では切らない', () => {
    const t = Array.from({ length: 30 }, (_, i) => `Chi et al. (2005) found effect number ${i} in the data.`).join(' ')
    const got = split(t)
    expect(got.length).toBeGreaterThan(2)
    expect(got.join(' ')).toBe(t)
    expect(got.every((x) => x.startsWith('Chi'))).toBe(true)
  })
  it('日本語の資料は、訳す対象にしない', () => {
    expect(foreign(['Learning of complex material. '.repeat(10)])).toBe(true)
    expect(foreign(['これは日本語の資料です。AI and LLM. '.repeat(20)])).toBe(false)
  })
})

describe('AIの返事と写真', () => {
  it('形の合わない返事は使わない', () => {
    expect(readAssist('checks', { checks: [] }, () => 'x')).toBeUndefined()
    expect(readAssist('gap', { fit: 'ok', why: '合う', titles: ['別の題'], next: [] }, () => 'x')).toEqual({ gap: { fit: 'ok', why: '合う', titles: [], next: [] } })
    expect(readAssist('map', { points: [{ text: '論点', why: '', links: [{ title: 'x', url: 'javascript:alert(1)' }] }], note: '' }, () => 'x')?.points?.[0].links).toEqual([])
    expect(readJa({ items: [{ n: 2, ja: '二' }, { n: 9, ja: '九' }] }, 2)).toEqual(['', '二'])
  })
  it('写真の大きさを読み、1ページのPDFに包む', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 200, 0, 100, 1, 1, 0x11, 0])
    expect(sizeOf(jpeg)).toEqual([100, 200])
    expect(Buffer.from(wrapJpeg(jpeg)).toString('latin1')).toMatch(/MediaBox \[0 0 36.00 72.00\]/)
  })
})
