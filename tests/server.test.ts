import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Inquiry, Resource } from '../shared/types'
import { buildPrompt } from '../server/ai'
import { createApp } from '../server/app'
import { readJson, readPlan } from '../server/plan'
import { Store } from '../server/store'
import { decode, extract } from '../server/web'

let app: ReturnType<typeof createApp>
let dir: string
const req = (path: string, init: RequestInit = {}, host = 'localhost:4710') =>
  app.request(`http://${host}${path}`, { ...init, headers: { host, ...(init.headers as Record<string, string>) } })
const post = (path: string, body: unknown) => req(path, { method: 'POST', body: JSON.stringify(body) })

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'desk-'))
  const store = new Store(join(dir, 'data'))
  await store.init()
  app = createApp(store, 4710)
})

describe('保存', () => {
  it('古い内容で上書きしない', async () => {
    const d = (await (await post('/api/inquiries', { title: '問い' })).json()) as Inquiry
    const put = (x: Inquiry) => req(`/api/inquiries/${d.id}`, { method: 'PUT', headers: { 'x-desk': '2' }, body: JSON.stringify(x) })
    expect(await (await put({ ...d, title: '1' })).json()).toEqual({ rev: 2 })
    expect((await put({ ...d, title: '2' })).status).toBe(409)
    expect(((await (await req(`/api/inquiries/${d.id}`)).json()) as Inquiry).title).toBe('1')
  })
  it('前の版の画面からの保存は断り、中身を変えない', async () => {
    const d = (await (await post('/api/inquiries', { title: '問い' })).json()) as Inquiry
    const res = await req(`/api/inquiries/${d.id}`, { method: 'PUT', body: JSON.stringify({ ...d, title: '前の画面' }) })
    expect(res.status).toBe(426)
    expect(((await res.json()) as { error: string }).error).toContain('再読み込み')
    expect(await (await req(`/api/inquiries/${d.id}`)).json()).toEqual(d)
  })
  it('片付けた問いを戻せる', async () => {
    const d = (await (await post('/api/inquiries', { title: '問い' })).json()) as Inquiry
    await req(`/api/inquiries/${d.id}`, { method: 'DELETE' })
    expect(await (await req('/api/inquiries')).json()).toEqual([])
    await req(`/api/inquiries/${d.id}/restore`, { method: 'POST' })
    expect(await (await req('/api/inquiries')).json()).toHaveLength(1)
  })
})

