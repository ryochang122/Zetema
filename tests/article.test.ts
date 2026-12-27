// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { articlePrompt, readArticle } from '../server/article'
import type { Card, Inquiry, Part, Run } from '../shared/types'
import * as a from '../src/article'
import { fromHtml, fromText, readTable } from '../src/paste'
import { standIn } from '../server/standin'
import * as r from '../src/recast'
import { paint, parse } from '../src/richdom'
import { readFileSync } from 'node:fs'
import { alignFigure, contrast, figureDoc, policy, readColor, readRange, tokensOf, type Dress } from '../src/figlook'
import { cleanFigure, strangeNumbers, usable } from '../src/safehtml'

const card = (id: string, text: string, more: Partial<Card> = {}): Card => ({ id, kind: 'fact', text, createdAt: '', source: { resourceId: 'r', title: '資料' }, ...more })
const doc = (parts: Part[] = []): Inquiry => ({
  id: 'd', rev: 1, title: '問い', premises: ['室内'], questions: [], columns: { inbox: ['a', 'b', 'c'] }, resources: [], chat: [], createdAt: '', updatedAt: '',
  cards: { a: card('a', '最低温度は10℃である'), b: card('b', '夏は毎日水をやる', { kind: 'ai', source: undefined }), c: card('c', 'メモ', { kind: 'memo', source: undefined }) },
  plan: { chapters: [{ id: 'x', title: '冬', conclusion: '冬は暖かい所に置く', cards: ['a', 'b'] }, { id: 'y', title: '夏', conclusion: '夏は水をやる', cards: ['b'] }, { id: 'z', title: '未定', conclusion: '', cards: ['c'] }] },
  article: { title: '問い', answer: '', checkedAt: '', parts, todos: [], from: {} },
})
const p = (id: string, text: Run[] | string, more: Partial<Part> = {}): Part => ({ id, type: 'p', text: typeof text === 'string' ? a.words(text) : text, ...more })
const texts = (d: Inquiry) => d.article!.parts.map(a.textOf)

describe('文と番号', () => {
  it('番号は並びから決まり、並べ替えると付け直される。作りかけの図は数えない', () => {
    const d = doc([p('1', [{ t: 'あ' }, { c: ['b'] }]), p('2', [{ t: 'い' }, { c: ['a', 'b'] }]), { id: '3', type: 'figure', draft: true, cards: ['c'] }])
    expect([...a.numbers(d.article)]).toEqual([['b', 1], ['a', 2]])
    expect([...a.numbers(a.movePart(d, '2', 0).article)]).toEqual([['a', 1], ['b', 2]])
  })
  it('出どころの弱い材料と、消した材料が分かる', () => {
    const d = doc()
    expect(['a', 'b', 'c', 'zz'].map((id) => a.caution(d.cards[id]))).toEqual([undefined, 'AIの回答', 'メモ', '消した材料'])
  })
  it('太字を付けて外すと元に戻り、番号は壊れない', () => {
    const r: Run[] = [{ t: 'あいう' }, { c: ['a'] }, { t: 'えお' }]
    const on = a.toggleBold(r, 1, 5)
    expect(on).toEqual([{ t: 'あ' }, { t: 'いう', b: true }, { c: ['a'] }, { t: 'え', b: true }, { t: 'お' }])
    expect(a.toggleBold(on, 1, 5)).toEqual(r)
  })
  it('一般的な説明の印は、書き足しても残り、書き直すと外れる', () => {
    const el = document.createElement('div')
    const g = (t: string) => { paint(el, [{ t: '一般に', g: true }], () => []); el.querySelector('span')!.textContent = t; return parse(el) }
    expect(g('一般に、違う')).toEqual([{ t: '一般に', g: true }, { t: '、違う' }])
    expect(g('特別に')).toEqual([{ t: '特別に' }])
  })
  it('リンクはhttpとmailtoだけを通す', () => {
    expect(['https://a.jp/x', 'javascript:alert(1)', 'data:text/html,x', ' JaVaScript:1', 'mailto:a@b.jp'].map((x) => !!a.safeHref(x))).toEqual([true, false, false, false, true])
  })
  it('画面に描いて読み戻しても、同じ文になる。HTMLとしては解釈しない', () => {
    const r: Run[] = [{ t: '<img src=x onerror=1>' }, { t: '太', b: true }, { t: '改\n行', a: 'https://a.jp/' }, { c: ['a', 'b'] }, { t: '一般', g: true }]
    const el = document.createElement('div')
    paint(el, r, (ids) => ids.map((id) => ({ id, text: '1' })))
    expect(el.querySelector('img')).toBeNull()
    expect(parse(el)).toEqual(r)
  })
})

