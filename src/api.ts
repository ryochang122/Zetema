import { CLIENT } from '../shared/types'
import type { ArticleAnswer, ArticleAsk, AskBody, AskEvent, Block, Body, Due, Feature, FileChange, Inquiry, AssistAnswer, AssistAsk, OcrLine, OutAnswer, OutAsk, Picks, PlanAnswer, PlanAsk, Reply, Resource, Seg, ShelfEntry, ShelfItem, ShelfPatch, Summary, Used } from '../shared/types'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

const OFFLINE = 'アプリの本体につながりません。起動したウィンドウが開いているか確かめてください'

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, init)
  } catch (e) {
    if (init.signal?.aborted) throw e
    throw new ApiError(OFFLINE, 0)
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(data.error ?? 'うまく処理できませんでした', res.status)
  return data as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export interface Content {
  resource: Resource
  blocks?: Block[]
  pages?: string[]
  lines?: Record<number, OcrLine[]>
  ja?: Record<string, string>
  picks?: Record<string, Picks>
}

export const api = {
  list: () => call<Summary[]>('/inquiries'),
  create: (title: string, scout = false, table = false) => call<Inquiry>('/inquiries', json('POST', { title, scout, table })),
  get: (id: string) => call<Inquiry>(`/inquiries/${id}`),
  /** 画面を閉じる時の送信は、ブラウザの決まりで64KBまでしか残らない。大きい時は state.ts の控えに任せる。 */
  save: (d: Inquiry, leaving = false) => {
    const init = { ...json('PUT', d), headers: { 'content-type': 'application/json', [CLIENT]: '2' } }
    return call<{ rev: number }>(`/inquiries/${d.id}`, { ...init, keepalive: leaving && new Blob([init.body as string]).size < 60_000 })
  },
  trashed: () => call<Summary[]>('/trash'),
  trash: (id: string) => call(`/inquiries/${id}`, { method: 'DELETE' }),
  restore: (id: string) => call(`/inquiries/${id}/restore`, { method: 'POST' }),
  importUrl: (url: string) => call<Resource>('/import/url', json('POST', { url })),
  importText: (title: string, text: string) => call<Resource>('/import/text', json('POST', { title, text })),
  importFile: (f: File) =>
    call<Resource>('/import/file', {
      method: 'POST',
      headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name) },
      body: f,
    }),
  importLocal: (path: string) => call<Resource>('/import/local', json('POST', { path })),
  pick: (kind: 'file' | 'folder') => call<{ path: string | null }>('/pick', json('POST', { kind })),
  content: (id: string) => call<Content>(`/resources/${id}`),
  setPages: (id: string, pages: string[]) => call(`/resources/${id}/pages`, json('PUT', pages)),
  ocrPages: (id: string, pages: number[], signal: AbortSignal) => call<Record<number, OcrLine[]>>(`/resources/${id}/ocr`, { ...json('POST', pages), signal }),
  ocrPhoto: (id: string, jpeg: Blob, signal: AbortSignal) => call<Record<number, OcrLine[]>>(`/resources/${id}/ocr`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: jpeg, signal }),
  ja: (id: string, texts: string[], signal: AbortSignal) => call<Record<string, string>>(`/resources/${id}/ja`, { ...json('POST', { texts }), signal }),
  assist: (body: AssistAsk, signal: AbortSignal) => call<AssistAnswer>('/assist', { ...json('POST', body), signal }),
  practice: () => call<{ ok: true }>('/practice', { method: 'POST' }),
  used: () => call<Used>('/used'),
  countUsed: (feature: Feature) => call<Used>('/used', json('POST', { feature })),
  tree: (id: string) => call<{ files: string[]; truncated: boolean }>(`/resources/${id}/tree`),
  file: (id: string, file?: string) => call<{ text: string }>(`/resources/${id}/file${file ? `?file=${encodeURIComponent(file)}` : ''}`),
  ai: () => call<{ ok: boolean; version?: string }>('/ai'),
  plan: (body: PlanAsk, signal: AbortSignal) => call<PlanAnswer>('/plan', { ...json('POST', body), signal }),
  article: (body: ArticleAsk, signal: AbortSignal) => call<ArticleAnswer>('/article', { ...json('POST', body), signal }),
  out: (body: OutAsk, signal: AbortSignal) => call<OutAnswer>('/out', { ...json('POST', body), signal }),
  articles: () => call<ShelfItem[]>('/articles'),
  articleText: () => call<Seg[]>('/articles/text'),
  articleFiles: () => call<Record<string, FileChange[]>>('/articles/files'),
  articleFigure: (id: string) => call<Pick<Body, 'html' | 'look'>>(`/articles/${id}/figure`),
  countRead: (id: string) => call(`/articles/${id}/read`, { method: 'POST' }),
  shelf: (patch: Record<string, ShelfPatch>) => call<Record<string, ShelfEntry>>('/shelf', json('PATCH', patch)),
  askArticles: (question: string, signal: AbortSignal) => call<Reply>('/shelf/ask', { ...json('POST', { question }), signal }),
  themes: (signal: AbortSignal) => call<Record<string, ShelfEntry>>('/shelf/themes', { method: 'POST', signal }),
  dues: (id: string, signal: AbortSignal) => call<{ dues: (Omit<Due, 'id' | 'createdAt'> & { place: string })[] }>(`/articles/${id}/dues`, { method: 'POST', signal }),
  raw: (id: string) => `/api/resources/${id}/raw`,
  talkTitle: (question: string, answer: string) => call<{ title: string }>('/talk/title', json('POST', { question, answer })),
  async ask(body: AskBody, signal: AbortSignal, on: (e: AskEvent) => void) {
    const res = await fetch('/api/ai', { ...json('POST', body), signal }).catch((e) => { throw signal.aborted ? e : new ApiError(OFFLINE, 0) })
    if (!res.ok || !res.body) throw new ApiError((await res.json().catch(() => ({}))).error ?? 'AIに聞けませんでした', res.status)
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read().catch((e) => { throw signal.aborted ? e : new ApiError('返事の途中で、アプリの本体とのつながりが切れました', 0) })
      if (done) break
      buf += value
      const lines = buf.split('\n')
      buf = lines.pop() ?? ''
      for (const l of lines) if (l) on(JSON.parse(l) as AskEvent)
    }
  },
}
