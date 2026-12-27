import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { INBOX, type Block, type Feature, type Inquiry, type OcrLine, type Picks, type Resource, type ShelfEntry, type ShelfPatch, type Summary, type Used } from '../shared/types'
import { digest, type Digest } from './digest'
import { practice } from './practice'

const ID = /^[a-z0-9-]{8,64}$/

export class Conflict extends Error {}
export class NotFound extends Error {}

/** 本文は種類ごとに持ち方が違う。PDFと画像は元のファイルも別に置く。 */
export interface Content {
  resource: Resource
  blocks?: Block[]
  pages?: string[]
  mime?: string
  /** 画像から読み取った行。ページの番号ごと */
  lines?: Record<number, OcrLine[]>
  /** 原文の段落ごとの、AIの訳 */
  ja?: Record<string, string>
  /** 小さな問いごとの、材料の候補 */
  picks?: Record<string, Picks>
}

export class Store {
  private queue: Promise<unknown> = Promise.resolve()

  constructor(readonly root: string) {}

  async init() {
    for (const d of ['inquiries', 'resources', 'trash', 'ai']) {
      await mkdir(join(this.root, d), { recursive: true })
    }
  }

  private path(dir: string, id: string, ext = '.json') {
    if (!ID.test(id)) throw new NotFound('見つかりません')
    return join(this.root, dir, id + ext)
  }

