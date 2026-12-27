// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Body, Card, Dest, Inquiry, Part, Run } from '../shared/types'
import { words } from '../src/article'
import { inspect, overlaps } from '../src/inspect'
import { checkPost, cutPosts, edit, fileName, joinPost, keepEdit, lostSoft, movePost, nums, outgoing, outOf, rephrase, revert, setPosts, splitPost, stalePost, viewOf, withOut } from '../src/out'
import { esc, mdRuns, mdText, toHtml, toMarkdown, toPaste } from '../src/outform'
import { columns, pages } from '../src/shoot'
import { fits, links, xWeight } from '../src/xcount'
import { crc32, zip } from '../src/zip'

const at = '2026-12-01T00:00:00.000Z'
const card = (id: string, more: Partial<Card> = {}): Card => ({ id, kind: 'fact', text: '10℃を下回ると葉が落ちる', createdAt: at, source: { resourceId: 'r1', title: '栽培の手引き', url: 'https://example.com/guide#top' }, ...more })
const p = (id: string, text: Run[] | string, more: Partial<Part> = {}): Part => ({ id, type: 'p', text: typeof text === 'string' ? words(text) : text, ...more })
const doc = (parts: Part[], more: Partial<Inquiry> = {}): Inquiry => ({
  id: 'd', rev: 1, title: 'アロカシアの冬越し', premises: ['東の窓辺に置いている', '5号鉢'], questions: [], columns: { inbox: [] },
  cards: {
    web: card('web'), web2: card('web2', { source: { resourceId: 'r1', title: '栽培の手引き', url: 'https://example.com/guide#two' } }), other: card('other', { source: { resourceId: 'r2', title: '園芸店の記事', url: 'https://example.org/a_(1)' } }),
    memo: card('memo', { kind: 'memo', source: undefined, text: 'メモ' }), ai: card('ai', { kind: 'ai', source: undefined, refs: [{ title: '読んでいないページ', url: 'https://example.net/x' }] }),
    file: card('file', { source: { resourceId: 'r3', title: '/Users/someone/work/秘密の計画/app.ts', file: 'src/deep/app.ts', line: 8 } }),
  },
  resources: [{ id: 'r1', type: 'web', title: '栽培の手引き', site: 'example.com', url: 'https://example.com/guide', addedAt: at }], chat: [],
  article: { title: 'アロカシアの冬越し', answer: '土が乾いてから3日ほど待つのが目安。', checkedAt: at, parts, todos: [], from: {} }, createdAt: at, updatedAt: at, ...more,
})
const cite = (...c: string[]): Run => ({ c })
const all: Dest[] = ['html', 'md', 'note', 'x']
const dress = { vars: '', faces: '', inside: new Map() }
/** 先ごとの、外に出る文字のすべて */
const sent = (d: Inquiry) => all.map((k) => {
  const v = viewOf(d, k)
  const paste = toPaste(v, [])
  return [toHtml(v, dress, '2026年12月1日'), toMarkdown(v, []), paste.html, paste.text, cutPosts(d, v).map((x) => x.text).join('\n')].join('\n')
}).join('\n')

describe('Xの長さ', () => {
  it.each([
    ['', 0], ['abc', 3], ['あいう', 6], ['漢字 kana', 9], ['ｱｲｳ', 6], ['ｶﾞ', 4], ['が', 2], ['か\u3099', 2], ['é', 1], ['e\u0301', 1],
    ['👍', 2], ['👨‍👩‍👧‍👦', 2], ['🇯🇵', 2], ['👍🏽', 2], ['1️⃣', 2], ['“a”', 3], ['…', 2], ['a\nb', 3],
    ['https://example.com/very/long/path/that/goes/on?x=1&y=2', 23], ['見て https://a.jp です', 33], ['https://example.com。次', 27], ['（https://example.com/a）', 27],
    ['example.com', 23], ['example.jp', 10], ['example.jp/a', 23], ['www.example.jp', 23], ['a@example.com', 13], ['Node.js', 7], ['server.ts', 9],
  ])('「%s」は%i', (t, n) => expect(xWeight(t)).toBe(n))
  it('ちょうど280まで入る', () => {
    expect([fits('あ'.repeat(140)), fits('あ'.repeat(140) + 'a'), fits('a'.repeat(280))]).toEqual([true, false, true])
  })
  it('リンクの後ろの日本語をURLに含めない', () => expect(links('https://example.com/aについて').map((x) => x.text)).toEqual(['https://example.com/a', 'について']))
})