describe('ブロック', () => {
  it('Enterで分けてBackspaceでつなぐと、元の文に戻る', () => {
    const d = doc([p('1', [{ t: 'あいうえ', b: true }, { c: ['a'] }], { chapterId: 'x', raw: true })])
    const [cut, made] = a.splitPart(d, '1', 2)
    expect(texts(cut)).toEqual(['あい', 'うえ'])
    expect(a.partOf(cut, made)).toMatchObject({ chapterId: 'x' })
    const [back, , at] = a.mergeBack(cut, made)!
    expect(at).toBe(2)
    expect(back.article!.parts[0].text).toEqual(d.article!.parts[0].text)
    expect(back.article!.parts[0].raw).toBeUndefined()
  })
  it('行頭の記号は全角でも効く', () => {
    expect(['## ', '＃＃　', '### ', '> ', '＞　', '```', 'ふつう'].map((t) => a.shortcut(t)?.body)).toEqual([
      { type: 'h', level: 2 }, { type: 'h', level: 2 }, { type: 'h', level: 3 }, { type: 'quote' }, { type: 'quote' }, { type: 'code' }, undefined,
    ])
  })
  it('種類を変えても、文字と根拠は残る', () => {
    const t = { type: 'p' as const, text: [{ t: '文' }, { c: ['a'] }] }
    for (const type of ['h', 'quote', 'code', 'table'] as const) {
      const got = a.convert(t, type)
      expect(a.textOf(got)).toContain('文')
      expect(a.citesOf(got)).toEqual(['a'])
    }
  })
  it('表の行と列を足し、動かし、消す', () => {
    const w = (x: string[][]) => x.map((r) => r.map((c) => a.words(c)))
    const r = w([['a', 'b'], ['1', '2']])
    const s = (x: a.Rows) => x.map((l) => l.map(a.plain))
    expect(s(a.addCol(a.addRow(r, 1), 1))).toEqual([['a', '', 'b'], ['', '', ''], ['1', '', '2']])
    expect(s(a.moveCol(r, 0, 1))).toEqual([['b', 'a'], ['2', '1']])
    expect(s(a.moveRow(r, 0, 1))).toEqual([['1', '2'], ['a', 'b']])
    expect(s(a.dropCol(a.dropCol(r, 0), 0))).toEqual([['b'], ['2']])
    expect(s(a.fill(r, 1, 1, w([['x', 'y'], ['z', 'w']])))).toEqual([['a', 'b', ''], ['1', 'x', 'y'], ['', 'z', 'w']])
  })
  it('版は8つまで、記事全体で上限まで', () => {
    let d = doc([p('1', '0')])
    for (let i = 1; i < 12; i++) d = a.replaceBody(d, '1', { type: 'p', text: a.words(String(i)) }, '直す前')
    expect(d.article!.parts[0].versions).toHaveLength(a.KEEP)
    const big = { type: 'code' as const, code: 'x'.repeat(150_000) }
    const many = a.trimVersions([1, 2, 3, 4].map((i) => p(String(i), 'a', { versions: [{ at: `2026-01-0${i}`, why: '', body: big }] })))
    expect(many.map((x) => x.versions?.length ?? 0)).toEqual([0, 0, 1, 1])
  })
})

describe('清書', () => {
  const stamp = (d: Inquiry, id: string) => a.stampOf(d, d.plan!.chapters.find((c) => c.id === id)!)
  it('章立ての順に入り、結論はそのままの文で置く', () => {
    let d = doc()
    d = a.placeChapter(d, 'y', [{ type: 'p', text: a.words('夏の文') }], stamp(d, 'y'))
    d = a.placeChapter(d, 'x', [{ type: 'p', text: a.words('冬の文') }], stamp(d, 'x'))
    expect(texts(d)).toEqual(['冬', '冬は暖かい所に置く', '冬の文', '夏', '夏は水をやる', '夏の文'])
    expect(a.unwritten(d)).toEqual([])
    expect(a.ready(d).map((c) => c.id)).toEqual(['x', 'y'])
  })
  it('清書し直しても、残すと決めた手直しは失われない', () => {
    let d = doc()
    d = a.placeChapter(d, 'x', [{ type: 'p', text: a.words('一') }, { type: 'p', text: a.words('二') }], stamp(d, 'x'))
    const mine = d.article!.parts[2].id
    d = a.editPart(d, mine, { text: a.words('自分の一') })
    expect(d.article!.parts.map((x) => !!x.raw)).toEqual([true, true, false, true])
    d = a.mixChapter(d, 'x', new Set([mine]), [{ type: 'h', level: 2, text: a.words('冬') }, { type: 'p', text: a.words('新') }], stamp(d, 'x'))
    expect(texts(d)).toEqual(['冬', '新', '自分の一'])
    expect(a.partOf(d, mine)?.raw).toBeUndefined()
  })
  it('結論や材料が変わったことに気づき、このままにすると消える', () => {
    let d = doc()
    d = a.placeChapter(d, 'x', [], stamp(d, 'x'))
    expect(a.changed(d, 'x')).toEqual([])
    d = { ...d, cards: { ...d.cards, a: { ...d.cards.a, text: '別' } }, plan: { chapters: d.plan!.chapters.map((c) => (c.id === 'x' ? { ...c, conclusion: '変えた' } : c)) } }
    expect(a.changed(d, 'x')).toEqual(['結論', '材料'])
    expect(a.changed(a.acceptAsIs(d, 'x'), 'x')).toEqual([])
  })
})

