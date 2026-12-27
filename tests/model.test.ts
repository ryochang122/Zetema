import { describe, expect, it } from 'vitest'
import { INBOX, type Inquiry } from '../shared/types'
import * as m from '../src/model'

const base = (): Inquiry => {
  const c = (id: string) => ({ id, kind: 'memo' as const, text: id, createdAt: '' })
  return {
    id: 'x', rev: 1, title: '問い', premises: [], questions: [{ id: 'q1', text: 'A' }, { id: 'q2', text: 'B' }],
    columns: { q1: ['a', 'b'], q2: ['c'], inbox: ['d', 'e'] },
    cards: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((i) => [i, c(i)])), resources: [], chat: [], createdAt: '', updatedAt: '',
  }
}

describe('机の中身', () => {
  it('複数の材料を、列をまたいで順番のまま動かす', () => {
    const d = m.moveCards(base(), ['a', 'd'], 'q2', 1)
    expect(d.columns).toEqual({ q1: ['b'], q2: ['c', 'a', 'd'], inbox: ['e'] })
  })
  it('元の値を変えないので、取り消しに使える', () => {
    const d = base()
    const copy = structuredClone(d)
    m.moveCards(d, ['a'], 'q2')
    m.removeCards(d, ['a'])
    m.removeQuestion(d, 'q1')
    m.moveQuestion(d, 'q1', 1)
    expect(d).toEqual(copy)
  })
  it('問いを消しても材料は未整理に残る', () => {
    const d = m.removeQuestion(base(), 'q1')
    expect(d.columns).toEqual({ q2: ['c'], inbox: ['d', 'e', 'a', 'b'] })
    expect(Object.keys(d.cards)).toHaveLength(5)
  })
  it('資料の題名を変えると、切り出した材料の題名も変わる', () => {
    const d = base()
    const res = (id: string) => ({ id, type: 'web' as const, title: `元${id}`, url: `https://e.com/${id}`, addedAt: '' })
    d.resources = [res('r1'), res('r2')]
    d.cards.a.source = { resourceId: 'r1', title: '元r1', url: 'https://e.com/r1', quote: '文', page: 2 }
    d.cards.b.source = { resourceId: 'r2', title: '元r2' }
    const copy = structuredClone(d)
    const next = m.renameResource(d, 'r1', ' 新しい題名 ')
    expect(next.resources.map((r) => r.title)).toEqual(['新しい題名', '元r2'])
    expect(next.resources[0].url).toBe('https://e.com/r1')
    expect(next.cards.a.source).toEqual({ ...copy.cards.a.source, title: '新しい題名' })
    expect(next.cards.b.source?.title).toBe('元r2')
    expect(d).toEqual(copy)
    for (const same of ['', '  ', '元r1']) expect(m.renameResource(d, 'r1', same)).toBe(d)
  })
  it('ない列を指定されたら未整理に置く', () => {
    const [d, [id]] = m.addCards(base(), [{ kind: 'fact', text: 'x' }], 'gone')
    expect(d.columns[INBOX].at(-1)).toBe(id)
  })
  it('矢印キーは見た目の位置どおりに移る', () => {
    const d = base()
    expect(m.neighbor(d, 'b', 'right')).toBe('c')
    expect(m.neighbor(d, 'b', 'down')).toBe('d')
    expect(m.neighbor(d, 'd', 'up')).toBe('b')
    expect(m.neighbor(d, 'e', 'right')).toBeUndefined()
    expect(m.neighbor(d, null, 'down')).toBe('a')
  })
  it('キーで動かす時、端では隣の場所へ渡す', () => {
    expect(m.nudge(base(), 'b', 'down').columns.inbox).toEqual(['b', 'd', 'e'])
    expect(m.nudge(base(), 'b', 'right').columns.q2).toEqual(['c', 'b'])
    expect(m.nudge(base(), 'a', 'left')).toEqual(base())
  })
})

describe('文の扱い', () => {
  it('PDFの折り返しを取り、日本語には空白を残さない', () => {
    expect(m.cleanQuote('公益通報者\n保護法の\n 趣旨')).toBe('公益通報者保護法の趣旨')
    expect(m.cleanQuote('hello\nworld')).toBe('hello world')
    expect(m.cleanQuote('Keep\u0001the\u0001plant')).toBe('Keep the plant')
  })
  it('AIの返事から次の観点を分ける', () => {
    expect(m.splitAnswer('一つ目。\n\n二つ目。\n\n? 冬の温度は\n？ 土は何か')).toEqual({ paragraphs: ['一つ目。', '二つ目。'], ideas: ['冬の温度は', '土は何か'] })
    expect(m.refsOf('根拠は[協会](https://e.com/a)です')).toEqual([{ title: '協会', url: 'https://e.com/a' }])
    expect(m.splitAnswer('本当に?\nはい').ideas).toEqual([])
  })
})