describe('番号と出典', () => {
  const d = doc([p('a', [{ t: '一つ目。' }, cite('other')]), p('b', [{ t: '二つ目。' }, cite('web', 'memo')]), p('c', [{ t: '三つ目。' }, cite('web2', 'ai')])])
  it('同じ資料は一つの番号になり、文中の番号と一覧が合う', () => {
    const v = viewOf(d, 'md')
    expect(v.rows.map((r) => [r.no, r.title])).toEqual([[1, '栽培の手引き'], [2, '園芸店の記事']].sort((a, b) => (a[1] === '園芸店の記事' ? -1 : 1)).map(([, t], i) => [i + 1, t]))
    expect([nums(v, ['other']), nums(v, ['web', 'memo']), nums(v, ['web2', 'ai'])]).toEqual([[1], [2], [2]])
    const md = toMarkdown(v, [])
    expect(md).toContain('一つ目。\\[1\\]')
    expect(md).toContain('1. [園芸店の記事](<https://example.org/a_(1)>)')
  })
  it('出典を外すと、番号も詰まる', () => {
    const v0 = viewOf(d, 'note')
    const v = viewOf(edit(d, 'note', v0.rows[0].id, { off: true }), 'note')
    expect([nums(v, ['other']), nums(v, ['web'])]).toEqual([[], [1]])
    expect(toPaste(v, []).text).not.toContain('園芸店')
  })
  it('番号を出さない記事では、どの先でも出さない', () => {
    const t = sent({ ...d, article: { ...d.article!, hideCites: true } })
    expect(t).not.toMatch(/\[1\]|\[1\\\]/)
  })
  it('文を外すと、その文だけが使う出典も消える', () => expect(viewOf(edit(d, 'md', 'a', { off: true }), 'md').rows.map((r) => r.title)).toEqual(['栽培の手引き']))
})

describe('外に出ないもの', () => {
  const d = doc([
    p('id-secret-1', [{ t: '普通の文。' }, cite('web')]), p('id-secret-2', [{ t: '一般論。', g: true }, cite('memo')]), p('id-secret-3', [{ t: '計測。' }, cite('file')]),
    { id: 'draft', type: 'figure', html: '<p>作りかけ</p>', draft: true },
  ])
  it('id、場所、一般論の印、作りかけの図、前提は、どの先にも出ない', () => {
    const t = sent(d)
    for (const x of ['id-secret', '/Users', 'someone', '秘密の計画', 'src/deep', '作りかけ', '5号鉢', 'data-', 'memo', 'resourceId']) expect(t).not.toContain(x)
    expect(t).toContain('一般論。')
  })
  it('公開する先の出典に、ローカルのファイルの行を出さない', () => {
    expect(toPaste(viewOf(d, 'note'), []).text).not.toContain('8行目')
    expect(toMarkdown(viewOf(d, 'md'), [])).toContain('8行目')
  })
  it('AIが挙げただけのページは出典に入れない', () => expect(sent(doc([p('a', [{ t: 'x' }, cite('ai')])]))).not.toContain('読んでいないページ'))
  it('危ないリンクとタグを通さない', () => {
    const t = sent(doc([p('a', [{ t: '<img src=x onerror=1>' }, { t: '押す', a: 'javascript:alert(1)' }])]))
    const v = viewOf(doc([p('a', '<img src=x onerror=1>')]), 'html')
    expect(toHtml(v, dress, '') + toPaste(v, []).html).not.toContain('<img src=x')
    expect(t).not.toContain('javascript:')
  })
})