describe('AIの返事', () => {
  const d = doc()
  const ask = { inquiryId: 'd', kind: 'chapter' as const, chapterId: 'x' }
  const { prompt, ids } = articlePrompt(d, ask)
  it('その章の材料だけを渡す', () => {
    expect(prompt).toContain('10℃')
    expect(prompt).toContain('AIの回答')
    expect(prompt).not.toContain('夏は水をやる')
    expect([...ids]).toEqual([['m1', 'a'], ['m2', 'b']])
  })
  it('実在しない根拠を捨て、根拠のない文に印を付け、原文と違う引用を通さない', () => {
    const s = (text: string, basis: string, cards: string[]) => ({ text, basis, cards })
    const got = readArticle(ask, { blocks: [
      { type: 'text', sentences: [s('温度は10℃（m1）。', 'material', ['m1', 'm9']), s('嘘の根拠。', 'material', ['m9']), s('まとめ。', 'conclusion', [])] },
      { type: 'quote', text: '最低温度は 10℃', card: 'm1' }, { type: 'quote', text: '最低温度は5℃', card: 'm1' },
      { type: 'code', text: 'rm -rf', card: 'm1' }, { type: 'image', card: 'm1', text: '' }, { type: 'nazo' }, null,
    ] }, ids, d)!
    expect(got.bodies).toEqual([
      { type: 'p', text: [{ t: '温度は10℃。' }, { c: ['a'] }, { t: '嘘の根拠。', g: true }, { t: 'まとめ。' }] },
      { type: 'quote', text: [{ t: '最低温度は 10℃' }, { c: ['a'] }] },
    ])
  })
  it('壊れた返事は受け取らない', () => {
    for (const v of [undefined, null, 'x', 3, [], {}, { blocks: 3 }, { blocks: [{ type: 'text', sentences: 'a' }] }]) expect(readArticle(ask, v, ids, d)).toBeUndefined()
  })
  it('図は、説明と材料のないものを受け取らない。数字がなければグラフを出さない', () => {
    const make = { inquiryId: 'd', kind: 'make' as const, cards: ['a'], shape: { kind: 'chart' as const, title: 't', why: '' } }
    expect(readArticle(make, { html: '<p>a</p>', note: '説明', cards: ['m1'] }, ids, d)?.body).toMatchObject({ type: 'figure', cards: ['a'] })
    expect(readArticle(make, { html: '<p>a</p>', note: '', cards: ['m1'] }, ids, d)).toBeUndefined()
    expect(readArticle(make, { html: '<p>a</p>', note: '説明', cards: ['m9'] }, ids, d)).toBeUndefined()
    const shapes = { shapes: [{ kind: 'chart', title: 'グラフ', why: '' }, { kind: 'flow', title: '流れ', why: '' }] }
    expect(readArticle({ inquiryId: 'd', kind: 'shapes' }, shapes, new Map([['m1', 'c']]), d)?.shapes?.map((x) => x.kind)).toEqual(['flow'])
    expect(readArticle({ inquiryId: 'd', kind: 'shapes' }, shapes, ids, d)?.shapes).toHaveLength(2)
  })
  it('比較表は、列をそろえ、行の根拠を最後のマスに付ける', () => {
    const got = readArticle({ inquiryId: 'd', kind: 'make', cards: ['a'], shape: { kind: 'table', title: '', why: '' } }, { rows: [{ cells: ['x', 'y'], cards: ['m1'] }, { cells: ['1'], cards: ['m1'] }] }, ids, d)
    expect(got?.body?.rows).toEqual([[[{ t: 'x' }], [{ t: 'y' }]], [[{ t: '1' }, { c: ['a'] }], []]])
  })
})

// 色は、アプリのスタイルに書いてある値をそのまま使う。
const css = readFileSync('src/styles.css', 'utf8')
const tokens = tokensOf((n) => new RegExp(`${n}: (#[0-9a-f]+);`).exec(css)?.[1] ?? '')
const dress: Dress = { tokens, font: "Outfit, 'Noto Sans JP'", fonts: 'http://localhost/assets/', faces: [{ range: readRange('U+30-39'), css: '@font-face{font-family:数字}' }, { range: readRange('U+1F600-1F64F'), css: '@font-face{font-family:絵文字}' }] }
const align = (html: string, own = false) => alignFigure(html, tokens, own)

