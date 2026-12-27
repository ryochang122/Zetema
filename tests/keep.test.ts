import { mkdtemp, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { INBOX, type Inquiry } from '../shared/types'
import { Store } from '../server/store'
import { putBack, track } from '../src/bin'
import { merge } from '../src/merge'
import { addCards, addChapter, addQuestion, addResource, moveCards, moveChapter, moveToChapter, removeCards, removeChapter, removeQuestion, updateCard, updateChapter } from '../src/model'

const empty = (): Inquiry => ({ id: 'desk-0001', rev: 3, title: '問い', premises: [], questions: [], columns: { [INBOX]: [] }, cards: {}, resources: [], chat: [], createdAt: '2026-01-01', updatedAt: '2026-01-02' })
/** 問い2つ、材料3枚、章2つ、資料1件 */
function full() {
  let d = empty()
  let q1, q2, ids, k1, k2
  ;[d, q1] = addQuestion(d, '一つ目')
  ;[d, q2] = addQuestion(d, '二つ目')
  ;[d, ids] = addCards(d, ['甲', '乙', '丙'].map((text) => ({ kind: 'memo' as const, text })), q1)
  ;[d, k1] = addChapter(d, '章1')
  ;[d, k2] = addChapter(d, '章2')
  d = updateChapter(moveToChapter(d, [ids[0]], k1), k1, { conclusion: '結論1' })
  d = addResource(d, { id: 'res-00001', type: 'web', title: '資料', addedAt: '2026-01-01' })
  return { d, q1, q2, ids, k1, k2 }
}
/** すべての材料が、ちょうど一つの置き場にある */
const whole = (d: Inquiry) => expect(Object.values(d.columns).flat().sort()).toEqual(Object.keys(d.cards).sort())

describe('二つのタブの変更を合わせる', () => {
  it('分かれる前の中身がない控えでも、どちらの文も、消した印も残る', () => {
    const { d, q1, ids } = full()
    const old = addCards(d, [{ kind: 'memo', text: '前の画面で足した' }], q1)[0]
    const now = { ...updateCard(addCards(d, [{ kind: 'memo', text: '新しい画面で足した' }], q1)[0], ids[0], { text: '直した甲' }), rev: 9, removed: [{ id: 'x', at: '', kind: 'resource' as const, resource: d.resources[0] }] }
    const { doc } = merge({} as Inquiry, old, now)
    const all = JSON.stringify(doc)
    for (const t of ['前の画面で足した', '新しい画面で足した', '直した甲']) expect(all).toContain(t)
    expect(doc.removed).toHaveLength(1)
    expect(doc.rev).toBe(9)
    whole(doc)
  })
  it('別々に足した材料が、どちらも残る', () => {
    const { d, q1 } = full()
    const mine = addCards(d, [{ kind: 'memo', text: '手元' }], q1)[0]
    const theirs = { ...addCards(d, [{ kind: 'memo', text: '相手' }], q1)[0], rev: 4 }
    const { doc, clashes } = merge(d, mine, theirs)
    expect(Object.values(doc.cards).map((c) => c.text)).toEqual(expect.arrayContaining(['手元', '相手', '甲', '乙', '丙']))
    expect([clashes, doc.rev]).toEqual([0, 4])
    whole(doc)
  })
  it('同じ文を両方で直した時は、手元の文を残し、相手の文をメモに置く', () => {
    const { d, ids } = full()
    const { doc, clashes } = merge(d, updateCard(d, ids[0], { text: '手元の甲' }), updateCard(d, ids[0], { text: '相手の甲' }))
    expect(doc.cards[ids[0]].text).toBe('手元の甲')
    expect(clashes).toBe(1)
    expect(doc.columns[INBOX].map((id) => doc.cards[id].text)).toEqual(['別のタブで書いた文：相手の甲'])
    whole(doc)
  })
  it('書き途中の文は、食い違いに数えない', () => {
    const { d, ids } = full()
    expect(merge(d, updateCard(d, ids[0], { text: '甲の続きまで' }), updateCard(d, ids[0], { text: '甲の続き' })).clashes).toBe(0)
  })
  it('片方で消し、もう片方で直した材料は残す。直していなければ消える', () => {
    const { d, ids } = full()
    const { doc } = merge(d, removeCards(d, [ids[0], ids[1]]), updateCard(d, ids[0], { text: '直した甲' }))
    expect(doc.cards[ids[0]].text).toBe('直した甲')
    expect(doc.cards[ids[1]]).toBeUndefined()
    whole(doc)
  })
  it('同じ材料を別の場所へ動かしても、二重にならない', () => {
    const { d, q2, ids, k2 } = full()
    const { doc } = merge(d, moveToChapter(moveCards(d, [ids[0]], q2), [ids[0]], k2), moveCards(d, [ids[0]], INBOX))
    whole(doc)
    expect(doc.plan!.chapters.flatMap((c) => c.cards)).toEqual([ids[0]])
  })
  it('片方の並べ替えと、もう片方の追加が両立する', () => {
    const { d, k1, k2 } = full()
    const [more, k3] = addChapter(d, '章3')
    for (const [a, b] of [[moveChapter(d, k2, 0), more], [more, moveChapter(d, k2, 0)]]) {
      const ids = merge(d, a, b).doc.plan!.chapters.map((c) => c.id)
      expect(ids.filter((x) => x !== k3)).toEqual([k2, k1])
      expect(ids).toContain(k3)
    }
  })
  it('問いを消した列にもう片方が材料を足しても、材料はなくならない', () => {
    const { d, q2 } = full()
    whole(merge(d, removeQuestion(d, q2), addCards(d, [{ kind: 'memo', text: '足した' }], q2)[0]).doc)
  })
})

describe('机のゴミ箱', () => {
  it('材料を消して戻すと、列と章も元の通り', () => {
    const { d, ids } = full()
    const cut = track(d, removeCards(d, [ids[0]]))
    expect(cut.removed).toHaveLength(1)
    const back = putBack(cut, cut.removed![0].id)
    expect(back.cards).toEqual(d.cards)
    expect(back.plan!.chapters[0].cards).toEqual([ids[0]])
    expect(back.removed).toEqual([])
    whole(back)
  })
  it('結論のある章と、問いと、資料を戻せる', () => {
    const { d, q1, ids, k1 } = full()
    let x = track(d, removeChapter(d, k1))
    x = track(x, removeQuestion(x, q1))
    x = track(x, { ...x, resources: [] })
    expect(x.removed!.map((r) => r.kind)).toEqual(['chapter', 'question', 'resource'])
    for (const r of x.removed!) x = putBack(x, r.id)
    expect(x.plan!.chapters.find((c) => c.id === k1)).toMatchObject({ conclusion: '結論1', cards: [ids[0]] })
    expect(x.columns[q1]).toEqual(ids)
    expect(x.questions).toEqual(d.questions)
    expect(x.plan!.chapters.map((c) => c.id)).toEqual(d.plan!.chapters.map((c) => c.id))
    expect(x.resources).toEqual(d.resources)
    whole(x)
  })
  it('消していない変更と、空のメモは控えない', () => {
    const { d, ids, q2 } = full()
    expect(track(d, moveCards(d, [ids[0]], q2)).removed).toBeUndefined()
    const [blank, [id]] = addCards(d, [{ kind: 'memo', text: '' }])
    expect(track(blank, removeCards(blank, [id])).removed).toBeUndefined()
  })
  it('消した記事のブロックを、元の場所に戻せる。書き直しは控えない', () => {
    const parts = ['一', '二', '三'].map((html, i) => ({ id: `p${i}`, type: 'p' as const, html }))
    const a = { ...full().d, article: { title: '', answer: '', checkedAt: '', parts, todos: [], from: {} } } as Inquiry
    const cut = track(a, { ...a, article: { ...a.article!, parts: [parts[0], parts[2]] } })
    expect(putBack(cut, cut.removed![0].id).article!.parts).toEqual(parts)
    expect(track(a, { ...a, article: { ...a.article!, parts: [{ ...parts[0], html: '一二' }, parts[2]] } }).removed).toBeUndefined()
  })
})

describe('しまう、ゴミ箱', () => {
  const store = async () => { const s = new Store(await mkdtemp(join(tmpdir(), 'keep-'))); await s.init(); return s }
  it('しまっても、中身、番号、更新日は変わらない', async () => {
    const s = await store()
    const d = await s.create('しまう問い')
    const was = await readFile(join(s.root, 'inquiries', `${d.id}.json`), 'utf8')
    await s.patchShelf({ [d.id]: { archivedAt: '2026-02-01T00:00:00Z' } })
    expect((await s.list())[0]).toMatchObject({ id: d.id, archivedAt: '2026-02-01T00:00:00Z' })
    await s.patchShelf({ [d.id]: { archivedAt: null } })
    expect((await s.list())[0].archivedAt).toBeUndefined()
    expect(await readFile(join(s.root, 'inquiries', `${d.id}.json`), 'utf8')).toBe(was)
  })
  it('消すとゴミ箱に出て、しまった印ごと元に戻る', async () => {
    const s = await store()
    const d = await s.create('消す問い')
    await s.patchShelf({ [d.id]: { archivedAt: '2026-02-01T00:00:00Z', theme: { name: '植物', by: 'me' } } })
    await s.trash(d.id)
    expect(await s.list()).toEqual([])
    expect(await s.trashed()).toMatchObject([{ id: d.id, title: '消す問い', archivedAt: '2026-02-01T00:00:00Z' }])
    await s.restore(d.id)
    expect(await s.trashed()).toEqual([])
    expect((await s.shelf())[d.id]).toEqual({ archivedAt: '2026-02-01T00:00:00Z', theme: { name: '植物', by: 'me' } })
    expect(await s.get(d.id)).toEqual(d)
  })
  it('前の版で消した、日時の記録がない問いも、ゴミ箱に出て戻せる', async () => {
    const s = await store()
    const d = await s.create('前の版の問い')
    await rename(join(s.root, 'inquiries', `${d.id}.json`), join(s.root, 'trash', `${d.id}.json`))
    const [x] = await s.trashed()
    expect(Date.now() - Date.parse(x.trashedAt!)).toBeLessThan(60_000)
    await s.restore(d.id)
    expect((await s.list()).map((x) => x.id)).toEqual([d.id])
  })
  it('同じidの問いがある時は、上書きせず断る', async () => {
    const s = await store()
    const d = await s.create('今の問い')
    await writeFile(join(s.root, 'trash', `${d.id}.json`), JSON.stringify({ ...d, title: '古い' }))
    await expect(s.restore(d.id)).rejects.toThrow('もう一覧に')
    expect((await s.get(d.id)).title).toBe('今の問い')
  })
})
