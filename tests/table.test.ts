import { describe, expect, it } from 'vitest'
import { digest } from '../server/digest'
import { planPrompt } from '../server/plan'
import { practice } from '../server/practice'
import { newArticle } from '../src/article'
import { merge } from '../src/merge'
import { planColumns, UNUSED, updateCard } from '../src/model'
import { nextStep, stepLine } from '../src/next'
import { artId, dropSlot, newSlotId, openSlot, slotsOf, splitId } from '../src/slots'
import { addGrid, addRows, cellKey, cellOf, gaps, guess, linesOf, planFromTable, putIn, readGrid, removeRow, splitNames, tableEdge, tableNear, tableShift, tableTab, toggleRow } from '../src/tabledesk'
import type { Inquiry } from '../shared/types'

const birds = (): Inquiry => practice('2026-12-01T00:00:00.000Z').desks.find((d) => d.layout === 'table')!
const [q1, q2, q3] = ['practice-b1', 'practice-b2', 'practice-b3']
const [siju, mejiro, uguisu] = ['practice-r1', 'practice-r2', 'practice-r3']
const e = (n: number) => `practice-e${n}`
const all = (d: Inquiry) => Object.values(d.columns).flat().sort()
/** メジロの記事まで書いた机 */
const written = (): Inquiry => { const d = planFromTable(birds(), { rows: [mejiro] }); return { ...d, article: { ...newArticle(d), answer: '白い輪で見分ける' } } }

describe('表のマス', () => {
  it('1枚が2つの行に出る。空いているマスが分かる', () => {
    const d = birds()
    expect(cellOf(d, q1, mejiro)).toEqual([e(2), e(3)])
    expect(cellOf(d, q1, uguisu)).toEqual([e(3)])
    expect(gaps(d, q2).map((r) => r.text)).toEqual(['シジュウカラ'])
    expect(linesOf(d)).not.toContain(null)
  })
  it('つかんだ行だけを置き換え、ほかの行には残す', () => {
    const d = putIn(birds(), [e(3)], q1, siju, uguisu)
    expect(d.cards[e(3)].rows).toEqual([mejiro, siju])
    expect(all(d)).toEqual(all(birds()))
  })
  it('マスの中の位置に入る', () => {
    const d = putIn(birds(), [e(8)], q1, mejiro, undefined, 1)
    expect(cellOf(d, q1, mejiro)).toEqual([e(2), e(8), e(3)])
  })
  it('行を決めない所へ運ぶと、行が外れる', () => {
    const d = putIn(birds(), [e(5)], q2, null, uguisu)
    expect(d.cards[e(5)].rows).toBeUndefined()
    expect(linesOf(d)).toContain(null)
  })
  it('名前が1つだけ出てくる時だけ行を決める。含まれ合う名前は長い方を使う', () => {
    let d = addRows({ ...birds(), rows: [] }, splitNames('ハト、キジバト，スズメ\nハト'))
    expect(d.rows!.map((r) => r.text)).toEqual(['ハト', 'キジバト', 'スズメ'])
    const of = (text: string, title?: string) => guess({ ...d, cards: { ...d.cards, [e(8)]: { ...d.cards[e(8)], text, ...(title && { source: { resourceId: 'r', title } }) } } }, [e(8)]).cards[e(8)].rows?.map((r) => d.rows!.find((x) => x.id === r)!.text)
    expect(of('キジバトの声')).toEqual(['キジバト'])
    expect(of('スズメとハトの違い', 'スズメの図鑑')).toBeUndefined()
    expect(of('茶色い', 'スズメの図鑑')).toEqual(['スズメ'])
    expect(of('茶色い')).toBeUndefined()
  })
  it('行を消しても、材料は残る', () => {
    const d = removeRow(birds(), uguisu)
    expect(all(d)).toEqual(all(birds()))
    expect(d.cards[e(3)].rows).toEqual([mejiro])
    expect(d.cards[e(5)].rows).toBeUndefined()
  })
  it('まとめて行を付け外しする', () => {
    const d = toggleRow(birds(), [e(2), e(1)], uguisu)
    expect([d.cards[e(1)].rows, d.cards[e(2)].rows]).toEqual([[siju, uguisu], [mejiro, uguisu]])
    expect(toggleRow(d, [e(2), e(1)], uguisu).cards[e(1)].rows).toEqual([siju])
  })
  it('キーは見た目の通りに動き、すべての材料に届く', () => {
    const d = birds()
    expect(tableNear(d, e(1), 'down')).toBe(e(2))
    expect(tableNear(d, e(2), 'right')).toBe(e(4))
    expect(tableNear(d, e(5), 'down')).toBe(e(8))
    const moved = tableShift(d, e(4), 'down')
    expect(moved.cards[e(4)].rows).toEqual([uguisu])
    expect(tableShift(d, e(4), 'right').columns[q3]).toContain(e(4))
    expect(all(tableShift(d, e(8), 'up'))).toEqual(all(d))
  })
  it('次の一歩は空いているマスを指し、一度探した所は飛ばす', () => {
    const d = birds()
    expect(nextStep(d, q2)).toMatchObject({ kind: 'seek', gap: { row: 'シジュウカラ', q: '鳴き声' } })
    const sought = { ...d, chat: [{ id: 'm', role: 'user' as const, text: '「シジュウカラ：鳴き声」を確かめられる資料を探して', q: q2, mode: 'find' as const }] }
    expect(nextStep(sought, q2)).toEqual({ kind: 'answer', n: 2 })
    expect(stepLine(d)).toBeTruthy()
  })
})