describe('図の見た目', () => {
  it('アプリの色と字体を図に入れ、要る字体のファイルだけを使う', () => {
    expect(Object.values(tokens).every((v) => readColor(v))).toBe(true)
    const doc = figureDoc('<p>図</p>', dress, 'app')
    for (const [k, v] of Object.entries(tokens)) expect(doc).toContain(`--${k}:${v}`)
    expect(doc).toContain("--font:Outfit, 'Noto Sans JP'")
    expect(doc).toContain("font-feature-settings:'palt'")
    expect(doc).toContain('数字')
    expect(doc).not.toContain('絵文字')
    // 前に作った図を元のまま出す時は、色も字体も当てない。
    expect(figureDoc('<p style="color:red">図</p>', dress, undefined, true)).toContain('color:red')
  })
  it('決まりにない色、影、グラデーションを、決まりの値に直す', () => {
    const out = align('<style>.a{color:#ff0000;box-shadow:0 0 4px #000;background:linear-gradient(90deg,#ffe4ea,#fff);border:1px solid rgb(200,200,200)}</style><div class="a" style="background:pink;text-shadow:1px 1px red;padding:4px">赤い箱</div><svg><rect fill="#fc6589" stroke="hsl(210, 10%, 50%)"/></svg>')
    expect(out).not.toMatch(/#ff0000|shadow|gradient|#ffe4ea|pink|rgb\(|#fc6589|hsl/)
    expect(out).toMatch(/color:var\(--teal-\d\)/)
    expect(out).toMatch(/border:1px solid var\(--(gray|line|line-2)\)/)
    expect(out).toContain('padding:4px')
    expect(out).toContain('赤い箱')
    expect(align(out)).toBe(out)
  })
  it('決まりの色はその名前になり、変数の名前を壊さない', () => {
    expect(align('<p style="color:#00827a;border-color:var(--teal-8);width:4px">x</p>')).toContain('color:var(--teal-8);border-color:var(--teal-8);width:4px')
    expect(align('<style>p{color:#105151}</style><p>x</p>')).toContain('<style>p{color:var(--teal-9)}</style>')
  })
  it('違う系列の色が、同じ色に潰れない', () => {
    const got = [...align('<svg><rect fill="#c62828"/><rect fill="#1565c0"/><rect fill="#2e7d32"/></svg>').matchAll(/fill="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(got).size).toBe(3)
  })
  it('見た目を指定した図では、色と手書き風を残し、小さい字だけを直す。揃える時は外す', () => {
    const html = '<div class="f-hand f-box" style="color:#c62828;font-size:9px">x</div><svg><text font-size="8">y</text></svg>'
    expect(align(html, true)).toContain('class="f-hand f-box" style="color:#c62828;font-size:12px"')
    expect(align(html, true)).toContain('font-size="14"')
    expect(align(html)).not.toMatch(/f-hand|c62828/)
    // 強調色の差し替えは、指定のある図だけで効く。
    expect(align('<p style="--teal-8:#c62828;--n:3">x</p>', true)).toContain('--teal-8:#c62828')
    expect(align('<p style="--teal-8:#c62828;--n:3">x</p>')).not.toContain('--teal-8')
    expect(align('<p style="--teal-8:#c62828;--n:3">x</p>')).toContain('--n:3')
    expect(align('<div class="f-hand"><script>1</script><p style="background:url(https://e.jp)">x</p></div>', true)).not.toMatch(/script|e\.jp/)
  })
  it('色の読み取りと濃さの計算', () => {
    expect([readColor('#fff'), readColor('rgba(0,0,0,.5)'), readColor('hsl(0,100%,50%)'), readColor('none'), readColor('var(--x)')]).toEqual([[255, 255, 255], [128, 128, 128], [255, 0, 0], undefined, undefined])
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21)
    expect(contrast(readColor(tokens['teal-8'])!, [255, 255, 255])).toBeGreaterThan(4.5)
  })
  it('AIが見た目の指定と言っても、頼みになければアプリの見た目にする', () => {
    const d = doc([])
    const { ids } = articlePrompt(d, { inquiryId: 'd', kind: 'make', cards: ['a'], shape: { kind: 'flow', title: '図', why: '' } })
    const make = (why: string) => readArticle({ inquiryId: 'd', kind: 'make', cards: ['a'], shape: { kind: 'flow', title: '図', why } }, { html: '<p>x</p>', note: '説明', cards: ['m1'], look: 'own' }, ids, d)?.body?.look
    expect([make('流れ'), make('流れ。見た目：手書き風')]).toEqual(['app', 'own'])
  })
})

describe('図の掃除', () => {
  it('動くものと外を読むものを、すべて落とす', () => {
    const bad = `<style>@import url(https://e.jp/a.css);.a{background:url(https://e.jp/b.png);color:#233237;box-shadow:0 0 3px red}.b{background:u/**/rl(https://e.jp/c)}</style>
      <script>x()</script><img src="https://e.jp/i.png" onerror="x()"><a href="javascript:x()">文字</a><form action="https://e.jp"><input></form>
      <iframe srcdoc="<script>1</script>"></iframe><object data="x"></object><embed src="x"><meta http-equiv="refresh" content="0;url=https://e.jp"><base href="https://e.jp"><link rel="stylesheet" href="https://e.jp">
      <div class="a" onclick="x()" style="background-image:url('https://e.jp/d');padding:4px">箱</div>
      <svg viewBox="0 0 10 10" onload="x()"><foreignObject><div>中</div></foreignObject><use href="https://e.jp#a"/><animate onbegin="x()"/><rect fill="url(https://e.jp)" width="4" height="4"/><path marker-end="url(#m)" d="M0 0"/></svg>`
    const out = cleanFigure(bad)
    expect(out).not.toMatch(/script|iframe|object|embed|form|input|meta|<base|<link|<a |<img|foreign|<use|animate|onclick|onload|onerror|href|src=|e\.jp|import|javascript/i)
    expect(out).toContain('color:#233237')
    expect(out).toContain('padding:4px')
    expect(out).toContain('url(#m)')
    expect(out).toContain('文字')
    expect(cleanFigure(out)).toBe(out)
  })
  it('大きすぎるものと空のものは使わない。CSPを必ず付ける', () => {
    expect(cleanFigure('a'.repeat(60_001))).toBe('')
    expect(usable(cleanFigure('<script>1</script>'))).toBe(false)
    expect(usable('<p>図</p>')).toBe(true)
    expect(figureDoc('<p>図</p>', dress)).toContain("default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src http://localhost/assets/")
    expect(policy('')).toContain("font-src 'none'")
  })
  it('材料に見当たらない数字を挙げる', () => {
    expect(strangeNumbers('10℃と25℃', ['最低温度は１０℃'])).toEqual(['25'])
  })
})

describe('貼り付け', () => {
  it('表計算とMarkdownの表が、表になる', () => {
    expect(readTable('季節\t水\n冬\t少')?.map((r) => r.map(a.plain))).toEqual([['季節', '水'], ['冬', '少']])
    expect(readTable('| a | b |\n|---|:-:|\n| 1 | 2 |')?.map((r) => r.map(a.plain))).toEqual([['a', 'b'], ['1', '2']])
    expect(readTable('ただの文')).toBeUndefined()
  })
  it('HTMLの見た目は落とし、意味だけを残す', () => {
    expect(fromHtml('<h2 style="color:red">題</h2><p style="font-size:40px">文<b>太</b><a href="javascript:x()">悪</a><script>x()</script></p><table><tr><td>1</td><td>2</td></tr></table>')).toEqual([
      { type: 'h', level: 2, text: [{ t: '題' }] },
      { type: 'p', text: [{ t: '文' }, { t: '太', b: true }, { t: '悪' }] },
      { type: 'table', rows: [[[{ t: '1' }], [{ t: '2' }]]] },
    ])
  })
  it('Markdownの文を、ブロックに分ける', () => {
    expect(fromText('## 題\n文1\n\n> 引用\n\n```\na\n\nb\n```').map((b) => [b.type, a.textOf(b)])).toEqual([['h', '題'], ['p', '文1'], ['quote', '引用'], ['code', 'a\n\nb']])
  })
})

describe('記事全体の書き直し', () => {
  const h = (id: string, t: string, more: Partial<Part> = {}) => p(id, t, { type: 'h', level: 2, ...more })
  const parts: Part[] = [
    h('h1', '冬', { chapterId: 'x', raw: true }), p('p1', [{ t: '冬は暖かい所に置く', b: true }], { chapterId: 'x', raw: true }),
    p('p2', [{ t: '最低温度は10℃だと書いてある。' }, { c: ['a'] }, { t: 'ほかの文。' }], { chapterId: 'x', raw: true }),
    { id: 'f', type: 'figure', html: '<p>図</p>', text: a.words('図の説明'), cards: ['a'], chapterId: 'x' }, { id: 'q', type: 'quote', text: [{ t: '最低温度' }, { c: ['a'] }], chapterId: 'x' },
    h('h2', '夏', { chapterId: 'y' }), p('p3', [{ t: '夏は水をやる' }, { c: ['b'] }], { chapterId: 'y' }),
  ]
  const base = { ...doc(parts), article: { ...doc(parts).article!, answer: '暖かい所に置く' } }
  const plan = { title: '新しい題', answer: '暖かい所に置こう', tone: '話す', note: '', rewrite: true, sources: '参考', hideCites: true, sections: [{ heading: '', brief: '導入' }, { of: 1, heading: '夏は？', brief: '' }, { of: 0, heading: '冬', brief: '' }] }
  const start = (d = base) => r.startRecast(d, plan, ['ブログ風に'], r.baseOf(d.article!), r.pageOf(d.article!))
  const fill = (d: Inquiry, x: ReturnType<typeof start>, key: string, slots: Parameters<typeof r.fillRecast>[3]) => r.fillRecast(d, x, key, slots, undefined, r.pageOf(d.article!).page.sections[key === 'h1' ? 0 : 1].parts)
  const full = (d = base) => {
    let x = start(d)
    x = r.fillRecast(d, x, x.sections[0].key, [{ body: { type: 'p', text: a.words('はじめに') } }], undefined, [])
    x = fill(d, x, 'h2', [{ body: { type: 'p', text: [{ t: '夏は水！' }, { c: ['b'] }] } }])
    return fill(d, x, 'h1', [{ body: { type: 'p', text: [{ t: '10℃だよ' }, { c: ['a'] }] } }, { keep: 'q' }])
  }

  it('AIに渡す記事に、図のHTMLを入れない', () => {
    expect(JSON.stringify(r.pageOf(base.article!).page)).not.toContain('<p>図')
  })
  it('使うと、順番、見出し、出典、番号の見せ方が変わり、図は置き忘れても残る', () => {
    const next = r.applyRecast(base, full())
    expect(texts(next)).toEqual(['はじめに', '夏は？', '夏は水！', '冬', '10℃だよ', '最低温度', '図の説明', '参考'])
    expect(next.article).toMatchObject({ title: '新しい題', answer: '暖かい所に置こう', hideCites: true })
    expect(next.article!.parts.find((x) => x.id === 'f')).toEqual(parts[3])
    expect(next.article!.parts.find((x) => a.textOf(x) === '夏は水！')).toMatchObject({ chapterId: 'y', raw: true })
    // 見出しが同じなら、元のブロックのままにする。
    expect(next.article!.parts.some((x) => x.id === 'h1')).toBe(true)
    expect(next.plan).toBe(base.plan)
    expect(next.cards).toBe(base.cards)
    expect(r.openRecast({ ...next, advice: { recast: full() } })).toBeDefined()
    const x = full()
    expect(r.openRecast({ ...r.applyRecast(base, x), advice: { recast: x } })).toBeUndefined()
  })
  it('まとまりごとに残せる。書けていない所と、書けなかった所は、今の文のまま', () => {
    const x = { ...full(), pick: { h2: 'now' as const, [r.HEAD]: 'now' as const } }
    const next = r.applyRecast(base, x)
    expect(texts(next)).toContain('夏は水をやる')
    expect(next.article!.title).toBe('問い')
    expect(texts(r.applyRecast(base, start()))).toEqual(['夏', '夏は水をやる', '冬', '冬は暖かい所に置く', '最低温度は10℃だと書いてある。ほかの文。', '図の説明', '最低温度', '参考'])
  })
  it('頼んだ後に本人が変えた所、足した所、消した所を上書きしない', () => {
    const x = full()
    const edited = a.editPart(base, 'p3', { text: a.words('自分で直した') })
    expect(texts(r.applyRecast(edited, x))).toContain('自分で直した')
    expect(texts(r.applyRecast(edited, x))).not.toContain('夏は水！')
    expect(texts(r.applyRecast(edited, { ...x, pick: { h2: 'new' } }))).toContain('夏は水！')
    const [more] = a.insertParts(base, [{ type: 'h', level: 2, text: a.words('秋') }, { type: 'p', text: a.words('秋の文') }], 7)
    expect(texts(r.applyRecast(more, x)).slice(1, 6)).toEqual(['夏は？', '夏は水！', '秋', '秋の文', '冬'])
    const gone = a.withParts(base, parts.slice(0, 5))
    expect(texts(r.applyRecast(gone, x))).not.toContain('夏は水！')
  })
  it('前の記事に戻せる。版は数と大きさに上限がある', () => {
    let d = r.applyRecast(base, full())
    expect(d.article!.olds![0]).toMatchObject({ why: 'ブログ風に', title: '問い' })
    d = r.applyEdition(d, 0)
    expect(d.article!.parts).toEqual(parts)
    expect([d.article!.title, !!d.article!.hideCites, d.article!.olds!.length]).toEqual(['問い', false, 1])
    const e = d.article!.olds![0]
    expect(r.trimEditions(Array(9).fill(e))).toHaveLength(r.EDITIONS)
    const big = { ...e, parts: [p('z', 'あ'.repeat(300_000))] }
    expect(r.trimEditions([big, big, big])).toHaveLength(1)
    expect(r.trimEditions([{ ...big, parts: [p('z', 'あ'.repeat(500_000))] }, e])).toHaveLength(1)
  })
  it('案を重ねて直す時は、案の方を元にし、残すと決めた所は残す', () => {
    const x = { ...full(), pick: { h2: 'now' as const } }
    const seen = r.pageOf(base.article!, x)
    expect(seen.page.sections.map((s) => a.textOf(s.parts[0]))).toEqual(['はじめに', '夏', '冬'])
    const y = r.startRecast(base, { ...plan, sections: [{ of: 0, heading: '', brief: '' }, { of: 1, heading: '夏', brief: '' }, { of: 2, heading: '冬', brief: '' }] }, ['ブログ風に', '短く'], r.baseOf(base.article!), seen, x)
    expect(y.pick).toEqual({ h2: 'now' })
    expect(y.sections.map((s) => s.from)).toEqual([undefined, 'h2', 'h1'])
    expect(y.was).toBe(x.id)
  })
  it('文を変えない頼みでは、文はそのままで、題名と順番だけが変わる', () => {
    const next = r.applyRecast(base, r.startRecast(base, { ...plan, rewrite: false, sections: [{ of: 1, heading: '夏', brief: '' }, { of: 0, heading: '冬', brief: '' }] }, ['順番'], r.baseOf(base.article!), r.pageOf(base.article!)))
    expect(next.article!.parts.slice(0, 7).map((x) => x.id)).toEqual(['h2', 'p3', 'h1', 'p1', 'p2', 'f', 'q'])
  })
  it('外れた根拠、数字、引用、誰の見解かを知らせる', () => {
    const d = { ...base, cards: { ...base.cards, a: card('a', '最低温度は10℃である', { kind: 'view', who: '園芸協会' }) } }
    const old = [p('1', [{ t: '前の文。園芸協会は10℃とする。' }, { c: ['a'] }]), parts[4]]
    expect(r.compare(d, old, [p('2', [{ t: 'だいたい12℃' }, { c: ['a'] }])])).toEqual(['誰の見解かが消えました：園芸協会', '前の文にも材料にもない数字：12', 'なくなった数字：10', '引用が外れました：「最低温度」'])
    expect(r.compare(d, old, [p('2', '園芸協会は10℃とする'), parts[4]].map((x) => ({ ...x, cards: undefined, text: x.text!.filter((t) => !t.c) })))).toEqual(['根拠が外れました：「園芸協会は10℃とする。」'])
    expect(r.compare(d, old, old)).toEqual([])
  })

  const page = r.pageOf(base.article!).page
  const ask = { inquiryId: 'd', kind: 'recast' as const, page, asked: ['ブログ風に'] }
  it('方針の返事は、今のまとまりが1回ずつ入った形に直す。壊れた返事は受け取らない', () => {
    const got = readArticle(ask, { title: '', answer: '', tone: '話す', rewrite: true, note: '', sources: false, sourcesTitle: '', numbers: 'same', sections: [{ of: 0, heading: '', brief: '導入' }, { of: 2, heading: '', brief: '' }, { of: 2, heading: 'x', brief: '' }, { of: 9, heading: 'x', brief: '' }] }, new Map(), base)?.plan
    expect(got?.sections.map((s) => [s.of, s.heading])).toEqual([[undefined, ''], [1, '夏'], [0, '冬']])
    expect([got?.title, got?.answer, got?.sources, got?.hideCites]).toEqual(['問い', '暖かい所に置く', undefined, undefined])
    for (const v of [undefined, 3, {}, { sections: 'a', tone: 'x' }, { sections: [], tone: '' }]) expect(readArticle(ask, v, new Map(), base)).toBeUndefined()
  })
  it('まとまりの返事は、材料にない引用と知らない番号を捨て、事実を含むつなぎ文に印を付ける', () => {
    const ask = { inquiryId: 'd', kind: 'section' as const, page, asked: ['x'], at: 0, plan: { ...plan, sections: [{ of: 0, heading: '冬', brief: '' }] } }
    const { ids, prompt } = articlePrompt(base, ask)
    expect([...ids.values()]).toEqual(['a'])
    expect(prompt).not.toContain('夏は毎日水をやる')
    const got = readArticle(ask, { conclusion: '**暖かい所に**', blocks: [
      { type: 'text', sentences: [{ text: 'どうする？', basis: 'voice', cards: [] }, { text: '3倍になる', basis: 'voice', cards: [] }, { text: '前からの文', basis: 'same', cards: [] }, { text: '10℃', basis: 'material', cards: ['m1', 'm7'] }] },
      { type: 'keep', block: 'b4' }, { type: 'keep', block: 'b4' }, { type: 'keep', block: 'b1' }, { type: 'keep', block: 'b44' }, { type: 'quote', text: '作った引用', card: 'm1' }, { type: 'quote', text: '最低温度', card: 'm1' },
    ] }, ids, base)
    expect(got?.conclusion).toBe('暖かい所に')
    expect(got?.slots).toEqual([{ body: { type: 'p', text: [{ t: 'どうする？' }, { t: '3倍になる', g: true }, { t: '前からの文10℃' }, { c: ['a'] }] } }, { keep: 'f' }, { body: { type: 'quote', text: [{ t: '最低温度' }, { c: ['a'] }] } }])
    expect(readArticle(ask, { blocks: [] }, ids, base)).toBeUndefined()
  })
  it('記事全体の口調を、後から清書する章にも伝える', () => {
    const d = a.patchArticle(base, { asked: ['ブログ風に'] })
    expect(articlePrompt(d, { inquiryId: 'd', kind: 'chapter', chapterId: 'x' }).prompt).toContain('ブログ風に')
    expect(articlePrompt(base, { inquiryId: 'd', kind: 'chapter', chapterId: 'x' }).prompt).not.toContain('記事全体の口調')
  })
})

describe('出典の一覧', () => {
  const src = (id: string, source: Card['source'], more: Partial<Card> = {}) => card(id, id, { source, ...more })
  const cards = [
    src('1', { resourceId: 'w', title: '古い題', url: 'https://e.jp/a#x' }), src('2', { resourceId: 'w2', title: '同じページ', url: 'https://e.jp/a' }),
    src('3', { resourceId: 'pdf', title: '報告書', page: 3 }, { who: '委員会' }), src('4', { resourceId: 'pdf', title: '報告書', page: 12 }),
    src('5', { resourceId: 'dir', title: 'repo', file: '/Users/me/repo/src/app.ts', line: 88 }), src('6', { resourceId: 'gone', title: '/Users/me/秘密/メモ.txt' }),
    card('7', '回答', { kind: 'ai', source: undefined, refs: [{ title: '読んでいない', url: 'https://x.jp/' }, { title: '読んだ', url: 'https://e.jp/a' }, { title: '悪い', url: 'javascript:x()' }] }), card('8', 'メモ', { kind: 'memo', source: undefined }),
  ]
  const d: Inquiry = {
    ...doc([p('1', cards.map((c) => ({ c: [c.id] })))]), cards: Object.fromEntries([...cards, src('9', { resourceId: 'z', title: '使っていない', url: 'https://z.jp' })].map((c) => [c.id, c])),
    resources: [{ id: 'w', type: 'web', title: '付け直した題', site: 'Eサイト', url: 'https://e.jp/a', addedAt: '2026-12-01' }, { id: 'pdf', type: 'pdf', title: '報告書', addedAt: '2026-12-02' }, { id: 'dir', type: 'folder', title: 'repo', path: '/Users/me/repo', addedAt: '2026-12-03' }],
  }
  it('同じ資料をまとめ、題名の変更に追いつき、外した資料も材料に残る題名で載せる', () => {
    const got = r.sourcesOf(d)
    expect(got.rows.map((x) => [x.title, x.site, x.places, x.numbers])).toEqual([['付け直した題', 'Eサイト', [], [1, 2]], ['報告書', undefined, ['3ページ', '12ページ'], [3, 4]], ['repo', undefined, ['app.ts 88行目'], [5]], ['メモ.txt', undefined, [], [6]]])
    expect(got.rows[1].who).toEqual(['委員会'])
  })
  it('このパソコンの中の場所を出さない。読んでいないページは分け、メモは入れない', () => {
    const got = r.sourcesOf(d)
    expect(JSON.stringify(got.rows)).not.toMatch(/Users|秘密|使っていない/)
    expect(got.unread).toEqual([{ title: '読んでいない', url: 'https://x.jp/' }])
    expect(got.without.map((c) => c.id)).toEqual(['7', '8'])
  })
  it('一覧は記事に一つだけで、文字がなくても空として扱わない', () => {
    const one = r.addSources(doc([p('1', 'あ')]))
    expect(r.addSources(one)).toBe(one)
    expect(a.isEmpty({ type: 'sources', text: [] })).toBe(false)
  })
})

describe('図解の頼み', () => {
  it('図の代わりに書かれた文を見つけ、ふつうの文は触らない', () => {
    for (const t of ['図：温度の違い', '【図】温度の違い', '[図]', '（ここに図）', '（ここに図を入れる）', '図1 温度：窓辺 11.2℃ ████', 'グラフ：温度', '窓辺 ──── 奥 ────']) expect(standIn(t).figure, t).toBeDefined()
    expect(standIn('文である。【図】温度の違い。続きの文。')).toEqual({ text: '文である。続きの文。', figure: '温度の違い' })
    for (const t of ['図1に示すように遅い。', '図書館で調べた。', '意図：違う。', 'この図は分かりやすい。', 'グラフにすると分かる。', '図ると言った。', 'a--b', '10〜15℃', 'スーパーーー']) expect(standIn(t), t).toEqual({ text: t })
  })
  const d = doc([p('1', [{ t: '窓辺は11.2℃、奥は14.5℃。' }, { c: ['a'] }], { chapterId: 'x' }), p('2', '後の文', { chapterId: 'x' })])
  d.cards = { ...d.cards, a: card('a', '窓辺は11.2℃、奥は14.5℃'), b: card('b', '夏は毎日水をやる') }
  const body = a.bodyOf(d.article!.parts[0])
  const ask = { inquiryId: 'd', kind: 'fix' as const, body, order: '図解も入れた解説にしよう' }
  const { ids } = articlePrompt(d, ask)
  const no = [...ids].find(([, id]) => id === 'a')![0]
  const text = (...t: string[]) => ({ type: 'text', sentences: t.map((x) => ({ text: x, basis: 'material', cards: [no] })) })
  const read = (blocks: unknown[], note = '') => readArticle(ask, { blocks, note }, ids, d)
  it('文章、表、図に分かれた返事を読む', () => {
    const got = read([text('短い文。'), { type: 'table', rows: [{ cells: ['所', '温度'], cards: [] }, { cells: ['窓辺', '11.2℃'], cards: [no] }] }, { type: 'figure', kind: 'chart', title: '温度の違い', why: '差を見せる', cards: [no] }])
    expect(got?.items?.map((x) => x.body?.type ?? x.want?.kind)).toEqual(['p', 'table', 'chart'])
    expect(got?.items?.[2].want).toEqual({ kind: 'chart', title: '温度の違い', why: '差を見せる', cards: ['a'] })
  })
  it('「図：〜」と返ってきたら本文に入れず、図を作る頼みに変える', () => {
    const got = read([text('短い文。', '図：温度の違い')])
    expect(got?.items?.map((x) => x.body?.type ?? 'want')).toEqual(['p', 'want'])
    expect(a.textOf(got!.items![0].body!)).toBe('短い文。')
    expect(got?.items?.[1].want).toMatchObject({ kind: 'auto', title: '温度の違い', cards: ['a'] })
    // 本物の図も頼まれている時は、二つにしない。
    expect(read([text('文。', '図：温度'), { type: 'figure', kind: 'flow', title: '温度', why: '', cards: [no] }])?.items?.filter((x) => x.want)).toHaveLength(1)
  })
  it('数字も材料もない図は作らず、理由を伝える', () => {
    const no2 = articlePrompt(d, { ...ask, cards: ['b'] }).ids
    const n = [...no2].find(([, id]) => id === 'b')![0]
    expect(readArticle(ask, { blocks: [{ type: 'keep', block: 'b1' }, { type: 'figure', kind: 'chart', title: 'x', why: '', cards: [n] }], note: '' }, no2, d)).toEqual({ items: [{ body }], note: '図にできる材料が足りないので、図は足していません。' })
    expect(read([], '材料に数字がありません。')).toEqual({ items: [], note: '材料に数字がありません。' })
    expect(read([])).toBeUndefined()
  })
  const items = [{ id: 'i1', body: { type: 'p' as const, text: a.words('直した文') } }, { id: 'i2', want: { kind: 'flow' as const, title: '図', why: '', cards: ['a'] }, body: { type: 'figure' as const, html: '<p>図</p>', text: a.words('説明'), cards: ['a'] } }, { id: 'i3', body: { type: 'table' as const, rows: [[a.words('x')]] } }]
  it('一つのブロックを複数に置き換え、前の文は版に残す', () => {
    const next = a.placeFix(d, '1', items)
    expect(next.article!.parts.map((x) => x.type)).toEqual(['p', 'figure', 'table', 'p'])
    expect(next.article!.parts[0]).toMatchObject({ id: '1', chapterId: 'x' })
    expect(next.article!.parts[0].versions![0].body).toEqual(body)
    expect(next.article!.parts[1]).toMatchObject({ chapterId: 'x', cards: ['a'] })
  })
  it('図だけ、文章だけを選べる。描けなかった図は入らない', () => {
    const only = a.placeFix(d, '1', items.map((x) => (x.id === 'i2' ? x : { ...x, off: true as const })))
    expect(only.article!.parts.map((x) => x.type)).toEqual(['p', 'figure', 'p'])
    expect(only.article!.parts[0]).toEqual(d.article!.parts[0])
    const words = a.placeFix(d, '1', [items[0], { id: 'i2', want: items[1].want }])
    expect(words.article!.parts.map((x) => x.type)).toEqual(['p', 'p'])
    expect(a.placeFix(d, '1', [{ id: 'i2', want: items[1].want }])).toBe(d)
  })
  it('記事全体の案に足す図は3つまで。描けるまで、使わない時は記事に入らない', () => {
    const d5 = doc([1, 2, 3, 4, 5].flatMap((n) => [p(`h${n}`, `題${n}`, { type: 'h', level: 2 }), p(`p${n}`, [{ t: '文' }, { c: ['a'] }])]))
    const page = r.pageOf(d5.article!).page
    const plan = readArticle({ inquiryId: 'd', kind: 'recast', page, asked: ['図解も'] }, { title: '', answer: '', tone: 't', rewrite: false, note: '', sources: false, sourcesTitle: '', numbers: 'same', sections: [1, 2, 3, 4, 5].map((n) => ({ of: n, heading: '', brief: '', figure: `図${n}` })) }, new Map(), d5)!.plan!
    expect(plan.sections.filter((s) => s.figure)).toHaveLength(3)
    const x = r.startRecast(d5, plan, ['図解も'], r.baseOf(d5.article!), r.pageOf(d5.article!))
    expect(r.undrawn(x)).toHaveLength(3)
    expect(r.applyRecast(d5, x).article!.parts.map((p) => p.id)).toEqual(d5.article!.parts.map((p) => p.id))
    const slot = r.undrawn(x)[0].id
    const put = (patch: object) => ({ ...x, sections: x.sections.map((s) => ({ ...s, slots: s.slots!.map((t) => (t.id === slot ? { ...t, ...patch } : t)) })) })
    expect(r.applyRecast(d5, put({ body: items[1].body })).article!.parts.map((p) => p.type)).toEqual(['h', 'p', 'figure', 'h', 'p', 'h', 'p', 'h', 'p', 'h', 'p'])
    expect(r.applyRecast(d5, put({ body: items[1].body, off: true })).article!.parts).toHaveLength(10)
  })
})
