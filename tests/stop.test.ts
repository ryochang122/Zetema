import { describe, expect, it } from 'vitest'
import type { Inquiry } from '../shared/types'
import { partOf, readQuotes } from '../server/quotes'
import { extract, pmcOf, readBioc, wall } from '../server/web'
import { leadFor, leadsOf } from '../src/leads'
import { focusOf, nextStep } from '../src/next'
import { ofPages, sentences } from '../src/passages'
import { modeFor } from '../src/talks'

const link = (title: string, url: string) => `[${title}](${url}) は、確かめられます。`
const desk = (p: Partial<Inquiry> = {}) => ({
  id: 'd', title: '大きな問い', premises: [], resources: [], chat: [],
  questions: [{ id: 'q1', text: '一つ目' }, { id: 'q2', text: '二つ目' }], cards: {}, columns: { q1: [], q2: [], inbox: [] }, ...p,
} as unknown as Inquiry)
const found = [{ id: 'a', role: 'ai', q: 'q1', text: link('Sleep inertia: current insights (Hilditch, 2019)', 'https://example.org/a') }] as Inquiry['chat']

describe('資料を開く', () => {
  it('確認の画面を、本文と取り違えない', () => {
    expect(wall('ブラウザをチェックしています - reCAPTCHA', [])).toBe(true)
    expect(wall('Just a moment...', [{ type: 'p', text: 'Checking your browser' }])).toBe(true)
    expect(wall('CAPTCHAの歴史', [{ type: 'p', text: '本文。'.repeat(500) }])).toBe(false)
  })
  it('PMCの番号は、公式の場所だけから取り出す', () => {
    expect(pmcOf(new URL('https://pmc.ncbi.nlm.nih.gov/articles/PMC6710480/pdf/x.pdf'))).toBe('PMC6710480')
    expect(pmcOf(new URL('https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6710480/'))).toBe('PMC6710480')
    expect(pmcOf(new URL('https://evilncbi.nlm.nih.gov.example.com/PMC6710480'))).toBeUndefined()
  })
  it('配られた本文から、題名、見出し、本文を取り出し、参考文献は外す', () => {
    const p = (section_type: string, type: string, text: string) => ({ infons: { section_type, type }, text })
    const got = readBioc([{ documents: [{ passages: [p('TITLE', 'front', 'Naps'), p('INTRO', 'title_1', 'Introduction'), p('INTRO', 'paragraph', 'Short naps help.'), p('REF', 'ref', 'Someone 2001')] }] }])
    expect(got).toEqual({ title: 'Naps', blocks: [{ type: 'h', text: 'Introduction' }, { type: 'p', text: 'Short naps help.' }] })
    expect(readBioc('No result')).toBeUndefined()
  })
  it('紹介だけのページから、本文のPDFを見つける', () => {
    const got = extract('<html><head><title>T</title><meta name="citation_pdf_url" content="/a.pdf"></head><body><p>紹介です。</p><a href="/a.pdf?attachment=true">cloud_download</a></body></html>', 'https://example.org/x')
    expect(got.pdfs).toEqual([{ title: '本文のPDF', url: 'https://example.org/a.pdf' }])
  })
  it('手で入れたPDFは、1ページ目に題名がある時だけつなぐ', () => {
    const d = desk({ chat: found })
    expect(leadFor(d, 'REVIEW\nSleep inertia:\ncurrent insights\nHilditch')?.url).toBe('https://example.org/a')
    expect(leadFor(d, 'Sleep and other current things about inertia insights')).toBeUndefined()
  })
  it('前に入った確認の画面は、読めた資料に数えない', () => {
    const r = (title: string) => leadsOf(desk({ chat: found, resources: [{ id: 'r', type: 'web', title, url: 'https://example.org/a', addedAt: '' }] }))[0].resourceId
    expect(r('ブラウザをチェックしています - reCAPTCHA')).toBeUndefined()
    expect(r('本物の題名')).toBe('r')
  })
})