describe('表のアプリの作法', () => {
  it('矢印とTabは、空いたマスにも止まる。端では動かない', () => {
    const d = birds()
    const gap = cellKey(q2, siju)
    expect(tableNear(d, e(1), 'right')).toBe(gap)
    expect(tableNear(d, gap, 'left')).toBe(e(1))
    expect(tableNear(d, gap, 'up')).toBeUndefined()
    expect(tableEdge(d, gap, false, false)).toBe(e(1))
    expect(tableTab(d, cellKey(q3, siju), false)).toBe(cellKey(q1, mejiro))
    expect(tableTab(d, cellKey(q1, siju), true)).toBeUndefined()
  })
  it('表計算の表を読む。引用符の中の改行を守り、表でない文は読まない', () => {
    expect(readGrid('\t声\t場所\r\nメジロ\t"チー\n""細い"""\t梅\r\n')).toEqual([['', '声', '場所'], ['メジロ', 'チー\n"細い"', '梅']])
    for (const t of ['一行だけ', '朝に見た\n昼に見た', 'a\tb', '\t声\nメジロ\tチー\t余り', '\t声\n\tチー', '\t声\nメジロ\tチー\nメジロ\tツー']) expect(readGrid(t)).toBeNull()
  })
  it('貼った表は、同じ名前の行と列に入る。2度貼っても増えない', () => {
    const d = birds()
    const grid = readGrid('\t鳴き声\t食べ物\nメジロ\tチー\t花の蜜\nスズメ\tチュン\t')!
    const a = addGrid(d, grid)
    expect([a.rows, a.cols, a.cards]).toEqual([1, 1, 3])
    expect(all(a.next)).toEqual(expect.arrayContaining(all(d)))
    const b = addGrid(a.next, grid)
    expect([b.rows, b.cols, b.cards]).toEqual([0, 0, 0])
  })
})

describe('同じ材料から、何本かの記事', () => {
  it('行の記事は問いごと、問いの記事は行ごとに章を並べる', () => {
    const one = planFromTable(birds(), { rows: [mejiro] })
    expect(one.plan!.chapters.map((c) => [c.title, c.cards])).toEqual([['見た目の特徴', [e(2), e(3)]], ['鳴き声', [e(4)]], ['見られる場所', [e(7)]]])
    expect(planColumns(one)[UNUSED]).toEqual([e(8)])
    expect(newArticle(one).title).toBe('メジロ')
    const across = planFromTable(birds(), { qs: [q2] })
    expect(across.plan!.chapters.map((c) => c.title)).toEqual(['メジロ', 'ウグイス'])
    expect(newArticle(across).title).toBe('鳴き声で比べる')
  })
  it('替えても、しまった記事と机は変わらない', () => {
    const d = written()
    const b = planFromTable(openSlot(d, newSlotId()), { qs: [q2] })
    expect(b.article).toBeUndefined()
    expect(slotsOf(b)).toHaveLength(2)
    const back = openSlot(b, '')
    expect([back.article, back.plan, back.columns, back.slot]).toEqual([d.article, d.plan, d.columns, undefined])
    expect(openSlot(back, b.slot!).plan).toEqual(b.plan)
  })
  it('中身のない記事はしまわない。消すと、残りの記事を開く', () => {
    const d = written()
    expect(openSlot(openSlot(d, newSlotId()), '')).toEqual(d)
    expect(dropSlot(planFromTable(openSlot(d, newSlotId()), { qs: [q2] })).article).toEqual(d.article)
    expect(dropSlot(d)).toEqual(birds())
  })
  it('一覧には両方が別のidで出る。最初の記事のidは、問いのidのまま', () => {
    const d = written()
    const other = planFromTable(openSlot(d, newSlotId()), { qs: [q2] })
    const got = digest({ ...other, article: { ...newArticle(other), answer: '声で分かる' } })
    expect([got, ...got.more!].map((x) => [x.item!.id, x.item!.title])).toEqual([[artId(other), '鳴き声で比べる'], [d.id, 'メジロ']])
    expect(splitId(artId(other))).toEqual([d.id, other.slot])
    expect(artId({ id: 'x'.repeat(36), slot: other.slot })).toMatch(/^[a-z0-9-]{8,64}$/)
    expect(digest(other).summary.article).toBe('メジロ')
    expect(digest(d).more).toBeUndefined()
  })
  it('2つのタブで別の記事を開いていても、両方の変更が残る', () => {
    const base = written()
    const mine = planFromTable(openSlot(base, newSlotId()), { qs: [q2] })
    const theirs = updateCard({ ...base, article: { ...base.article!, answer: '黄緑色と白い輪で見分ける' } }, e(8), { text: '直した文' })
    const { doc, clashes } = merge(base, mine, theirs)
    expect(clashes).toBe(0)
    expect(doc.slot).toBe(mine.slot)
    expect(doc.plan!.chapters.map((c) => c.title)).toEqual(['メジロ', 'ウグイス'])
    expect(openSlot(doc, '').article!.answer).toBe('黄緑色と白い輪で見分ける')
    expect(doc.cards[e(8)].text).toBe('直した文')
  })
  it('AIに渡すのは、範囲の材料だけ。行の名前も添える', () => {
    const { prompt } = planPrompt({ ...birds(), plan: { chapters: [], scope: { rows: [mejiro] } } }, { inquiryId: 'x', kind: 'outlines' })
    expect(prompt).toContain('「メジロ」だけを書く記事')
    expect(prompt).toContain('〈メジロ、ウグイス〉')
    expect(prompt).not.toContain('ネクタイ')
  })
})