describe('組み立てる', () => {
  const plan = () => m.planFromQuestions(base())
  const outline = (chapters: { title: string; cards: string[] }[]) => ({ id: 'o', title: '筋', why: '', chapters })
  it('前の版の保存データも、そのまま開ける', () => {
    expect(m.planColumns(base())).toEqual({ [m.UNUSED]: ['a', 'b', 'c', 'd', 'e'] })
    expect(m.planNeighbor(base(), null, 'down')).toBe('a')
    expect(m.removeCards(base(), ['a']).plan).toBeUndefined()
  })
  it('問いを章にする。章で動かしても、机の並びは変わらない', () => {
    const d = plan()
    const [one, two] = d.plan!.chapters
    expect(d.plan!.chapters.map((c) => [c.title, c.cards])).toEqual([['A', ['a', 'b']], ['B', ['c']]])
    expect(m.planColumns(d)[m.UNUSED]).toEqual(['d', 'e'])
    const copy = structuredClone(d)
    const next = m.moveToChapter(d, ['a', 'e'], two.id, 1)
    expect(m.planColumns(next)).toEqual({ [one.id]: ['b'], [two.id]: ['c', 'a', 'e'], [m.UNUSED]: ['d'] })
    expect(next.columns).toBe(d.columns)
    expect(d).toEqual(copy)
    expect(m.planColumns(m.moveToChapter(next, ['a'], m.UNUSED))[m.UNUSED]).toEqual(['a', 'd'])
    expect(m.planColumns(m.removeChapter(next, two.id))[m.UNUSED]).toEqual(['a', 'c', 'd', 'e'])
  })
  it('机で消した材料は、章からも消える', () => {
    expect(m.removeCards(plan(), ['a']).plan!.chapters[0].cards).toEqual(['b'])
  })
  it('筋を選び直しても、書いた結論と材料を失わない', () => {
    let d = plan()
    const [one, two] = d.plan!.chapters
    d = m.updateChapter(m.updateChapter(d, one.id, { conclusion: '一の結論' }), two.id, { conclusion: '二の結論' })
    const next = m.applyOutline(d, outline([{ title: '新しい章', cards: ['b', 'a', 'gone'] }, { title: '別の章', cards: ['d', 'a'] }]))
    expect(next.plan!.chapters.map((c) => [c.title, c.cards, c.conclusion])).toEqual([
      ['新しい章', ['b', 'a'], '一の結論'], ['別の章', ['d'], ''], ['B', ['c'], '二の結論'],
    ])
    expect(next.plan!.chapters[0].id).toBe(one.id)
    expect(Object.values(m.planColumns(next)).flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    // 何度選び直しても残る。
    const again = m.applyOutline(m.applyOutline(next, outline([{ title: 'x', cards: ['e'] }])), outline([{ title: 'y', cards: [] }]))
    expect(again.plan!.chapters.map((c) => c.conclusion).sort()).toEqual(['', '一の結論', '二の結論'])
  })
  it('矢印キーは、材料、結論の欄、次の章の順に進む', () => {
    const d = plan()
    const [one, two] = d.plan!.chapters
    const key = m.conclusionKey(one.id)
    expect(m.planNeighbor(d, 'b', 'down')).toBe(key)
    expect(m.planNeighbor(d, key, 'down')).toBe('c')
    expect(m.planNeighbor(d, 'c', 'left')).toBe('d')
    expect(m.planNeighbor(d, 'd', 'right')).toBe('a')
    expect(m.planColumns(m.planNudge(d, 'b', 'down'))[two.id]).toEqual(['b', 'c'])
    expect(m.planColumns(m.planNudge(d, 'c', 'up'))[one.id]).toEqual(['a', 'b', 'c'])
    expect(m.planColumns(m.planNudge(d, 'd', 'right'))[one.id]).toEqual(['a', 'b', 'd'])
    expect(m.planNudge(d, key, 'down').plan!.chapters.map((c) => c.title)).toEqual(['B', 'A'])
    expect(m.planNudge(d, key, 'up')).toBe(d)
  })
})
