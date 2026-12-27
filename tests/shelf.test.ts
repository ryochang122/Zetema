// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Due, FileChange, Inquiry, Seg, ShelfEntry, ShelfItem } from '../shared/types'
import { createApp } from '../server/app'
import { diffQuote, digest } from '../server/digest'
import { ASK_MAX, askPrompt, duePrompt, readDues, readReply, readThemes, themePrompt } from '../server/shelf'
import { Store } from '../server/store'
import { PAST_MAX, pastOf, patchArticle, words } from '../src/article'
import { addMonth, byTheme, cameOn, isDue, reasonsOf, related, sorted, toReview } from '../src/review'
import { find, fold, index, snippet } from '../src/search'
import { applyRecast, HEAD } from '../src/recast'

const seg = (id: string, part: string, kind: Seg['kind'], text: string, under?: string): Seg => ({ id, part, kind, text, under })
const item = (id: string, more: Partial<ShelfItem> = {}): ShelfItem => ({ id, title: id, answer: '', checkedAt: '2026-10-01T03:00:00Z', updatedAt: '2026-10-01T03:00:00Z', todos: [], sources: [], ...more })
const doc = (answer = '前の答え', more: Partial<Inquiry> = {}): Inquiry => ({
  id: 'inquiry-1', rev: 1, title: '問い', premises: [], questions: [], columns: { inbox: [] }, cards: {}, resources: [], chat: [], createdAt: '', updatedAt: '2026-10-01T00:00:00Z',
  article: { title: '記事', answer, checkedAt: '2026-10-01T00:00:00Z', parts: [], todos: [], from: {} }, ...more,
})

describe('手元の検索', () => {
  const segs = index([
    seg('a', 'title', 'title', 'アロカシアの冬越し'), seg('a', 'answer', 'answer', '冬は乾いて3日後に水をやる'), seg('a', 'p1', 'p', '夜のデータセンターは１０℃まで下がる', '温度'),
    seg('b', 'title', 'title', '注文一覧が遅い'), seg('b', 'p1', 'p', 'PostgreSQLの索引を使う'), seg('b', 't', 'table', '項目 値\n顧客 1.9秒'),
  ])
  const ids = (q: string) => find(segs, q).map((h) => h.id)
  it('全角と半角、ひらがなとカタカナ、大文字と小文字、伸ばす音の違いを吸収する', () => {
    expect(fold('ﾃﾞｰﾀ　ＡＢＣ')).toBe(fold('データ abc'))
    expect(ids('あろかしあ')).toEqual(['a'])
    expect(ids('ｱﾛｶｼｱ')).toEqual(['a'])
    expect(ids('ｐｏｓｔｇｒｅｓｑｌ')).toEqual(['b'])
    expect(ids('10℃')).toEqual(['a'])
    expect(ids('デタセンタ')).toEqual(['a'])
  })
  it('表も探し、違う段落に分かれた言葉も見つけ、ない言葉では出さない', () => {
    expect(ids('顧客')).toEqual(['b'])
    expect(find(segs, '顧客')[0].segs[0].part).toBe('t')
    expect(ids('アロカシア 3日')).toEqual(['a'])
    expect(ids('確定申告')).toEqual([])
    expect(ids('  ')).toEqual([])
  })
  it('うろ覚えの文でも、近い記事を出す', () => expect(ids('アロカシアの冬の水やりっていつだっけ')[0]).toBe('a'))
  it('合った所に、元の文字のまま印を付ける', () => {
    expect(snippet('夜のﾃﾞｰﾀを見る', 'でーた').filter((x) => x.hit).map((x) => x.t).join('')).toBe('ﾃﾞｰﾀ')
    expect(snippet('あ'.repeat(200) + '冬', '冬').at(-1)).toEqual({ t: '冬', hit: true })
  })
})

