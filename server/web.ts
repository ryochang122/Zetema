import { Readability } from '@mozilla/readability'
import { JSDOM } from 'jsdom'
import type { Block } from '../shared/types'

const LIMIT = 20 * 1024 * 1024

export type Fetched =
  | { type: 'pdf'; title: string; bytes: Uint8Array; url: string }
  | { type: 'web'; title: string; site: string; blocks: Block[]; url: string; pdfs?: { title: string; url: string }[] }

export class ImportError extends Error {}

async function readLimited(res: Response): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const c of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += c.length
    if (size > LIMIT) throw new ImportError('20MBを超えるため、取り込めませんでした')
    chunks.push(c)
  }
  return Buffer.concat(chunks)
}

export function decode(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 4096))
  const name =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(name).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

const TYPES: Record<string, Block['type']> = {
  H1: 'h', H2: 'h', H3: 'h', H4: 'h', H5: 'h', H6: 'h',
  P: 'p', LI: 'li', BLOCKQUOTE: 'quote', PRE: 'pre', TR: 'li', FIGCAPTION: 'p', DT: 'h', DD: 'p',
}

/** ページの中の、PDFへのリンク。論文のページは、本文のPDFの場所をmetaに書く決まりがある。 */
function pdfLinks(document: Document, url: string) {
  const out = new Map<string, string>()
  const put = (href: string | null | undefined, title: string) => {
    try {
      const u = new URL(href ?? '', url)
      if (href && /^https?:$/.test(u.protocol) && ![...out.keys()].some((x) => x.split(/[?#]/)[0] === u.href.split(/[?#]/)[0])) out.set(u.href, title.replace(/\s+/g, ' ').trim().slice(0, 80) || 'PDF')
    } catch { /* 形の壊れたリンクは使わない。 */ }
  }
  put(document.querySelector('meta[name="citation_pdf_url"]')?.getAttribute('content'), '本文のPDF')
  for (const a of document.querySelectorAll('a[href]')) if (/\.pdf(?:$|[?#])/i.test(a.getAttribute('href')!)) put(a.getAttribute('href'), a.textContent ?? '')
  return out.size > 8 ? [...out].slice(0, 1).filter(([, t]) => t === '本文のPDF').map(([url, title]) => ({ title, url })) : [...out].map(([url, title]) => ({ title, url })).slice(0, 4)
}

/** 本文の代わりに返ってくる、「機械ではないか確かめています」の画面 */
export function wall(title: string, blocks: Block[]): boolean {
  const text = blocks.map((b) => b.text).join(' ')
  return text.length < 1200 && /recaptcha|captcha|checking your browser|just a moment|verify (?:that )?you are (?:a )?human|are you a robot|enable javascript and cookies|unusual traffic|attention required|access denied|ブラウザを?(?:確認|チェック)して|ロボットではない/i.test(`${title} ${text}`)
}

const BLOCKED = 'このサイトは、アプリからの読み取りを断っています。ブラウザで開いてPDFを保存し、手がかりに落とすと、つながります'
const AGENT = { 'user-agent': 'Mozilla/5.0 (compatible; personal-reader)', 'accept-language': 'ja,en;q=0.8' }

/** 米国立医学図書館のPMCは、公開論文の本文を、機械で読むための決まった口で配っている。 */
export const pmcOf = (u: URL) => (/(^|\.)ncbi\.nlm\.nih\.gov$/.test(u.hostname) ? /\b(PMC\d+)\b/i.exec(u.pathname)?.[1].toUpperCase() : undefined)

export function readBioc(v: unknown): { title: string; blocks: Block[] } | undefined {
  type Passage = { text?: string; infons?: Record<string, string> }
  const root = (Array.isArray(v) ? v[0] : v) as { documents?: { passages?: Passage[] }[] } | undefined
  const all = root?.documents?.flatMap((d) => d.passages ?? []) ?? []
  const title = all.find((p) => p.infons?.section_type === 'TITLE')?.text?.trim()
  const blocks = all.flatMap((p): Block[] => {
    const [section, type, text] = [p.infons?.section_type ?? '', p.infons?.type ?? '', p.text?.replace(/[^\S\t\n]+/g, ' ').trim()]
    if (!text || /^(REF|TITLE|COMP_INT|AUTH_CONT|ACK_FUND)$/.test(section) || /^(ref|footnote)/.test(type)) return []
    if (type === 'table') return text.split('\n').map((l) => l.split('\t').map((c) => c.trim()).filter(Boolean).join(' / ')).filter(Boolean).map((text) => ({ type: 'li', text }))
    return [{ type: /title/.test(type) && !/caption/.test(type) ? 'h' : 'p', text }]
  })
  return title && blocks.some((b) => b.type === 'p') ? { title, blocks } : undefined
}

async function fromPmc(id: string, url: string): Promise<Fetched | undefined> {
  try {
    const get = () => fetch(`https://www.ncbi.nlm.nih.gov/research/bionlp/RESTful/pmcoa.cgi/BioC_json/${id}/unicode`, { signal: AbortSignal.timeout(20_000), headers: AGENT })
    let res = await get()
    // 1秒に3回までの決まりがあるので、混んでいる時は少し待って聞き直す。
    for (let i = 0; i < 2 && res.status === 429; i++) { await new Promise((r) => setTimeout(r, 1500)); res = await get() }
    if (!res.ok) return
    const got = readBioc(JSON.parse(new TextDecoder().decode(await readLimited(res))))
    return got && { type: 'web', ...got, site: 'PubMed Central', url }
  } catch { /* 配られていない論文は、いつもの道で開く。 */ }
}

/** 記事を文字だけの段落に直す。元のHTMLは表示に使わないので、埋め込まれたコードは動かない。 */
export function extract(html: string, url: string): { title: string; site: string; blocks: Block[]; pdfs: { title: string; url: string }[] } {
  const host = new URL(url).hostname.replace(/^www\./, '')
  const { document } = new JSDOM(html, { url }).window
  const site = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim() || host
  const fallback = document.querySelector('title')?.textContent?.trim() || url
  const pdfs = pdfLinks(document, url)
  const article = new Readability(document).parse()
  const { document: body } = new JSDOM(article?.content ?? '').window

  const blocks: Block[] = []
  let loose = ''
  const push = (type: Block['type'], raw: string) => {
    const text = type === 'pre' ? raw.trim() : raw.replace(/\s+/g, ' ').trim()
    if (text) blocks.push({ type, text })
  }
  const flush = () => {
    push('p', loose)
    loose = ''
  }
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        loose += child.textContent ?? ''
        continue
      }
      if (child.nodeType !== 1) continue
      const el = child as Element
      const type = TYPES[el.tagName]
      if (type === 'li' && el.tagName === 'TR') {
        flush()
        push('li', Array.from(el.children).map((c) => c.textContent?.trim()).filter(Boolean).join(' / '))
      } else if (type && !el.querySelector('p,li,pre,blockquote')) {
        flush()
        push(type, el.textContent ?? '')
      } else if (/^(A|SPAN|B|STRONG|EM|I|CODE|SMALL|SUP|SUB|MARK|TIME|ABBR|U|FONT)$/.test(el.tagName)) {
        loose += el.textContent ?? ''
      } else if (el.tagName === 'BR') {
        flush()
      } else {
        flush()
        walk(el)
        flush()
      }
    }
  }
  walk(body.body)
  flush()
  return { title: article?.title?.trim() || fallback, site, blocks, pdfs }
}

export async function fetchUrl(input: string): Promise<Fetched> {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    throw new ImportError('URLの形が正しくありません')
  }
  if (!/^https?:$/.test(url.protocol)) throw new ImportError('httpかhttpsのURLだけ取り込めます')

  const pmc = pmcOf(url)
  const open = pmc && (await fromPmc(pmc, input))
  if (open) return open

  let res: Response
  try {
    res = await fetch(url, {
      signal: AbortSignal.timeout(20_000),
      headers: AGENT,
    })
  } catch {
    throw new ImportError('ページにつながりませんでした。本文をコピーして貼り付けても取り込めます')
  }
  if ([401, 403, 429, 503].includes(res.status)) throw new ImportError(BLOCKED)
  if (!res.ok) {
    throw new ImportError(`ページを開けませんでした（${res.status}）。本文をコピーして貼り付けても取り込めます`)
  }
  const type = res.headers.get('content-type') ?? ''
  const bytes = await readLimited(res)
  if (type.includes('application/pdf') || Buffer.from(bytes.slice(0, 5)).toString() === '%PDF-') {
    const name = decodeURIComponent(url.pathname.split('/').pop() || 'PDF').replace(/\.pdf$/i, '')
    return { type: 'pdf', title: name, bytes, url: res.url }
  }
  const page = extract(decode(bytes, type), res.url)
  if (wall(page.title, page.blocks)) throw new ImportError(BLOCKED)
  if (page.blocks.length === 0) {
    throw new ImportError('本文を見つけられませんでした。本文をコピーして貼り付けても取り込めます')
  }
  return { type: 'web', ...page, url: res.url }
}