describe('Markdown', () => {
  it.each([
    ['*太字* と _下線_', '\\*太字\\* と \\_下線\\_'], ['# 見出しではない', '\\# 見出しではない'], ['1. 番号ではない', '1\\. 番号ではない'], ['- 点', '\\- 点'], ['a|b', 'a\\|b'], ['[x](y)', '\\[x\\](y)'], ['<b>', '\\<b\\>'], ['`c`', '\\`c\\`'],
    ['一\n# 二', '一  \n\\# 二'], ['&amp;', '\\&amp;'], ['C:\\a', 'C:\\\\a'], ['~~x~~', '\\~\\~x\\~\\~'], ['---', '\\---'], ['-5℃になる', '-5℃になる'], ['3.5秒', '3.5秒'],
  ])('「%s」', (a, b) => expect(mdText(a, true)).toBe(b))
  const v = viewOf(doc([]), 'md')
  it('太字は、日本語の句読点に接していても効く形にする', () => {
    expect(mdRuns(v, [{ t: '前' }, { t: '大事', b: true }, { t: '後' }])).toBe('前**大事**後')
    expect(mdRuns(v, [{ t: '前' }, { t: '「大事」', b: true }, { t: '後' }])).toBe('前<strong>「大事」</strong>後')
    expect(mdRuns(v, [{ t: '結論。', b: true }, { t: '次' }])).toBe('<strong>結論。</strong>次')
    expect(mdRuns(v, [{ t: '結論。', b: true }])).toBe('**結論。**')
  })
  it('表とコードと引用', () => {
    const md = toMarkdown(viewOf(doc([
      { id: 't', type: 'table', rows: [[words('a|b'), words('c')], [words('1\n2'), words('')]] }, { id: 'c', type: 'code', code: 'x = "```"' }, { id: 'q', type: 'quote', text: words('一\n二') },
    ]), 'md'), [])
    expect(md).toContain('| a\\|b | c |\n| --- | --- |\n| 1<br>2 |  |')
    expect(md).toContain('````\nx = "```"\n````')
    expect(md).toContain('> 一  \n> 二')
  })
  it('画像は別のファイルを指し、説明を付ける', () => {
    const d = doc([{ id: 'f', type: 'figure', html: '<p>箱</p>', text: words('流れ [図]') }])
    expect(toMarkdown(viewOf(d, 'md'), [{ key: 'f', name: 'images/01.png', alt: '流れ [図]' }])).toContain('![流れ \\[図\\]](images/01.png)')
  })
})

describe('貼り付ける形', () => {
  it('見出しは2段階、画像の所には印、表の出典も残る', () => {
    const d = doc([{ id: 'h', type: 'h', level: 2, text: words('大') }, { id: 'h3', type: 'h', level: 3, text: words('小') }, { id: 't', type: 'table', rows: [[words('a')], [[{ t: 'b' }, cite('web')]]] }, { id: 'f', type: 'figure', html: '<p>箱</p>', cards: ['web'] }])
    const { html, text } = toPaste(viewOf(d, 'note'), [{ key: 't', name: '1', alt: '' }, { key: 't', name: '2', alt: '' }, { key: 'f', name: '3', alt: '' }])
    expect(html).toContain('<h2>大</h2>\n<h3>小</h3>\n<p>【ここに画像1】</p>\n<p>【ここに画像2】</p>\n<p>表の出典：[1]</p>\n<p>【ここに画像3】</p>\n<p>[1]</p>')
    expect(html).not.toContain('<table')
    expect(text).toContain('【ここに画像3】')
  })
})