describe('見直す理由', () => {
  const now = new Date(2027, 3, 2, 9)
  const due = (more: Partial<Due>): Due => ({ id: 'd', text: '間隔を戻す', createdAt: new Date(2026, 11, 1).toISOString(), ...more })
  it('時期は、来た日から出し、確かめた後は次の年まで出さない', () => {
    expect(cameOn(due({ month: 4 }), now)).toBe('2027-04-01')
    expect(cameOn(due({ month: 5 }), now)).toBe('2026-05-01')
    expect(isDue(due({ month: 4 }), new Date(2026, 11, 24).toISOString(), now)).toBe(true)
    expect(isDue(due({ month: 4 }), new Date(2027, 3, 1, 8).toISOString(), now)).toBe(false)
    expect(isDue(due({ month: 5 }), new Date(2026, 3, 1).toISOString(), now)).toBe(false) // 決める前の時期
    expect(isDue(due({ month: 4 }), new Date(2027, 3, 1, 8).toISOString(), new Date(2028, 3, 1))).toBe(true)
  })
  it('日付は、このパソコンの暦の日の変わり目で比べる', () => {
    const d = due({ date: '2027-04-02' })
    const checked = new Date(2027, 2, 1).toISOString()
    expect(isDue(d, checked, new Date(2027, 3, 1, 23, 59))).toBe(false)
    expect(isDue(d, checked, new Date(2027, 3, 2, 0, 0))).toBe(true)
  })
  const change: FileChange = { key: 'c:changed:1', state: 'changed', file: 'a.ts', card: 'c', was: 'a' }
  it('古いだけでは出さず、延ばしたものと止めたものを除く。中身が変わればまた出す', () => {
    const keys = (x: Partial<ShelfItem>, files: FileChange[] = []) => reasonsOf(item('a', x), files, now).map((r) => r.type)
    expect(keys({ checkedAt: '2020-01-01T00:00:00Z' })).toEqual([])
    const key = `todo:${['温度', '頻度'].sort().join('\n')}`
    expect(keys({ todos: ['温度', '頻度'] })).toEqual(['todo'])
    expect(keys({ todos: ['温度', '頻度'], snooze: { [key]: 'never' } })).toEqual([])
    expect(keys({ todos: ['温度', '新しいこと'], snooze: { [key]: 'never' } })).toEqual(['todo'])
    expect(keys({ todos: ['温度', '頻度'], snooze: { [key]: new Date(2027, 3, 3).toISOString() } })).toEqual([])
    expect(keys({ todos: ['温度', '頻度'], snooze: { [key]: new Date(2027, 3, 1).toISOString() } })).toEqual(['todo'])
    expect(keys({}, [change])).toEqual(['file'])
    expect(keys({ seen: [change.key] }, [change])).toEqual([])
    expect(keys({ seen: ['c:changed:0'] }, [change])).toEqual(['file'])
  })
  it('一つの記事から一つの理由だけを、3件まで出す', () => {
    const list = ['a', 'b', 'c', 'd'].map((id) => item(id, { todos: ['x'] }))
    const got = toReview(list, { d: [change] }, now)
    expect(got).toHaveLength(3)
    expect([got[0].item.id, got[0].reason.type]).toEqual(['d', 'file'])
  })
  it('1か月後は、月末でも次の月に収まる', () => expect(addMonth(new Date(2027, 0, 31)).getDate()).toBe(28))
})

describe('並びとつながり', () => {
  const list = [
    item('a', { checkedAt: '2026-10-01T00:00:00Z', reads: 5, theme: { name: '植物', by: 'me' }, sources: [{ key: 'u', title: '手引き' }] }),
    item('b', { checkedAt: '2026-12-01T00:00:00Z', theme: { name: '', by: 'me' }, sources: [{ key: 'u', title: '手引き' }] }),
    item('c', { checkedAt: '2026-11-01T00:00:00Z', reads: 1, theme: { name: '植物', by: 'ai' } }),
  ]
  it('新しい順、よく読む順、テーマ別。テーマなしは最後', () => {
    expect(sorted(list, 'new').map((x) => x.id)).toEqual(['b', 'c', 'a'])
    expect(sorted(list, 'often').map((x) => x.id)).toEqual(['a', 'c', 'b'])
    expect(byTheme(list).map(([n, l]) => [n, l.map((x) => x.id)])).toEqual([['植物', ['c', 'a']], ['', ['b']]])
  })
  it('同じ資料、同じテーマの順に、理由を添える。テーマなしどうしはつなげない', () => {
    expect(related(list[0], list).map((x) => [x.item.id, x.why])).toEqual([['b', '同じ資料「手引き」を使っています'], ['c', 'テーマが同じ「植物」です']])
    expect(related(item('z', { theme: { name: '', by: 'me' } }), list)).toEqual([])
  })
})

