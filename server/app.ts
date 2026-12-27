import { partOf, QUOTES_SCHEMA, quotesPrompt, readQuotes, SYSTEM_QUOTES } from './quotes'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { CLIENT } from '../shared/types'
import type { ArticleAsk, AskBody, AskEvent, Block, Feature, FileChange, Inquiry, AssistAsk, OutAsk, PlanAsk, ShelfItem, ShelfPatch } from '../shared/types'
import { ARTICLE_SCHEMA, articlePrompt, readArticle, SYSTEM_ARTICLE } from './article'
import { ask, buildPrompt, chatSystem, status, type Extra, type Shape } from './ai'
import { modeOf, usesWeb } from '../src/talks'
import { chatJob, MODELS, type Job } from './models'
import { SYSTEM_TITLE, TITLE_SCHEMA, readTitle, titlePrompt } from './title'
import { checkFiles } from './digest'
import { markLocal, pick, readLocal, resolveLocal, tree } from './local'
import { OUT_SCHEMA, outPrompt, readOut, SYSTEM_OUT } from './out'
import { JA_SCHEMA, jaPrompt, ASSIST_SCHEMA, assistPrompt, readJa, readAssist, SYSTEM_JA, SYSTEM_ASSIST } from './assist'
import { heicToJpeg, readPages, wrapJpeg } from './ocr'
import { planPrompt, readJson, readPlan, SCHEMA, SYSTEM_PLAN } from './plan'
import { ASK_SCHEMA, askPrompt, DUE_SCHEMA, duePrompt, readDues, readReply, readThemes, SYSTEM_SHELF, THEME_SCHEMA, themePrompt } from './shelf'
import { Conflict, NotFound, type Store } from './store'
import { fetchUrl, ImportError } from './web'