describe('手直し', () => {
  const d = doc([p('a', '東の窓辺に置く。'), p('b', '残る文。')])
  it('元の記事を変えず、元に戻せば手直しもなくなる', () => {
    const e = edit(d, 'note', 'a', { body: { type: 'p', text: words('窓辺に置く。') } })
    expect(e.article).toBe(d.article)
    expect(viewOf(e, 'note').live[0]).toMatchObject({ edited: true, stale: false, body: { text: words('窓辺に置く。') } })
    expect(viewOf(e, 'x').live[0].edited).toBe(false)
    expect(outOf(edit(e, 'note', 'a', { body: { type: 'p', text: words('東の窓辺に置く。') } }), 'note').edits).toEqual({})
    expect(outOf(revert(e, 'note', 'a'), 'note').edits).toEqual({})
  })
  it('元の記事が変わったら知らせ、手直しは消さない', () => {
    const e = edit(d, 'note', 'a', { body: { type: 'p', text: words('窓辺に置く。') } })
    const later = { ...e, article: { ...e.article!, parts: [p('a', '棚の上に置く。'), p('b', '残る文。')] } }
    const v = viewOf(later, 'note').live[0]
    expect([v.stale, v.body.text]).toEqual([true, words('窓辺に置く。')])
    const kept = viewOf(keepEdit(later, 'note', 'a'), 'note').live[0]
    expect([kept.stale, kept.edited]).toEqual([false, true])
  })
  it('言い換えは、文、表、図、コード、題名、投稿に効き、番号を残す', () => {
    const x = doc([p('a', [{ t: '東の' }, { t: '窓辺', b: true }, { t: 'に置く。' }, cite('web')]), { id: 't', type: 'table', rows: [[words('場所')], [words('東の窓辺')]] }, { id: 'f', type: 'figure', html: '<style>.東の窓辺{color:red}</style><p class="k" aria-label="東の窓辺">東の窓辺</p>' }, { id: 'c', type: 'code', code: '東の窓辺' }])
    const next = rephrase({ ...x, article: { ...x.article!, title: '東の窓辺で育てる' } }, 'note', ['title', 'a', 't', 'f', 'c'], ['東の窓辺'], '明るい所')
    const v = viewOf(next, 'note')
    expect(v.title.text).toBe('明るい所で育てる')
    expect(v.live[0].body.text).toEqual([{ t: '明るい所に置く。' }, { c: ['web'] }])
    expect(v.live[1].body.rows![1][0]).toEqual(words('明るい所'))
    expect(v.live[2].body.html).toContain('aria-label="明るい所">明るい所<')
    expect(v.live[3].body.code).toBe('明るい所')
    expect(JSON.stringify(outgoing(next, v))).not.toContain('東の窓辺')
  })
  it('前に作った問いも、そのまま開ける', () => {
    const { outs: _, sent: __, ...old } = doc([p('a', 'x')])
    for (const k of all) expect(viewOf(old, k).live).toHaveLength(1)
  })
})

