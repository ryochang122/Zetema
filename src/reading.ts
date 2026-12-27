import { useSyncExternalStore } from 'react'
import type { OcrLine, Picks } from '../shared/types'
import { api, type Content } from './api'
import { join, paras } from './paras'
import { isRunning, running, sentences } from './passages'
import { fail } from './state'

/** 開いている資料の中身。読み取りと翻訳は後から届くので、机とは別に持つ。 */
export interface Reading {
  data?: Content
  error?: string
  /** 文字の読み取りの進み */
  ocr?: { done: number; all: number }
  /** 読み取りの失敗 */
  stuck?: string
  /** 訳している段落 */
  asking: Set<string>
  jaError?: string
}

const all = new Map<string, Reading>()
const subs = new Set<() => void>()
const none: Reading = { asking: new Set() }
export const reading = (id: string) => all.get(id) ?? none
const put = (id: string, p: Partial<Reading>) => {
  all.set(id, { ...reading(id), ...p })
  subs.forEach((f) => f())
}
export const useReading = (id: string) => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => reading(id))

export async function loadContent(id: string) {
  if (reading(id).data) return
  try {
    const data = await api.content(id)
    // 待つ間に届いた読み取りを、消さない。
    put(id, { data: { ...data, lines: { ...data.lines, ...reading(id).data?.lines } }, error: undefined })
  } catch (e) {
    put(id, { error: (e as Error).message })
  }
}

const bare = (t: string) => t.replace(/\s/g, '').length < 20
const jobs = new Map<string, AbortController>()
export const stopReading = (id: string) => jobs.get(id)?.abort()

/** 文字のないページだけを、今見ているページから順に読み取る。 */
export async function readImages(id: string, pages: string[], from = 1) {
  if (jobs.has(id)) return
  await loadContent(id)
  const had = reading(id).data?.lines ?? {}
  const need = pages.flatMap((t, i) => (bare(t) && !had[i + 1] ? [i + 1] : [])).sort((a, b) => Number(a < from) - Number(b < from) || a - b)
  if (!need.length || jobs.has(id)) return
  const ctl = new AbortController()
  jobs.set(id, ctl)
  put(id, { ocr: { done: 0, all: need.length }, stuck: undefined })
  try {
    for (let i = 0; i < need.length; i += 4) {
      const part = need.slice(i, i + 4)
      add(id, await api.ocrPages(id, part, ctl.signal), part)
      put(id, { ocr: { done: Math.min(i + 4, need.length), all: need.length } })
    }
  } catch (e) {
    put(id, { stuck: ctl.signal.aborted ? '文字の読み取りを止めました' : (e as Error).message })
  } finally {
    jobs.delete(id)
    put(id, { ocr: undefined })
  }
}

function add(id: string, got: Record<number, OcrLine[]>, asked: number[]) {
  const data = reading(id).data
  if (!data) return
  const pages = [...(data.pages ?? [])]
  for (const n of asked) { while (pages.length < n) pages.push(''); pages[n - 1] = (got[n] ?? []).map((l) => l.t).join('\n') }
  put(id, { data: { ...data, pages, lines: { ...data.lines, ...Object.fromEntries(asked.map((n) => [n, got[n] ?? []])) } } })
}

/** 写真は、向きを直して大きすぎない大きさのJPEGにしてから渡す。 */
export async function readPhoto(id: string, img: HTMLImageElement) {
  if (jobs.has(id)) return
  await loadContent(id)
  if (reading(id).data?.lines?.[1] || jobs.has(id)) return
  const ctl = new AbortController()
  jobs.set(id, ctl)
  put(id, { ocr: { done: 0, all: 1 }, stuck: undefined })
  try {
    const s = Math.min(1, 3200 / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * s)
    c.height = Math.round(img.naturalHeight * s)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    const jpeg = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92))
    if (!jpeg) throw new Error('写真を読めませんでした')
    add(id, await api.ocrPhoto(id, jpeg, ctl.signal), [1])
  } catch (e) {
    put(id, { stuck: ctl.signal.aborted ? '文字の読み取りを止めました' : (e as Error).message })
  } finally {
    jobs.delete(id)
    put(id, { ocr: undefined })
  }
}

/** 頼まれた段落だけを訳す。訳は資料に残すので、二度は頼まない。 */
export async function translate(id: string, texts: string[]) {
  const now = reading(id)
  const need = texts.filter((t) => t.trim() && !now.data?.ja?.[t] && !now.asking.has(t))
  if (!need.length) return
  put(id, { asking: new Set([...now.asking, ...need]), jaError: undefined })
  try {
    const got = await api.ja(id, need, new AbortController().signal)
    const data = reading(id).data
    if (data) put(id, { data: { ...data, ja: { ...data.ja, ...got } } })
  } catch (e) {
    put(id, { jaError: (e as Error).message })
    fail(e)
  } finally {
    const asking = new Set(reading(id).asking)
    need.forEach((t) => asking.delete(t))
    put(id, { asking })
  }
}

/** 1ページの段落。画像のページは、読み取った行から作る。雑誌名のように、どのページにも出る行は外す。 */
const cache = new Map<string, string[]>()
async function rawParas(id: string, pdf: import('./pdf').PDFDocumentProxy, n: number): Promise<string[]> {
  if (n < 1 || n > pdf.numPages) return []
  const pages = reading(id).data?.pages ?? []
  const key = `${id}:${n}:${pages.length}`
  if (!cache.has(key)) {
    const { pageLines } = await import('./pdf')
    const junk = running(pages)
    cache.set(key, paras((await pageLines(pdf, n)).filter((l) => !isRunning(l.t, junk))))
  }
  return cache.get(key)!
}
const ENDS = /[.!?。！？]["”’)\]]?[\d,–-]*$/
/** 文がページをまたぐ時は、始まったページにまとめる。 */
export async function pageParas(id: string, pdf: import('./pdf').PDFDocumentProxy, n: number, lines?: OcrLine[]): Promise<string[]> {
  if (lines?.length) return paras(lines)
  const [before, now, after] = await Promise.all([n - 1, n, n + 1].map((x) => rawParas(id, pdf, x)))
  const spill = (a: string[], b: string[]) => (a.length && b.length && !ENDS.test(a.at(-1)!) && /^[a-z]/.test(b[0]) ? sentences(b[0]) : [])
  const out = [...now]
  const head = spill(before, now)
  if (head.length) out.splice(0, 1, ...(head.length > 1 ? [head.slice(1).join(' ')] : []))
  const tail = spill(now, after)
  if (tail.length && out.length) out[out.length - 1] = join(out.at(-1)!, tail[0])
  return out
}

/** 届いた材料の候補を、開いている資料に足す。 */
export function gotPicks(id: string, q: string, picks: Picks) {
  const data = reading(id).data
  if (data) put(id, { data: { ...data, picks: { ...data.picks, [q]: picks } } })
}

/** 取り込んだ直後は、中身を先に読んでいるので、後から取り出した文字を足す。 */
export async function gotPages(id: string, pages: string[]) {
  await loadContent(id)
  const data = reading(id).data
  if (data && !data.pages?.length) put(id, { data: { ...data, pages } })
}