describe('材料の候補', () => {
  it('文献の番号や略語では切らず、文ごとに分ける', () => {
    expect(sentences('Naps help.39 Hilditch et al. found more. It was 0.5 h. 次の文。「はい。」と言う。')).toEqual(['Naps help.39', 'Hilditch et al. found more.', 'It was 0.5 h.', '次の文。', '「はい。」と言う。'])
  })
  it('ページをまたぐ文をつなぎ、どのページにもある行を外す', () => {
    const got = ofPages(['Journal 1\nThe first sentence of this page goes on', 'Journal 2\nto the next page. The second sentence stays here.', 'Journal 3\nThe third page has one more sentence.'])
    expect(got[0]).toEqual({ text: 'The first sentence of this page goes on to the next page.', page: 1 })
    expect(got.map((s) => s.text).join()).not.toContain('Journal')
  })
  it('原文は資料から取り出し、ない番号と重なりは捨てる', () => {
    const part = partOf({ resource: {} as never, blocks: [{ type: 'p', text: 'One is here. Two is there. Three is last.' }] })
    const item = (from: number, to: number) => ({ from, to, ja: '', why: '', kind: 'fact', check: 9 })
    const got = readQuotes({ items: [item(1, 2), item(2, 3), item(9, 9), item(3, 1)], note: '' }, desk(), { inquiryId: 'd', kind: 'quotes', questionId: 'q1' }, part, () => 'x')!
    expect(got.list).toEqual([{ id: 'x', text: 'One is here. Two is there.', quote: 'One is here. Two is there.', why: '', kind: 'fact', block: 0 }])
  })
})

describe('頼み方', () => {
  it('書いた文に合わせて選ぶ。開いた資料がない時は、抜き出しにしない', () => {
    const t = 'この資料で今の小さい問いに関連する記述を抽出して'
    expect(modeFor('auto', t, true)).toBe('pick')
    expect(modeFor('auto', t, false)).not.toBe('pick')
    expect(modeFor('auto', '昼寝の論文を探して', false)).toBe('find')
    expect(modeFor('auto', '私の考えに反論して', false)).toBe('deep')
    expect(modeFor('auto', '日本の昼寝って何？', false)).toBe('ask')
    expect(modeFor('ask', '昼寝の論文を探して', false)).toBe('ask')
  })
})

describe('次の一歩', () => {
  const kind = (d: Inquiry) => nextStep(d, 'q1')?.kind
  it('資料を探し、選び、読み、抜き出し、答える順に進む', () => {
    let d = desk()
    expect(kind(d)).toBe('seek')
    d = desk({ chat: found })
    expect(kind(d)).toBe('choose')
    const key = leadsOf(d)[0].key
    d = { ...d, leads: { [key]: { state: 'next' } } }
    expect(kind(d)).toBe('read')
    d = { ...d, resources: [{ id: 'r', type: 'web', title: 'x', url: 'https://example.org/a', addedAt: '' }] }
    expect(kind(d)).toBe('pick')
    expect(nextStep(d, 'q1', 'r')?.kind).toBe('seek')
    d = { ...d, cards: { c: { id: 'c', kind: 'fact', text: 'あ', createdAt: '', source: { resourceId: 'r', title: 'x' } } }, columns: { ...d.columns, q1: ['c'] } }
    expect(kind(d)).toBe('answer')
    d = { ...d, questions: [{ ...d.questions[0], answer: '分かった' }, d.questions[1]] }
    expect(kind(d)).toBe('back')
    d = { ...d, big: { seen: { q1: '分かった' } } }
    expect(nextStep(d, 'q1')).toMatchObject({ kind: 'move', q: { id: 'q2' } })
    expect(focusOf(d)?.id).toBe('q2')
  })
  it('探しても見つからなかった時は、見切りを付ける道を示す', () => {
    const d = desk({ chat: [{ id: 'a', role: 'ai', q: 'q1', mode: 'find', text: '見つかりませんでした' }] })
    expect(nextStep(d, 'q1')).toMatchObject({ kind: 'seek', again: true })
  })
})