describe('点検', () => {
  const kinds = (d: Inquiry, dest: Dest = 'note') => inspect(d, viewOf(d, dest))
  const has = (d: Inquiry, kind: string, text?: string) => kinds(d).filter((f) => f.kind === kind && (!text || f.text.includes(text)))
  const body: [string, Body][] = [
    ['文章', { type: 'p', text: words('東の窓辺に置く。') }], ['表', { type: 'table', rows: [[words('場所')], [words('東の窓辺')]] }], ['図の中', { type: 'figure', html: '<div><p>東の窓辺</p></div>' }],
    ['図の読み上げ', { type: 'figure', html: '<div aria-label="東の窓辺"><p>箱</p></div>' }], ['写真の説明', { type: 'image', imageId: 'i', text: words('東の窓辺の鉢') }], ['コード', { type: 'code', code: '# 東の窓辺' }], ['引用', { type: 'quote', text: words('東の窓辺') }],
  ]
  it.each(body)('前提の「東の窓辺」が%sに残っていたら見つける', (_, b) => expect(has(doc([{ id: 'k', ...b }]), 'premise', '東の窓辺')[0]?.keys).toEqual(['k']))
  it('題名、答え、出典の題名も見る', () => {
    const d = doc([p('a', [{ t: 'x' }, cite('web')])])
    const next = { ...d, article: { ...d.article!, title: '東の窓辺の話', answer: '東の窓辺がよい' }, resources: [{ ...d.resources[0], title: '東の窓辺の記録' }] }
    expect(has(next, 'premise', '東の窓辺')[0].keys).toEqual(['title', 'answer', expect.stringMatching(/^src:/)])
  })
  it('言い方を変えた方角、全角の数字も見つける', () => {
    expect(has(doc([p('a', '東向きの窓でも育つ')]), 'premise').length).toBe(1)
    expect(has(doc([p('a', '５号鉢では足りない')]), 'premise')[0].forms).toEqual(['５号鉢'])
  })
  it('記事の主題と、関係のない文では知らせない', () => {
    expect(overlaps(['アロカシアを育てている'], 'アロカシアの冬越し', [{ key: 'a', text: 'アロカシアは寒さに弱い' }])).toEqual([])
    expect(has(doc([p('a', '夏は表面が乾いたら水をやる。')]), 'premise')).toEqual([])
  })
  it.each([
    ['contact', 'a.b@example.co.jp'], ['contact', '090-1234-5678'], ['contact', '03-1234-5678'], ['contact', '09012345678'], ['contact', '〒650-0001'], ['contact', '神戸市中央区下山手通5-10-1'],
    ['path', '/Users/someone/work/a.txt'], ['path', '~/Documents/x'], ['path', 'C:\\Users\\a'], ['file', 'orders-service.ts'], ['file', '見積もり.xlsx'], ['home', '自宅'], ['home', 'うちの猫'], ['home', '来週から入院'], ['home', '徒歩5分'], ['home', '母の薬'], ['home', '手取り'],
  ])('%s：%s', (kind, t) => expect(has(doc([p('a', `これは${t} です`)]), kind).map((f) => f.keys)).toEqual([['a']]))
  it.each(['2024-12-24に確かめた', '10-15℃', '3.5-4.0秒', 'Node.jsで動かす', 'https://example.com/a.pdf を見た', '工夫が要る', '1-2-3の順', '分母が大きい', '父の日に贈る'])('「%s」は知らせない', (t) => {
    expect(kinds(doc([p('a', t)]))).toEqual([])
  })
  it('中黒でつないだファイル名は、一つにまとめる', () => {
    expect(has(doc([p('a', '出典・orders.tsと、orders.tsの中')]), 'file').map((f) => f.text)).toEqual(['orders.ts'])
  })
  it('根拠の弱い文、一般論、残った確かめること、長い引用を知らせる', () => {
    const d = doc([p('a', [{ t: '前の文。' }, cite('web'), { t: 'メモの文。' }, cite('memo')]), p('b', [{ t: 'AIの文。' }, cite('ai')]), p('c', [{ t: '一般論。', g: true }]), { id: 'q', type: 'quote', text: [{ t: '長'.repeat(201) }, cite('web')] }, p('gone', [{ t: '消えた。' }, cite('nai')]), { id: 'i', type: 'image', imageId: 'x' }], {})
    const next = { ...d, article: { ...d.article!, todos: [{ id: '1', text: '夏の温度' }, { id: '2', text: '済んだ', done: true }] } }
    expect(kinds(next).map((f) => [f.kind, f.text.slice(0, 8)])).toEqual([['photo', '写真1枚。書き出'], ['memo', 'メモの文。'], ['ai', 'AIの文。'], ['nosource', '消えた。'], ['general', '一般論。'], ['quote', '201字の長い引'], ['todo', '夏の温度'], ['unread', '読んでいないペー']])
  })
  it('言い換えると消え、「このままでよい」とした後に文が変わるとまた出る', () => {
    const d = doc([p('a', '東の窓辺に置く。')])
    const [f] = kinds(d)
    expect(kinds(rephrase(d, 'note', f.keys, f.forms!, '明るい所'))).toEqual([])
    const ok = withOut(d, 'note', { ok: [f.id] })
    expect(kinds(ok)[0].id).toBe(f.id)
    expect(kinds({ ...ok, article: { ...ok.article!, parts: [...ok.article!.parts, p('b', '東の窓辺')] } })[0].id).not.toBe(f.id)
  })
  it('続ける投稿では、投稿の文を見る', () => {
    const d = doc([p('a', '東の窓辺に置く。')])
    const v = viewOf(d, 'x')
    const posts = cutPosts(d, v)
    const t = setPosts(d, posts)
    expect(inspect(t, viewOf(t, 'x')).find((f) => f.kind === 'premise')!.keys[0]).toMatch(/^post:/)
  })
})