  /** 書き込みの途中で止まっても、元のファイルが壊れないようにする。 */
  private async write(path: string, data: string | Uint8Array) {
    const tmp = `${path}.${randomUUID()}.tmp`
    await writeFile(tmp, data)
    await rename(tmp, path)
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job)
    this.queue = run.catch(() => {})
    return run
  }

  private async read<T>(path: string): Promise<T> {
    try {
      return JSON.parse(await readFile(path, 'utf8')) as T
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFound('見つかりません')
      throw e
    }
  }

  /** 読んだ問いの要約。書き換わったものだけを読み直す。 */
  private known = new Map<string, { mark: string; digest: Digest }>()
  private gone = new Map<string, { mark: string; digest: Digest }>()

  digests() {
    return this.scan('inquiries', this.known)
  }

  private async scan(dir: string, known: Map<string, { mark: string; digest: Digest }>): Promise<Digest[]> {
    const names = (await readdir(join(this.root, dir))).filter((n) => n.endsWith('.json'))
    const next: typeof known = new Map()
    const all = await Promise.all(names.map(async (n) => {
      const path = join(this.root, dir, n)
      try {
        const s = await stat(path)
        const mark = `${s.mtimeMs}.${s.size}.${s.ino}`
        const had = known.get(n)
        const got = had?.mark === mark ? had : { mark, digest: digest(await this.read<Inquiry>(path)) }
        next.set(n, got)
        return got.digest
      } catch (e) {
        if (!(e instanceof NotFound) && (e as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`読めないファイルがあります: ${n}`, e)
        return null
      }
    }))
    known.clear()
    next.forEach((v, k) => known.set(k, v))
    return all.filter((d): d is Digest => d !== null).sort((a, b) => b.summary.updatedAt.localeCompare(a.summary.updatedAt))
  }

  async list(): Promise<Summary[]> {
    const [all, more] = await Promise.all([this.digests(), this.shelf()])
    return all.map(({ summary: s }) => ({ ...s, ...(more[s.id]?.archivedAt && { archivedAt: more[s.id].archivedAt }) }))
  }

  /** ゴミ箱の中。前の版で消したものには日時の記録がないので、ファイルを移した日時で代える。 */
  async trashed(): Promise<Summary[]> {
    const [all, more] = await Promise.all([this.scan('trash', this.gone), this.shelf()])
    const list = await Promise.all(all.map(async ({ summary: s }) => ({
      ...s, ...(more[s.id]?.archivedAt && { archivedAt: more[s.id].archivedAt }), trashedAt: more[s.id]?.trashedAt ?? (await stat(this.path('trash', s.id)).then((f) => f.ctime.toISOString(), () => s.updatedAt)),
    })))
    return list.sort((a, b) => b.trashedAt.localeCompare(a.trashedAt))
  }

  /** 記事ごとの、読んだ回数、テーマ、知らせの延期、見直す時期。壊れていたら別の名前で残し、空から始める。 */
  async shelf(): Promise<Record<string, ShelfEntry>> {
    const path = join(this.root, 'shelf.json')
    try {
      return await this.read<Record<string, ShelfEntry>>(path)
    } catch (e) {
      if (e instanceof SyntaxError) await rename(path, `${path}.${Date.now()}.broken`)
      else if (!(e instanceof NotFound)) throw e
      return {}
    }
  }

  /** 変える所だけを受け取り、ほかのタブが変えた所を消さない。gentleの時は、テーマが決まっている記事のテーマに触れない。 */
  patchShelf(patches: Record<string, ShelfPatch>, gentle = false): Promise<Record<string, ShelfEntry>> {
    return this.serial(async () => {
      const all = await this.shelf()
      const out: Record<string, ShelfEntry> = {}
      for (const [id, p] of Object.entries(patches)) {
        if (!ID.test(id)) throw new NotFound('見つかりません')
        const e: ShelfEntry = { ...all[id] }
        if (p.theme !== undefined && !(gentle && e.theme)) {
          if (p.theme) e.theme = { name: String(p.theme.name ?? '').trim().slice(0, 24), by: p.theme.by === 'ai' ? 'ai' : 'me' }
          else delete e.theme
        }
        if (p.dues) e.dues = p.dues.slice(0, 12)
        if (p.archivedAt) e.archivedAt = p.archivedAt
        else if (p.archivedAt === null) delete e.archivedAt
        if (p.snooze) {
          e.snooze = { ...e.snooze }
          for (const [k, v] of Object.entries(p.snooze)) v === null ? delete e.snooze[k] : (e.snooze[k] = v)
        }
        all[id] = out[id] = e
      }
      await this.write(join(this.root, 'shelf.json'), JSON.stringify(all, null, 1))
      return out
    })
  }

  /** 開き直しただけの時は、一回と数えない。 */
  countRead(id: string, now = new Date()): Promise<void> {
    return this.serial(async () => {
      if (!ID.test(id)) throw new NotFound('見つかりません')
      const all = await this.shelf()
      const e = all[id] ?? {}
      const again = e.readAt && now.getTime() - Date.parse(e.readAt) < 10 * 60_000
      all[id] = { ...e, reads: (e.reads ?? 0) + (again ? 0 : 1), readAt: now.toISOString() }
      await this.write(join(this.root, 'shelf.json'), JSON.stringify(all, null, 1))
    })
  }

  async create(title: string, more: Partial<Inquiry> = {}): Promise<Inquiry> {
    const now = new Date().toISOString()
    const doc: Inquiry = {
      id: randomUUID(),
      rev: 1,
      title,
      premises: [],
      questions: [],
      columns: { [INBOX]: [] },
      cards: {},
      resources: [],
      chat: [],
      createdAt: now,
      updatedAt: now,
      ...more,
    }
    await this.write(this.path('inquiries', doc.id), JSON.stringify(doc, null, 1))
    return doc
  }

  /** 練習用の机を、毎回はじめの状態で置き直す。書き換えるのは、決まった名前の練習用の机と資料だけ。 */
  setPractice(): Promise<void> {
    return this.serial(async () => {
      const { desks, paper } = practice()
      await this.write(this.path('resources', paper.resource.id), JSON.stringify(paper))
      for (const d of desks) {
        // 開いたままの古い画面が、置き直した机を上書きしないよう、版の番号を進める。
        const rev = await this.get(d.id).then((x) => x.rev + 1, () => 1)
        await this.write(this.path('inquiries', d.id), JSON.stringify({ ...d, rev }, null, 1))
      }
    })
  }

  get(id: string) {
    return this.read<Inquiry>(this.path('inquiries', id))
  }

  save(id: string, doc: Inquiry): Promise<number> {
    return this.serial(async () => {
      const current = await this.get(id)
      if (current.rev !== doc.rev) throw new Conflict('別のタブで更新されています')
      const next = { ...doc, id, rev: doc.rev + 1, updatedAt: new Date().toISOString() }
      await this.write(this.path('inquiries', id), JSON.stringify(next, null, 1))
      return next.rev
    })
  }

  /** 消した問いはtrashに移すだけで、ファイルは残す。 */
  trash(id: string) {
    return this.serial(async () => {
      await this.get(id)
      await rename(this.path('inquiries', id), this.path('trash', id))
      await this.mark(id, new Date().toISOString())
    })
  }

  restore(id: string) {
    return this.serial(async () => {
      await this.read(this.path('trash', id))
      // 同じidの問いがある時は、上書きしない。
      if (await stat(this.path('inquiries', id)).catch(() => null)) throw new Conflict('同じ問いが、もう一覧にあります')
      await rename(this.path('trash', id), this.path('inquiries', id))
      await this.mark(id)
    })
  }

  /** 日時の記録に失敗しても、移したこと自体は変わらない。 */
  private async mark(id: string, trashedAt?: string) {
    try {
      const all = await this.shelf()
      if (!trashedAt && !all[id]?.trashedAt) return
      all[id] = { ...all[id], trashedAt }
      await this.write(join(this.root, 'shelf.json'), JSON.stringify(all, null, 1))
    } catch (e) {
      console.error(e)
    }
  }

  async addResource(
    meta: Omit<Resource, 'id' | 'addedAt'>,
    content: Omit<Content, 'resource'> = {},
    raw?: Uint8Array,
  ): Promise<Resource> {
    const resource: Resource = { ...meta, id: randomUUID(), addedAt: new Date().toISOString() }
    if (raw) await this.write(this.path('resources', resource.id, '.bin'), raw)
    await this.write(this.path('resources', resource.id), JSON.stringify({ resource, ...content }))
    return resource
  }

  content(id: string) {
    return this.read<Content>(this.path('resources', id))
  }

  raw(id: string) {
    return readFile(this.path('resources', id, '.bin'))
  }

  setPages(id: string, pages: string[]) {
    return this.patchContent(id, (c) => ({ pages: pages.map((p, i) => (p.trim().length < 20 && c.lines?.[i + 1] ? c.lines[i + 1].map((l) => l.t).join('\n') : p)) }))
  }

  /** 読み取りと翻訳は続けて届くので、順番に書いて、前の分を消さない。 */
  patchContent(id: string, change: (c: Content) => Partial<Content>): Promise<Content> {
    return this.serial(async () => {
      const c = await this.content(id)
      const next = { ...c, ...change(c) }
      await this.write(this.path('resources', id), JSON.stringify(next))
      return next
    })
  }

  /** 使い方のページで見せる、使った機能の記録 */
  async used(): Promise<Used> {
    return this.read<Used>(join(this.root, 'used.json')).catch(() => ({ used: {} }))
  }
  countUsed(f: Feature): Promise<Used> {
    return this.serial(async () => {
      const t = await this.used()
      t.used[f] = (t.used[f] ?? 0) + 1
      await this.write(join(this.root, 'used.json'), JSON.stringify(t, null, 1))
      return t
    })
  }
}