describe('ファイルの変化', () => {
  const text = 'const a = 1\nconst b = 2\n\nfunction load(id) {\n  return db.find(id)\n}\n'
  const quote = 'function load(id) {\n  return db.find(id)\n}'
  it('行の移動と、空白だけの違いは、変わったことにしない', () => {
    expect(diffQuote(text, quote)).toEqual({ same: true })
    expect(diffQuote(`// 足した行\n\n${text}`, quote)).toEqual({ same: true })
    expect(diffQuote(text.replace('  return', '\treturn'), quote)).toEqual({ same: true })
    expect(diffQuote(text.replace('a = 1', 'a = 9'), quote)).toEqual({ same: true })
  })
  it('切り出した箇所が変わったら、今の近い箇所を返す', () => {
    const got = diffQuote(text.replace('db.find(id)', 'db.findMany([id])'), quote, 4)
    expect(got).toEqual({ same: false, now: 'function load(id) {\n  return db.findMany([id])\n}' })
    expect(diffQuote('まったく別の中身', quote)).toEqual({ same: false })
  })
})

describe('答えの移り変わり', () => {
  const at = (min: number) => new Date(Date.parse('2026-12-01T00:00:00Z') + min * 60_000).toISOString()
  it('続けて書いた分は一つにまとめ、書き終えた前の答えだけを残す', () => {
    let d = doc()
    for (const [i, t] of ['新', '新し', '新しい答え'].entries()) d = patchArticle(d, { answer: t }, at(i))
    expect(d.article!.past).toEqual([{ at: '2026-10-01T00:00:00Z', text: '前の答え' }])
    d = patchArticle(d, { answer: 'その次' }, at(60))
    expect(d.article!.past!.map((x) => x.text)).toEqual(['新しい答え', '前の答え'])
  })
  it('空からの書き始めと、題名だけの変更では残さない。数に上限がある', () => {
    expect(patchArticle(doc(''), { answer: 'あ' }, at(0)).article!.past).toBeUndefined()
    expect(patchArticle(doc(), { title: '別' }, at(0)).article!.past).toBeUndefined()
    let d = doc()
    for (let i = 0; i < 30; i++) d = patchArticle(d, { answer: `答え${i}` }, at(i * 60))
    expect(d.article!.past).toHaveLength(PAST_MAX)
  })
  it('句読点だけの違いは見せない', () => {
    expect(pastOf({ ...doc('水をやる。').article!, past: [{ at: '', text: '水をやる' }, { at: '', text: '水を控える' }] }).map((x) => x.text)).toEqual(['水を控える'])
  })
  it('全体の書き直しで答えが変わっても残る', () => {
    const d = doc()
    const next = applyRecast(d, { id: 'r', asked: ['直して'], tone: '', title: '記事', answer: '書き直した答え', hideCites: false, sections: [], base: {}, pick: { [HEAD]: 'new' } } as never)
    expect([next.article!.answer, next.article!.past?.[0].text]).toEqual(['書き直した答え', '前の答え'])
  })
})