describe('守り', () => {
  it('ほかのサイトからの呼び出しを断る', async () => {
    expect((await req('/api/inquiries', { headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await req('/api/inquiries', { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403)
    expect((await req('/api/inquiries', {}, 'evil.example:4710')).status).toBe(403)
    expect((await req('/api/inquiries/..%2F..%2Fpackage')).status).toBe(404)
  })
  it('登録したフォルダの外と隠しファイルを読ませない', async () => {
    const root = join(dir, 'src')
    await mkdir(root)
    await writeFile(join(root, 'a.ts'), 'const a = 1')
    await writeFile(join(root, '.env'), 'SECRET=1')
    await writeFile(join(dir, 'secret.txt'), 'secret')
    await symlink(join(dir, 'secret.txt'), join(root, 'link.txt'))
    const r = (await (await post('/api/import/local', { path: root })).json()) as Resource
    const read = (f: string) => req(`/api/resources/${r.id}/file?file=${encodeURIComponent(f)}`)
    expect(await (await read('a.ts')).json()).toEqual({ text: 'const a = 1' })
    for (const f of ['../secret.txt', 'link.txt', '.env']) expect((await read(f)).status).toBe(422)
    expect(await (await req(`/api/resources/${r.id}/tree`)).json()).toEqual({ files: ['a.ts'], truncated: false })
  })
})

describe('Web記事', () => {
  it('本文を段落に分け、埋め込まれたコードを捨てる', () => {
    const body = '明るい日陰で育てます。'.repeat(20)
    const page = extract(
      `<html><head><title>題</title><meta property="og:site_name" content="園芸"></head><body><nav>メニュー</nav><article><h2>置き場所</h2><p>${body}</p><ul><li>水は控える</li></ul><p>${body}<script>alert(1)</script></p></article></body></html>`,
      'https://example.com/a',
    )
    expect(page.site).toBe('園芸')
    expect(page.blocks.map((b) => b.type)).toEqual(['h', 'p', 'li', 'p'])
    expect(JSON.stringify(page.blocks)).not.toContain('alert')
  })
  it('Shift_JISのページも読める', () => {
    const bytes = new Uint8Array([...Buffer.from('<meta charset="Shift_JIS">'), 0x90, 0x85])
    expect(decode(bytes, 'text/html')).toContain('水')
  })
})

it('AIには、選んだ材料と前提だけを渡す', () => {
  const card = (id: string, text: string) => ({ id, kind: 'view' as const, text, who: '協会', createdAt: '' })
  const doc: Inquiry = {
    id: 'x', rev: 1, title: '育て方', premises: ['東向きの窓'], questions: [{ id: 'q', text: '水' }], columns: { q: ['a', 'b'], inbox: [] },
    cards: { a: card('a', '控える'), b: card('b', '毎日') }, resources: [], chat: [], createdAt: '', updatedAt: '',
  }
  const p = buildPrompt(doc, 'どっち？', ['a'])
  expect(p).toContain('東向きの窓')
  expect(p).toContain('[見解：協会] 控える')
  expect(p).not.toContain('毎日')
  expect(buildPrompt(doc, 'どっち？', [])).toContain('毎日')
})

it('AIに渡す資料の題名は、机で付け直した方を使う', async () => {
  const bin = join(dir, 'claude.mjs')
  await writeFile(bin, `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
if (process.argv[2] === '--help') console.log('--tools')
else {
  let s = ''
  for await (const c of process.stdin) s += c
  writeFileSync(${JSON.stringify(join(dir, 'prompt.txt'))}, s)
  console.log(JSON.stringify({ type: 'result', is_error: false, result: 'はい' }))
}`, { mode: 0o755 })
  vi.stubEnv('CLAUDE_BIN', bin)
  try {
    const d = (await (await post('/api/inquiries', { title: '問い' })).json()) as Inquiry
    const r = (await (await post('/api/import/text', { title: '元の題名', text: '本文' })).json()) as Resource
    await req(`/api/inquiries/${d.id}`, { method: 'PUT', headers: { 'x-desk': '2' }, body: JSON.stringify({ ...d, resources: [{ ...r, title: '付け直した題名' }] }) })
    await (await post('/api/ai', { inquiryId: d.id, message: '要点は？', cardIds: [], resourceId: r.id, web: false })).text()
    const prompt = await readFile(join(dir, 'prompt.txt'), 'utf8')
    expect(prompt).toContain('開いている資料「付け直した題名」')
    expect(prompt).not.toContain('元の題名')
  } finally {
    vi.unstubAllEnvs()
  }
})

describe('組み立てる時のAIの返事', () => {
  const ids = new Map([['m1', 'a'], ['m2', 'b']])
  let n = 0
  const read = (kind: 'outlines' | 'conclusion' | 'notes', v: unknown) => readPlan(kind, v, ids, [{ id: 'c1', title: '', cards: [], conclusion: '' }], () => `id${++n}`)
  it('ない材料と重なった材料を捨て、件数と長さを抑える', () => {
    const chapters = [{ title: 'あ'.repeat(200), cards: ['m1', 'm9', 'm1', 3] }, { title: 'い', cards: ['m1', 'm2'] }, { title: ' ' }]
    const got = read('outlines', { outlines: Array(5).fill({ title: '筋', why: 1, chapters }) })!.outlines!
    expect(got).toHaveLength(3)
    expect(got[0].chapters.map((c) => c.cards)).toEqual([['a'], ['b']])
    expect(got[0].chapters[0].title).toHaveLength(60)
  })
  it('壊れた返事は受け取らない', () => {
    for (const v of [undefined, null, 'x', [], {}, { outlines: 'x' }, { outlines: [null, { title: 1 }] }]) expect(read('outlines', v)).toBeUndefined()
    expect(read('conclusion', { drafts: [{ text: '' }] })).toBeUndefined()
    expect(read('notes', { notes: [{ kind: '?', text: 'x', question: 'y' }] })).toBeUndefined()
    expect(read('notes', { notes: [] })).toEqual({ notes: [] })
  })
  it('前後に文が付いたJSONも読む', () => {
    expect(readJson('はい。\n```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(readJson('{"a":')).toBeUndefined()
  })
  it('章のない章番号は、章なしの指摘にする', () => {
    const note = { kind: 'missing', text: '足りない', question: '何か' }
    expect(read('notes', { notes: [{ ...note, chapter: 1 }, { ...note, chapter: 9 }] })!.notes!.map((x) => x.chapterId)).toEqual(['c1', undefined])
  })
})