const IMAGES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export function createApp(store: Store, port: number) {
  const app = new Hono()
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`])

  // ほかのサイトを開いている時に、そこからこのアプリの中身を読まれたり書き換えられたりしないようにする。
  app.use('*', async (c, next) => {
    if (!hosts.has(c.req.header('host') ?? '')) return c.text('forbidden', 403)
    const origin = c.req.header('origin')
    if (origin && !hosts.has(origin.replace(/^http:\/\//, ''))) return c.text('forbidden', 403)
    const site = c.req.header('sec-fetch-site')
    if (c.req.path.startsWith('/api/') && site && site !== 'same-origin' && site !== 'none') return c.text('forbidden', 403)
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
  })

  app.onError((e, c) => {
    if (e instanceof Conflict) return c.json({ error: e.message }, 409)
    if (e instanceof NotFound) return c.json({ error: e.message }, 404)
    if (e instanceof ImportError) return c.json({ error: e.message }, 422)
    console.error(e)
    return c.json({ error: 'うまく処理できませんでした' }, 500)
  })

  app.get('/api/inquiries', async (c) => c.json(await store.list()))
  app.get('/api/trash', async (c) => c.json(await store.trashed()))
  app.post('/api/inquiries', async (c) => {
    const { title, scout, table } = await c.req.json<{ title: string; scout?: boolean; table?: boolean }>()
    if (!title?.trim()) throw new ImportError('問いを書いてください')
    return c.json(await store.create(title.trim(), { ...(scout && { scout: { on: true } }), ...(table && { layout: 'table' as const }) }))
  })
  app.get('/api/inquiries/:id', async (c) => c.json(await store.get(c.req.param('id'))))
  app.put('/api/inquiries/:id', async (c) => {
    // 前の版の画面は、断られた分をブラウザに控える。再読み込みすると、新しい画面がその控えを取り込む。
    if (!c.req.header(CLIENT)) return c.json({ error: 'アプリが新しくなりました。この画面を再読み込みしてください。書いた分は、再読み込みの後に入ります' }, 426)
    return c.json({ rev: await store.save(c.req.param('id'), await c.req.json<Inquiry>()) })
  })
  app.delete('/api/inquiries/:id', async (c) => {
    await store.trash(c.req.param('id'))
    return c.json({ ok: true })
  })
  app.post('/api/inquiries/:id/restore', async (c) => {
    await store.restore(c.req.param('id'))
    return c.json({ ok: true })
  })

  app.post('/api/import/url', async (c) => {
    const { url } = await c.req.json<{ url: string }>()
    const got = await fetchUrl(url)
    if (got.type === 'pdf') {
      return c.json(await store.addResource({ type: 'pdf', title: got.title, url: got.url }, { mime: 'application/pdf' }, got.bytes))
    }
    return c.json(await store.addResource({ type: 'web', title: got.title, site: got.site, url: got.url, ...(got.pdfs?.length && { pdfs: got.pdfs }) }, { blocks: got.blocks }))
  })
  app.post('/api/import/text', async (c) => {
    const { title, text } = await c.req.json<{ title: string; text: string }>()
    const blocks: Block[] = text.split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => ({ type: 'p', text: t }))
    if (!blocks.length) throw new ImportError('文字が入っていません')
    return c.json(await store.addResource({ type: 'text', title }, { blocks }))
  })
  app.post('/api/import/file', bodyLimit({ maxSize: 200 * 1024 * 1024, onError: (c) => c.json({ error: '200MBを超えるファイルは取り込めません' }, 413) }), async (c) => {
    const name = decodeURIComponent(c.req.header('x-name') ?? '資料')
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    const mime = (c.req.header('content-type') ?? '').split(';')[0]
    if (Buffer.from(bytes.subarray(0, 5)).toString() === '%PDF-') {
      return c.json(await store.addResource({ type: 'pdf', title: name.replace(/\.pdf$/i, '') }, { mime: 'application/pdf' }, bytes))
    }
    if (/^image\/hei[cf]$/.test(mime) || /\.hei[cf]$/i.test(name)) {
      return c.json(await store.addResource({ type: 'image', title: name.replace(/\.hei[cf]$/i, '') }, { mime: 'image/jpeg' }, await heicToJpeg(bytes)))
    }
    if (IMAGES.has(mime)) return c.json(await store.addResource({ type: 'image', title: name }, { mime }, bytes))
    if (bytes.subarray(0, 8000).includes(0)) throw new ImportError(`「${name}」は、まだ対応していない形式です。PDF、画像、文字のファイルを取り込めます`)
    const text = new TextDecoder().decode(bytes)
    return c.json(await store.addResource({ type: 'text', title: name }, { blocks: [{ type: 'pre', text }] }))
  })
  app.post('/api/import/local', async (c) => {
    const { path } = await c.req.json<{ path: string }>()
    return c.json(await store.addResource(await resolveLocal(path)))
  })
  app.post('/api/pick', async (c) => {
    const { kind } = await c.req.json<{ kind: 'file' | 'folder' }>()
    return c.json({ path: await pick(kind === 'folder' ? 'folder' : 'file') })
  })

  app.get('/api/resources/:id', async (c) => c.json(await store.content(c.req.param('id'))))
  app.put('/api/resources/:id/pages', async (c) => {
    await store.setPages(c.req.param('id'), await c.req.json<string[]>())
    return c.json({ ok: true })
  })
  // 文字の読み取り。写真は、画面がJPEGに直したものを受け取る。
  app.post('/api/resources/:id/ocr', async (c) => {
    const id = c.req.param('id')
    const { resource } = await store.content(id)
    const photo = resource.type === 'image'
    const pages = photo ? [1] : (await c.req.json<number[]>()).filter((n) => Number.isInteger(n) && n > 0).slice(0, 8)
    if (!pages.length || (!photo && resource.type !== 'pdf')) throw new ImportError('読み取るページがありません')
    const pdf = photo ? wrapJpeg(new Uint8Array(await c.req.arrayBuffer())) : await store.raw(id)
    const got = await readPages(pdf, pages, c.req.raw.signal)
    await store.patchContent(id, (x) => {
      const lines = { ...x.lines, ...Object.fromEntries(pages.map((n) => [n, got[n] ?? []])) }
      const text = [...(x.pages ?? [])]
      for (const n of pages) { while (text.length < n) text.push(''); text[n - 1] = (got[n] ?? []).map((l) => l.t).join('\n') }
      return { lines, pages: text }
    })
    return c.json(got)
  })
  app.post('/api/resources/:id/ja', async (c) => {
    const { texts } = await c.req.json<{ texts: string[] }>()
    const id = c.req.param('id')
    const { resource, ja = {} } = await store.content(id)
    const need = [...new Set(texts)].filter((t) => t.trim() && !ja[t]).slice(0, 60)
    if (!need.length) return c.json(Object.fromEntries(texts.map((t) => [t, ja[t]])))
    return order(c, 'read.ja', jaPrompt(resource.title, need), { system: SYSTEM_JA, schema: JA_SCHEMA }, (v) => {
      const got = readJa(v, need.length)
      if (!got) return
      const add = Object.fromEntries(need.flatMap((t, i) => (got[i] ? [[t, got[i]]] : [])))
      void store.patchContent(id, (x) => ({ ja: { ...x.ja, ...add } })).catch(console.error)
      return { ...Object.fromEntries(texts.filter((t) => ja[t]).map((t) => [t, ja[t]])), ...add }
    })
  })
  app.post('/api/practice', async (c) => {
    await store.setPractice()
    return c.json({ ok: true })
  })
  app.get('/api/used', async (c) => c.json(await store.used()))
  app.post('/api/used', async (c) => c.json(await store.countUsed((await c.req.json<{ feature: Feature }>()).feature)))

  app.get('/api/resources/:id/raw', async (c) => {
    const { mime } = await store.content(c.req.param('id'))
    const raw = await store.raw(c.req.param('id'))
    return c.body(new Uint8Array(raw), 200, { 'Content-Type': mime ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' })
  })
  app.get('/api/resources/:id/tree', async (c) => {
    const { resource } = await store.content(c.req.param('id'))
    if (resource.type !== 'folder' || !resource.path) throw new NotFound('フォルダではありません')
    return c.json(await tree(resource.path))
  })
  const local = async (id: string, file?: string) => {
    const { resource } = await store.content(id)
    if (!resource.path) throw new NotFound('ローカルの資料ではありません')
    if (resource.type === 'folder' && !file) throw new NotFound('ファイルを選んでください')
    return readLocal(resource.path, resource.type === 'folder' ? file : undefined)
  }
  app.get('/api/resources/:id/file', async (c) => c.json({ text: await local(c.req.param('id'), c.req.query('file')) }))

  app.get('/api/ai', async (c) => c.json(await status()))
  app.post('/api/ai', async (c) => {
    const body = await c.req.json<AskBody>()
    const doc = await store.get(body.inquiryId)
    let extra: Extra | undefined
    if (body.resourceId) {
      const { resource, blocks, pages } = await store.content(body.resourceId)
      const text = blocks
        ? blocks.map((b) => b.text).join('\n')
        : pages
          ? pages.map((p, i) => `[${i + 1}ページ]\n${p}`).join('\n')
          : resource.path && (resource.type === 'file' || body.file)
            ? await local(resource.id, body.file)
            : ''
      // 題名は机で付け直せるので、取り込んだ時の題名より机の方を使う。
      const title = doc.resources.find((r) => r.id === resource.id)?.title ?? resource.title
      if (text) extra = { title: body.file ?? title, text }
    }
    const asked = modeOf(body.mode)?.id ?? 'ask'
    const mode = asked === 'pick' ? 'ask' : asked
    const prompt = buildPrompt(doc, body.message, body.cardIds, extra, body.questionId, body.talk)
    const abort = new AbortController()
    c.req.raw.signal.addEventListener('abort', () => abort.abort())
    const enc = new TextEncoder()
    const stream = new ReadableStream({
      async start(ctl) {
        const emit = (e: AskEvent) => {
          if (!abort.signal.aborted) ctl.enqueue(enc.encode(JSON.stringify(e) + '\n'))
        }
        await ask(prompt, usesWeb(mode), join(store.root, 'ai'), abort.signal, emit, { system: chatSystem(mode) }, MODELS[chatJob(mode, body.strong)])
        if (!abort.signal.aborted) ctl.close()
      },
      cancel: () => abort.abort(),
    })
    return c.body(stream, 200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' })
  })

  /** 決まった形の返事を頼み、確かめて返す。 */
  const order = async (c: Context, job: Job, prompt: string, shape: Shape, check: (v: unknown) => object | undefined, web = false) => {
    let text = ''
    let error = ''
    await ask(prompt, web, join(store.root, 'ai'), c.req.raw.signal, (e) => {
      if (e.t === 'done') text = e.text
      if (e.t === 'error') error = e.text
    }, shape, MODELS[job])
    if (error) return c.json({ error }, 502)
    const got = check(readJson(text))
    return got ? c.json(got) : c.json({ error: 'うまく受け取れませんでした。もう一度頼んでください' }, 502)
  }

  /** 会話に短い題名を付ける。付けられなくても、最初の質問が題名になる。 */
  app.post('/api/talk/title', async (c) => {
    const { question, answer } = await c.req.json<{ question: string; answer: string }>()
    if (!question?.trim()) throw new ImportError('質問がありません')
    return order(c, 'talk.title', titlePrompt(question, answer ?? ''), { system: SYSTEM_TITLE, schema: TITLE_SCHEMA }, readTitle)
  })

  app.post('/api/assist', async (c) => {
    const body = await c.req.json<AssistAsk>()
    if (body.kind === 'quotes') {
      const [doc, content] = await Promise.all([store.get(body.inquiryId), store.content(body.resourceId ?? '')])
      const q = doc.questions.find((x) => x.id === body.questionId)
      if (!q) throw new NotFound('どの小さな問いの材料を探すかを、選んでください')
      const part = partOf(content, body.from)
      if (!part.list.length) throw new ImportError('この資料には、まだ読める文字がありません。文字の読み取りが終わってから、もう一度押してください')
      const title = doc.resources.find((r) => r.id === body.resourceId)?.title ?? content.resource.title
      return order(c, 'assist.quotes', quotesPrompt(doc, body, title, part), { system: SYSTEM_QUOTES, schema: QUOTES_SCHEMA }, (v) => {
        const got = readQuotes(v, doc, body, part, randomUUID)
        if (!got) return
        // 続きを探した時は、前の候補の後ろに足す。
        const had = body.from ? content.picks?.[q.id]?.list ?? [] : []
        const picks = { ...got, list: [...had, ...got.list], ...(had.length && got.range && { range: [1, got.range[1]] as [number, number] }) }
        void store.patchContent(body.resourceId!, (x) => ({ picks: { ...x.picks, [q.id]: picks } })).catch(console.error)
        return { picks }
      })
    }
    if (!Object.hasOwn(ASSIST_SCHEMA, body.kind)) throw new ImportError('頼みごとの種類が違います')
    const doc = await store.get(body.inquiryId)
    const kind = body.kind
    if (kind === 'checks' && !doc.questions.some((q) => q.id === body.questionId)) throw new NotFound('この問いは見つかりません')
    return order(c, `assist.${kind}`, assistPrompt(doc, body), { system: SYSTEM_ASSIST, schema: ASSIST_SCHEMA[kind] }, (v) => readAssist(kind, v, randomUUID), kind === 'map')
  })

  app.post('/api/plan', async (c) => {
    const body = await c.req.json<PlanAsk>()
    if (!Object.hasOwn(SCHEMA, body.kind)) throw new ImportError('頼みごとの種類が違います')
    const doc = await store.get(body.inquiryId)
    const chapters = doc.plan?.chapters ?? []
    if (body.kind === 'conclusion' && !chapters.some((x) => x.id === body.chapterId)) throw new NotFound('この章は見つかりません')
    const { prompt, ids } = planPrompt(doc, body)
    return order(c, `plan.${body.kind}`, prompt, { system: SYSTEM_PLAN, schema: SCHEMA[body.kind] }, (v) => readPlan(body.kind, v, ids, chapters, randomUUID))
  })

  app.post('/api/article', async (c) => {
    const body = await c.req.json<ArticleAsk>()
    if (!Object.hasOwn(ARTICLE_SCHEMA, body.kind)) throw new ImportError('頼みごとの種類が違います')
    const doc = await store.get(body.inquiryId)
    const chapter = doc.plan?.chapters.find((x) => x.id === body.chapterId)
    if (body.kind === 'chapter' && !chapter) throw new NotFound('この章は見つかりません')
    // 結論は本人が決めるものなので、ない章は清書しない。
    if (body.kind === 'chapter' && !chapter!.conclusion.trim()) throw new ImportError('結論を書いてから清書できます')
    if ((body.kind === 'shapes' || body.kind === 'make') && !body.cards?.some((id) => doc.cards[id])) throw new ImportError('図にする材料を選んでください')
    if ((body.kind === 'make' && !body.shape) || (body.kind === 'fix' && ((!body.body && !body.bodies?.length) || !body.order?.trim()))) throw new ImportError('頼みごとが足りません')
    if (body.kind === 'recast' && (!body.page?.sections.length || !body.asked?.at(-1)?.trim())) throw new ImportError('書き直す記事と、頼みを書いてください')
    if (body.kind === 'section' && !body.plan?.sections[body.at ?? -1]) throw new ImportError('頼みごとが足りません')
    const { prompt, ids, schema } = articlePrompt(doc, body)
    return order(c, `article.${body.kind}`, prompt, { system: SYSTEM_ARTICLE, schema }, (v) => readArticle(body, v, ids, doc))
  })

  // 書き出し。渡すのは、本人が書き出し用に直した後の文だけにする。
  app.post('/api/out', async (c) => {
    const body = await c.req.json<OutAsk>()
    if (!Object.hasOwn(OUT_SCHEMA, body.kind)) throw new ImportError('頼みごとの種類が違います')
    if (!body.blocks?.length) throw new ImportError('書き出す文がありません')
    const { prompt, ids, texts } = outPrompt(body)
    return order(c, `out.${body.kind}`, prompt, { system: SYSTEM_OUT, schema: OUT_SCHEMA[body.kind] }, (v) => readOut(body, v, ids, texts))
  })

  // 記事の一覧と見直し。ここからは、記事の中身も更新日も変えない。
  const shelf = async () => {
    const [all, more] = await Promise.all([store.digests(), store.shelf()])
    const list = all.flatMap((d) => [d, ...(d.more ?? [])]).filter((d) => d.item)
    return { items: list.map((d): ShelfItem => ({ ...more[d.item!.id], ...(more[d.summary.id]?.archivedAt && { archivedAt: more[d.summary.id].archivedAt }), ...d.item! })), segs: list.flatMap((d) => d.segs), list }
  }
  app.get('/api/articles', async (c) => c.json((await shelf()).items))
  app.get('/api/articles/text', async (c) => c.json((await shelf()).segs))
  const changes = new Map<string, FileChange | null>()
  app.get('/api/articles/files', async (c) => {
    const { list } = await shelf()
    const where = async (s: { resourceId: string }) => (await store.content(s.resourceId)).resource.path ?? ''
    const out: Record<string, FileChange[]> = {}
    if (changes.size > 5000) changes.clear()
    for (const d of list) {
      if (!d.files.length) continue
      const got = await checkFiles(d.files, where, { mark: markLocal, read: readLocal }, changes)
      if (got.length) out[d.item!.id] = got
    }
    return c.json(out)
  })
  app.get('/api/articles/:id/figure', async (c) => {
    const got = (await shelf()).list.find((d) => d.item!.id === c.req.param('id'))?.figure
    if (!got) throw new NotFound('図がありません')
    return c.json(got)
  })
  app.post('/api/articles/:id/read', async (c) => {
    await store.countRead(c.req.param('id'))
    return c.json({ ok: true })
  })
  app.patch('/api/shelf', async (c) => c.json(await store.patchShelf(await c.req.json<Record<string, ShelfPatch>>())))
  app.post('/api/shelf/ask', async (c) => {
    const { question } = await c.req.json<{ question: string }>()
    const q = question?.trim().slice(0, 500)
    if (!q) throw new ImportError('聞きたいことを書いてください')
    const { items, segs } = await shelf()
    if (!items.length) throw new ImportError('まだ記事がありません')
    const { prompt, ids } = askPrompt(items, segs, q)
    return order(c, 'shelf.ask', prompt, { system: SYSTEM_SHELF, schema: ASK_SCHEMA }, (v) => readReply(v, ids, q))
  })
  app.post('/api/shelf/themes', async (c) => {
    const { items, segs } = await shelf()
    if (!items.some((x) => !x.theme)) return c.json({})
    const { prompt, ids } = themePrompt(items, segs)
    let got: Record<string, string> | undefined
    const res = await order(c, 'shelf.themes', prompt, { system: SYSTEM_SHELF, schema: THEME_SCHEMA }, (v) => (got = readThemes(v, ids)))
    if (!got || c.req.raw.signal.aborted) return res
    // 待つ間に本人が決めたテーマは、上書きしない。
    return c.json(await store.patchShelf(Object.fromEntries(Object.entries(got).map(([id, name]) => [id, { theme: { name, by: 'ai' as const } }])), true))
  })
  app.post('/api/articles/:id/dues', async (c) => {
    const { items, segs } = await shelf()
    const x = items.find((i) => i.id === c.req.param('id'))
    if (!x) throw new NotFound('記事が見つかりません')
    const now = new Date()
    const { prompt, ids } = duePrompt(x, segs, now)
    return order(c, 'shelf.dues', prompt, { system: SYSTEM_SHELF, schema: DUE_SCHEMA }, (v) => { const dues = readDues(v, ids, now); return dues && { dues } })
  })

  return app
}