describe('記事に聞く', () => {
  const items = [item('a', { title: 'アロカシア' }), item('b', { title: '観葉植物' })]
  const segs = [seg('a', 'title', 'title', 'アロカシア'), seg('a', 'answer', 'answer', '乾いて3日後に水をやる'), seg('a', 'p1', 'p', '最低温度は10℃', '温度'), seg('b', 'answer', 'answer', '水やりは週に1回')]
  it('関係する箇所に番号を付けて渡し、量に上限がある', () => {
    const { prompt, ids } = askPrompt(items, segs, '水やりの間隔は')
    expect(prompt).toContain('記事「アロカシア」（確かめた日 2026/10/01）')
    expect([...ids.values()].map((s) => s.part).sort()).toEqual(['answer', 'answer', 'p1'])
    const many = Array.from({ length: 200 }, (_, i) => item(`n${i}`))
    const big = askPrompt(many, many.flatMap((x) => [seg(x.id, 'answer', 'answer', 'あ'.repeat(300)), ...Array.from({ length: 20 }, (_, k) => seg(x.id, `p${k}`, 'p', '水やり'.repeat(80)))]), '水やり')
    expect(big.prompt.length).toBeLessThan(ASK_MAX + 12_000)
    expect(new Set([...big.ids.values()].map((s) => s.kind))).toEqual(new Set(['answer', 'p']))
  })
  const { ids } = askPrompt(items, segs, '水やり')
  const no = (part: string, id = 'a') => [...ids].find(([, s]) => s.part === part && s.id === id)![0]
  const say = (text: string, ...places: string[]) => ({ text, places })
  it('渡していない番号、箇所のない文、箇所にない数字の文を捨てる', () => {
    const got = readReply({ answer: [say('乾いて3日後に水をやる。', no('answer'), 'p99'), say('箇所がない文。'), say('別の番号だけ。', 'p98'), say('5日後に水をやる。', no('answer'))], conflicts: [], missing: '', question: '' }, ids, '水やり')!
    expect(got.answer).toEqual([{ text: '乾いて3日後に水をやる。', places: [{ id: 'a', part: 'answer' }] }])
    expect(got.missing).toBeUndefined()
  })
  it('食い違いは、違う記事の両方が残った時だけ出す', () => {
    const c = (...sides: unknown[]) => readReply({ answer: [], conflicts: [{ point: '間隔', sides }], missing: '', question: '' }, ids, '水やり')!
    expect(c(say('乾いて3日後。', no('answer')), say('週に1回。', no('answer', 'b'))).conflicts[0].sides).toHaveLength(2)
    const one = c(say('乾いて3日後。', no('answer')), say('根拠なし。'))
    expect([one.conflicts.length, one.answer.length]).toEqual([0, 1])
  })
  it('まだ調べていないことを受け取り、形の違う返事は断る', () => {
    expect(readReply({ answer: [], conflicts: [], missing: '夏の日差しは書かれていません。', question: '夏の日差しの強さは' }, ids, '夏')).toEqual({ answer: [], conflicts: [], missing: '夏の日差しは書かれていません。', question: '夏の日差しの強さは' })
    expect(readReply({ answer: '文' }, ids, '')).toBeUndefined()
  })
  it('テーマは、まだない記事だけに付ける', () => {
    const { ids, prompt } = themePrompt([item('a', { theme: { name: '植物', by: 'me' } }), item('b'), item('c', { theme: { name: '', by: 'me' } })], segs)
    expect([...ids.values()]).toEqual(['b'])
    expect(prompt).toContain('# 今あるテーマ\n植物')
    expect(readThemes({ articles: [{ article: 'a1', theme: '植物' }, { article: 'a9', theme: '別' }] }, ids)).toEqual({ b: '植物' })
  })
  it('時期の案は、記事の箇所があり、これから来るものだけにする', () => {
    const now = new Date(2026, 11, 24)
    const { ids } = duePrompt(items[0], segs, now)
    const d = (month: number, date: string, place = 'p1') => ({ month, date, text: '間隔を戻す', place })
    expect(readDues({ dues: [d(4, ''), d(0, '2026-12-01'), d(5, '', 'p77')] }, ids, now)).toEqual([{ month: 4, text: '間隔を戻す', place: 'title' }])
    expect(readDues({ dues: [d(0, '2027-02-30'), d(0, '2027-03-15'), d(13, '')] }, ids, now)).toEqual([{ date: '2027-03-15', text: '間隔を戻す', place: 'title' }])
  })
})