describe('続ける投稿', () => {
  const long = Array.from({ length: 12 }, (_, i) => `これは${i + 1}番目の文で、だいたい40字くらいの長さになるように書いてあるかもしれない。`).join('')
  const d = doc([{ id: 'h', type: 'h', level: 2, text: words('水やり') }, p('a', [{ t: long }, cite('web')]), { id: 'f', type: 'figure', html: '<p>箱</p>', text: words('図の説明') }, p('u', 'あ'.repeat(400))])
  const v = viewOf(d, 'x')
  const posts = cutPosts(d, v)
  it('どれも280に収まり、文字を落とさない', () => {
    expect(posts.every((x) => fits(x.text))).toBe(true)
    const joined = posts.map((x) => x.text).join('').replace(/\s/g, '')
    expect(joined).toContain(long.slice(0, 60))
    expect(joined.match(/番目の文/g)).toHaveLength(12)
    expect(joined.match(/あ{140}/g)!.length).toBe(2)
    expect(posts[0].text).toContain('アロカシアの冬越し')
    expect(posts.at(-1)!.text).toContain('https://example.com/guide')
    expect(posts.flatMap((x) => x.images)).toEqual(['f#0'])
  })
  it('見出しだけの投稿を作らない', () => expect(posts.some((x) => x.text === '水やり')).toBe(false))
  it('分ける、つなぐ、動かすで、文も画像も失わない', () => {
    const [cutted, id] = splitPost(posts, posts[1].id, 10)
    expect(cutted).toHaveLength(posts.length + 1)
    const [joined] = joinPost(cutted, id)!
    expect(joined[1].text.replace(/\s/g, '')).toBe(posts[1].text.replace(/\s/g, ''))
    expect(joinPost(posts, posts[0].id)).toBeUndefined()
    expect(movePost(posts, posts[0].id, 1).map((x) => x.id).slice(0, 2)).toEqual([posts[1].id, posts[0].id])
    const four = [{ ...posts[0], images: ['a#0', 'a#1', 'a#2'] }, { ...posts[1], images: ['b#0', 'b#1'] }]
    expect(joinPost(four, four[1].id)).toBeUndefined()
  })
  it('元にない数字と、消えた断りの言葉に気づく', () => {
    const one = posts.find((x) => 'a' in x.from)!
    expect(checkPost(d, v, one)).toEqual([])
    expect(checkPost(d, v, { ...one, text: '99%の人がそうだ' })).toEqual(['元の文にない数字：99'])
    expect(lostSoft(v, posts)).toEqual([])
    expect(lostSoft(v, [{ ...one, text: '必ずそうなる' }])).toContain('かもしれない')
  })
  it('元の記事が変わった投稿が分かる', () => {
    const later = { ...d, article: { ...d.article!, parts: d.article!.parts.map((x) => (x.id === 'a' ? p('a', '変えた') : x)) } }
    expect(posts.filter((x) => stalePost(later, x)).every((x) => 'a' in x.from)).toBe(true)
    expect(posts.some((x) => stalePost(later, x))).toBe(true)
    expect(posts.some((x) => stalePost(d, x))).toBe(false)
  })
})

describe('ファイル', () => {
  it.each([['../../etc/passwd', 'etc passwd'], ['a/b:c*?"<>|', 'a b c'], ['.hidden', 'hidden'], ['', '記事'], ['CON', '記事 CON'], ['か\u3099', 'が'], ['x\u202egnp.exe', 'xgnp.exe'], ['あ'.repeat(100), 'あ'.repeat(60)]])('「%s」', (a, b) => expect(fileName(a)).toBe(b))
  it('ZIPの控えの数が合う', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    const z = zip([{ name: '記事.md', data: new TextEncoder().encode('こんにちは') }])
    expect(new DataView(z.buffer).getUint32(0, true)).toBe(0x04034b50)
    expect(new DataView(z.buffer).getUint32(z.length - 22, true)).toBe(0x06054b50)
  })
  it('長い表は見出しを付けて行で分け、列が多い表は先頭の列を残して分ける', () => {
    expect(pages([40, 300, 300, 300, 300], 700)).toEqual([[0, 2], [2, 4]])
    expect(pages([40, 2000, 30], 700)).toEqual([[0, 1], [1, 2]])
    const wide = [Array.from({ length: 9 }, (_, i) => words(`c${i}`))]
    expect(columns(wide).map((x) => x[0].map((c) => c[0].t))).toEqual([['c0', 'c1', 'c2', 'c3', 'c4', 'c5'], ['c0', 'c6', 'c7', 'c8']])
  })
  it('HTMLは、外を読む物もスクリプトも持たない', () => {
    const t = toHtml(viewOf(doc([p('a', [{ t: 'x' }, cite('web')])]), 'html'), dress, 'x')
    expect(t).toContain("default-src 'none'")
    expect(t).not.toMatch(/<script|src="http|<link/)
    expect(esc('<"&')).toBe('&lt;&quot;&amp;')
  })
  it('書き出しの仕組みも、隔離の決まりを弱めない', () => {
    const s = readFileSync('src/shoot.ts', 'utf8') + readFileSync('src/OutView.tsx', 'utf8')
    expect(s.match(/sandbox[^\n]*allow-scripts/)).toBeNull()
  })
})