describe('保存と一覧', () => {
  const start = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'desk-'))
    const store = new Store(join(dir, 'data'))
    await store.init()
    const app = createApp(store, 4710)
    const req = async (path: string, method = 'GET', body?: unknown) => (await app.request(`http://localhost:4710/api${path}`, { method, headers: { host: 'localhost:4710' }, ...(body !== undefined && { body: JSON.stringify(body) }) })).json()
    const file = (id: string) => join(dir, 'data/inquiries', `${id}.json`)
    const put = (d: Inquiry) => writeFile(file(d.id), JSON.stringify(d))
    return { dir, store, req, file, put }
  }
  it('前の版のデータをそのまま並べ、読んでも、テーマを変えても、記事のファイルに触れない', async () => {
    const { req, file, put, store } = await start()
    await put(doc())
    await put({ ...doc(''), id: 'inquiry-2', article: undefined })
    const [before, s] = [await readFile(file('inquiry-1'), 'utf8'), await stat(file('inquiry-1'))]
    expect((await req('/articles') as ShelfItem[]).map((x) => x.id)).toEqual(['inquiry-1'])
    await req('/articles/inquiry-1/read', 'POST')
    await req('/articles/inquiry-1/read', 'POST')
    await req('/shelf', 'PATCH', { 'inquiry-1': { theme: { name: '植物', by: 'me' }, snooze: { a: 'never' } } })
    const [x] = await req('/articles') as ShelfItem[]
    expect([x.reads, x.theme, x.updatedAt]).toEqual([1, { name: '植物', by: 'me' }, '2026-10-01T00:00:00Z'])
    expect(await readFile(file('inquiry-1'), 'utf8')).toBe(before)
    expect((await stat(file('inquiry-1'))).mtimeMs).toBe(s.mtimeMs)
    await store.patchShelf({ 'inquiry-1': { theme: { name: 'AIの案', by: 'ai' } } }, true)
    expect(((await store.shelf())['inquiry-1'] as ShelfEntry).theme!.name).toBe('植物')
    await req('/shelf', 'PATCH', { 'inquiry-1': { theme: null, snooze: { a: null } } })
    expect((await store.shelf())['inquiry-1']).toMatchObject({ reads: 1, snooze: {} })
  })
  it('書き換えた記事は、次の一覧に出る', async () => {
    const { req, put } = await start()
    await put(doc())
    await req('/articles')
    await new Promise((r) => setTimeout(r, 15))
    await put(doc('新しい答え。'))
    expect((await req('/articles') as ShelfItem[])[0].answer).toBe('新しい答え。')
  })
  it('根拠のファイルが変わった時、消えた時、外へ出た時を見分ける', async () => {
    const { dir, req, put } = await start()
    const root = join(dir, 'src')
    await mkdir(root)
    await writeFile(join(root, 'a.ts'), 'const a = 1\nconst b = 2\n')
    const r = await req('/import/local', 'POST', { path: root }) as { id: string; title: string; path: string }
    const source = { resourceId: r.id, title: r.title, file: 'a.ts', line: 2, quote: 'const b = 2' }
    const d = doc()
    await put({ ...d, resources: [r as never], cards: { c: { id: 'c', kind: 'fact', text: 'bは2', createdAt: '', source } }, article: { ...d.article!, parts: [{ id: 'p', type: 'p', text: [...words('bは2'), { t: '', c: ['c'] } as never] }] } })
    const files = async () => (await req('/articles/files') as Record<string, FileChange[]>)['inquiry-1']?.map((f) => [f.state, f.now])
    expect(await files()).toBeUndefined()
    await writeFile(join(root, 'a.ts'), '// 上に足した\nconst a = 1\nconst b = 2\n')
    expect(await files()).toBeUndefined()
    await writeFile(join(root, 'a.ts'), 'const a = 1\nconst b = 300\n')
    expect(await files()).toEqual([['changed', 'const b = 300']])
    await (await import('node:fs/promises')).rm(join(root, 'a.ts'))
    expect(await files()).toEqual([['gone', undefined]])
    await writeFile(join(dir, 'secret.txt'), 'const b = 2')
    await (await import('node:fs/promises')).symlink(join(dir, 'secret.txt'), join(root, 'a.ts'))
    expect(await files()).toEqual([['unreadable', undefined]])
  })
  it('資料の分からない材料どうしを、同じ資料とみなさない', () => {
    const d = doc()
    const got = digest({ ...d, cards: { c: { id: 'c', kind: 'fact', text: 'x', createdAt: '', source: { title: '不明' } as never } }, article: { ...d.article!, answer: '', parts: [{ id: 'h', type: 'h', level: 2, text: words('置き場所') }, { id: 'p', type: 'p', text: [{ t: 'x' }, { t: '', c: ['c'] }] }] } })
    expect([got.item!.sources, got.item!.lead]).toEqual([[], '置き場所'])
  })
  it('検索の箇所に、下書きと図の中身を入れない', () => {
    const d = doc()
    const got = digest({ ...d, article: { ...d.article!, parts: [{ id: 'h', type: 'h', level: 2, text: words('見出し') }, { id: 'p', type: 'p', text: words('本文') }, { id: 'x', type: 'p', draft: true, text: words('下書き') }] } })
    expect(got.segs.map((s) => [s.part, s.under])).toEqual([['title', undefined], ['answer', undefined], ['h', undefined], ['p', '見出し']])
  })
})
