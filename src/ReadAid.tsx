import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Inquiry, OcrLine, Resource } from '../shared/types'
import { api } from './api'
import type { PDFDocumentProxy } from './pdf'
import { showAt } from './Reader'
import { pageParas, readImages, readPhoto, stopReading, translate, useReading } from './reading'
import { commit, get, importInner, used, type ReaderAt, useS } from './state'
import { composing, MenuButton } from './ui'
import { Elapsed } from './Waiting'

/** 読み取った文字を、画像の上の同じ場所に透明に重ねる。普通のPDFと同じように選べる。 */
export function OcrLayer({ lines, ratio }: { lines: OcrLine[]; ratio: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const fit = () => {
      const { width, height } = el.getBoundingClientRect()
      if (!width) return
      for (const s of el.children as HTMLCollectionOf<HTMLElement>) {
        const l = lines[Number(s.dataset.l)]
        const tall = l.h * height > l.w * width * 1.6 && l.t.length > 1
        const [long, thick] = tall ? [l.h * height, l.w * width] : [l.w * width, l.h * height]
        s.style.fontSize = `${thick * 0.82}px`
        s.style.lineHeight = `${thick}px`
        s.style.writingMode = tall ? 'vertical-rl' : ''
        s.style.transform = ''
        const now = tall ? s.scrollHeight : s.scrollWidth
        if (now) s.style.transform = tall ? `scaleY(${long / now})` : `scaleX(${long / now})`
      }
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(el)
    return () => o.disconnect()
  }, [lines, ratio])
  return <div className="ocrLayer" ref={ref}>{lines.map((l, i) => <span key={i} data-l={i} data-low={l.c < 0.5 || undefined} style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%` }}>{l.t}</span>)}</div>
}

/** 選んだ範囲の、元の画像を切り出す。読み取りの間違いを、見比べて直せるようにする。 */
export function snap(page: HTMLElement, range: Range): string | undefined {
  const src = page.querySelector<HTMLCanvasElement | HTMLImageElement>('canvas, img')
  const spans = [...page.querySelectorAll<HTMLElement>('.ocrLayer span')].filter((s) => range.intersectsNode(s))
  if (!src || !spans.length) return
  const all = spans.map((s) => s.getBoundingClientRect())
  const base = src.getBoundingClientRect()
  const [l, t, r, b] = [Math.min(...all.map((x) => x.left)), Math.min(...all.map((x) => x.top)), Math.max(...all.map((x) => x.right)), Math.max(...all.map((x) => x.bottom))]
  const k = (src instanceof HTMLCanvasElement ? src.width : src.naturalWidth) / base.width
  const pad = 6
  const c = document.createElement('canvas')
  c.width = Math.min(1600, (r - l + pad * 2) * k)
  const z = c.width / (r - l + pad * 2)
  c.height = Math.min(1600, (b - t + pad * 2) * z)
  c.getContext('2d')!.drawImage(src, (l - base.left - pad) * k, (t - base.top - pad) * k, (r - l + pad * 2) * k, (c.height / z) * k, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

/** 資料の上の帯。読み取りの進みと、日本語を並べるボタンを、要る時だけ出す。 */
export function AidBar({ r, foreign, pair, setPair, picks }: { r: Resource; foreign: boolean; pair: boolean; setPair: (on: boolean) => void; picks?: { on: boolean; n?: number; set: (on: boolean) => void } }) {
  const s = useReading(r.id)
  const lines = s.data?.lines
  const n = lines ? Object.keys(lines).length : 0
  const size = (s.data?.blocks ?? []).reduce((a, b) => a + b.text.length, 0)
  // 紹介だけのページでは、本文のPDFへ進めるようにする。
  const pdfs = r.type === 'web' && s.data && size < 6000 ? r.pdfs ?? [] : []
  const busy = useS((x) => x.busy.length > 0)
  if (!foreign && !s.ocr && !s.stuck && !n && !picks && !pdfs.length) return null
  const again = () => (r.type === 'image' ? void readPhoto(r.id, document.querySelector<HTMLImageElement>('.reader .page img')!) : void readImages(r.id, s.data?.pages ?? []))
  return (
    <div className="k-aid">
      {s.ocr ? (
        <p className="k-wait" role="status"><span className="spin" />{r.type === 'image' ? '写真の文字を読み取っています' : `文字を読み取っています ${s.ocr.done}/${s.ocr.all}ページ`}<Elapsed /><button type="button" className="btn text small" onClick={() => stopReading(r.id)}>止める</button></p>
      ) : s.stuck ? (
        <p className="k-wait" role="alert">{s.stuck}{!/Macでだけ/.test(s.stuck) && <button type="button" className="btn text small" onClick={again}>{/止めました/.test(s.stuck) ? '続ける' : 'もう一度'}</button>}</p>
      ) : n > 0 && <p className="meta">画像から読み取った文字です。切り出す時に、画像と見比べて直せます</p>}
      {pdfs.length > 0 && <div className="k-inner"><p>{size < 2500 ? 'このページは紹介だけのようです。本文はPDFにあります' : 'このページには、PDFがあります'}</p>{busy ? <span className="meta">取り込んでいます</span>
        : pdfs.length === 1 ? <button type="button" className="btn small" onClick={() => void importInner(r, pdfs[0].url)}>PDFを開く</button>
        : <MenuButton label="開くPDFを選ぶ" text="PDFを選ぶ" items={() => pdfs.map((x) => ({ label: x.title, run: () => void importInner(r, x.url) }))} />}</div>}
      <div className="k-looks">
        {foreign && <button type="button" className={`btn small k-pair${pair && !picks?.on ? ' on' : ''}`} aria-pressed={pair && !picks?.on} onClick={() => { const on = !pair || !!picks?.on; setPair(on); if (on) used('read') }}>{pair && !picks?.on ? '元の見た目に戻す' : '日本語を並べる'}</button>}
        {picks && <button type="button" className={`btn small k-pick-btn${picks.on ? ' on' : ''}`} aria-pressed={picks.on} title="今の問いに使えそうな所を、原文のまま抜き出します" onClick={() => picks.set(!picks.on)}>{picks.on ? '資料に戻る' : <>材料の候補{picks.n !== undefined && <span className="num">{picks.n}</span>}</>}</button>}
      </div>
    </div>
  )
}

/** 本の題名とページ。続けて写す時に打ち直さなくてよいよう、前の本を選べる。 */
export function BookBar({ r, doc }: { r: Resource; doc: Inquiry }) {
  const books = [...new Set(doc.resources.filter((x) => x.book && x.id !== r.id && x.title).map((x) => x.title))]
  const put = (p: Partial<Resource>) => {
    const d = get().doc!
    const now = d.resources.find((x) => x.id === r.id)
    if (!now || Object.entries(p).every(([k, v]) => JSON.stringify(now[k as 'title']) === JSON.stringify(v))) return
    commit({
      ...d, resources: d.resources.map((x) => (x.id === r.id ? { ...x, ...p } : x)),
      cards: Object.fromEntries(Object.entries(d.cards).map(([k, c]) => [k, c.source?.resourceId === r.id ? { ...c, source: { ...c.source, title: p.title ?? c.source.title, page: p.book ? p.book.page : c.source.page } } : c])),
    })
  }
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && !composing(e)) e.currentTarget.blur() }
  return (
    <div className="k-book">
      <label><span>本の題名</span><input key={r.title} className="field" list="k-books" autoFocus={!r.title} defaultValue={r.title} placeholder="例：理解とは何か" onBlur={(e) => put({ title: e.target.value.trim() })} onKeyDown={enter} /></label>
      <label className="k-page"><span>ページ</span><input key={r.book?.page} className="field" inputMode="numeric" defaultValue={r.book?.page ?? ''} onBlur={(e) => put({ book: { page: Number(e.target.value.normalize('NFKC').replace(/\D/g, '')) || undefined } })} onKeyDown={enter} /></label>
      <datalist id="k-books">{books.map((b) => <option key={b} value={b} />)}</datalist>
    </div>
  )
}

export function Photo({ r, at }: { r: Resource; at: ReaderAt }) {
  const { data } = useReading(r.id)
  const [ratio, setRatio] = useState(1)
  const box = useRef<HTMLDivElement>(null)
  const lines = data?.lines?.[1]
  useEffect(() => {
    if (!lines || !at.at?.quote) return
    const spans = [...box.current!.querySelectorAll<HTMLElement>('.ocrLayer span')]
    const flat = (t: string) => t.replace(/\s/g, '')
    const hit = spans.filter((s) => flat(at.at!.quote!).includes(flat(s.textContent!)) && flat(s.textContent!).length > 3)
    hit.forEach((s) => s.classList.add('mark'))
    showAt(hit[0])
  }, [lines, at])
  return (
    <div className="page photo-page" ref={box} data-photo data-page={r.book?.page}>
      <img src={api.raw(r.id)} alt={r.title || '本の写真'} onLoad={(e) => { setRatio(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth); if (r.book) void readPhoto(r.id, e.currentTarget) }} />
      {lines && <OcrLayer lines={lines} ratio={ratio} />}
    </div>
  )
}

interface Part { page?: number; block?: number; text: string; head?: boolean }

/** 原文と日本語を、段落ごとに並べる。原文はいつも残し、訳だけにはしない。 */
export function Paired({ r, at, doc }: { r: Resource; at: ReaderAt; doc: Inquiry }) {
  const { data, asking, jaError } = useReading(r.id)
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [pages, setPages] = useState<Record<number, string[]>>({})
  const [last, setLast] = useState(() => Math.max(1, at.at?.page ?? pageNow ?? 1))
  const [first] = useState(last)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (r.type !== 'pdf') return
    let task: ReturnType<typeof import('./pdf').load> | undefined
    let live = true
    void import('./pdf').then(({ load }) => { if (!live) return; task = load(api.raw(r.id)); void task.promise.then((d) => live && setPdf(d), () => {}) })
    return () => { live = false; void task?.destroy() }
  }, [r.id])
  useEffect(() => {
    if (!pdf) return
    let live = true
    for (let n = first; n <= Math.min(last, pdf.numPages); n++) if (!pages[n] || data?.lines?.[n]) void pageParas(r.id, pdf, n, data?.lines?.[n]).then((p) => live && setPages((x) => (JSON.stringify(x[n]) === JSON.stringify(p) ? x : { ...x, [n]: p })))
    return () => { live = false }
  }, [pdf, last, data?.lines])

  // Webの記事は長いので、2500字ほどずつ訳す。
  const [step, setStep] = useState(1)
  const chunks = useMemo(() => {
    const out: Part[][] = [[]]
    let size = 0
    data?.blocks?.forEach((b, i) => {
      if (size > 2500) { out.push([]); size = 0 }
      out.at(-1)!.push({ block: i, text: b.text, head: b.type === 'h' })
      size += b.text.length
    })
    return out
  }, [data?.blocks])
  const shown: Part[][] = r.type === 'pdf' ? Array.from({ length: last - first + 1 }, (_, i) => (pages[first + i] ?? []).map((text) => ({ page: first + i, text }))) : chunks.slice(0, step)
  const worth = (t: string) => /[a-zA-Z]{2}/.test(t)
  const need = shown.flat().map((p) => p.text).filter(worth)
  const failed = !!jaError
  useEffect(() => { if (!failed && need.length) void translate(r.id, need) }, [need.join('\n'), failed])

  const more = r.type === 'pdf' ? !!pdf && last < pdf.numPages : step < chunks.length
  const waiting = asking.size > 0
  const clipped = new Set(Object.values(doc.cards).filter((c) => c.source?.resourceId === r.id).map((c) => c.source!.quote))
  if (!shown.some((x) => x.length)) return <p className="k-wait" role="status"><span className="spin" />段落に分けています</p>
  return (
    <div className="k-paired prose" ref={root} onClick={(e) => {
      // 段落を押すと、その段落を選ぶ。英語の文の切れ目を探さなくてよいようにする。
      const el = (e.target as HTMLElement).closest('.k-two')
      if (!el || !getSelection()?.isCollapsed) return
      getSelection()!.selectAllChildren(el)
      document.dispatchEvent(new Event('pointerup'))
    }}>
      <p className="meta k-lead-in">段落を押すと、日本語と原文を一緒に切り出せます。訳はAIによるものです。</p>
      {shown.map((parts, i) => (
        <section key={i} aria-label={r.type === 'pdf' ? `${first + i}ページ` : undefined}>
          {r.type === 'pdf' && <h3 className="k-page-no">{first + i}ページ</h3>}
          {parts.map((p, k) => (
            <div key={k} className={`k-two${p.head ? ' head' : ''}${clipped.has(p.text) ? ' clipped' : ''}`} data-step data-page={p.page} data-block={p.block}>
              <p className="k-ja">{data?.ja?.[p.text] ?? (!worth(p.text) ? p.text : asking.has(p.text) ? <span className="k-blank" aria-label="訳しています" /> : '（まだ訳していません）')}</p>
              <p className="k-src" lang="en">{p.text}</p>
            </div>
          ))}
        </section>
      ))}
      <div className="k-on">
        {waiting ? <p className="k-wait" role="status"><span className="spin" />日本語にしています<Elapsed /></p>
          : failed ? <p className="problem" role="alert">{jaError}<button type="button" className="btn small" onClick={() => void translate(r.id, need)}>もう一度</button></p>
          : more ? <button type="button" className="btn" onClick={() => (r.type === 'pdf' ? setLast(last + 1) : setStep(step + 1))}>{r.type === 'pdf' ? `${last + 1}ページも日本語にする` : '続きも日本語にする'}</button>
          : <p className="meta">ここで終わりです</p>}
      </div>
    </div>
  )
}

/** 今見えているページ。日本語に切り替えた時に、同じ所から始める。 */
let pageNow: number | undefined
export const notePage = (root: HTMLElement | null) => {
  if (!root) return
  const top = root.getBoundingClientRect().top + 80
  const el = [...root.querySelectorAll<HTMLElement>('.page[data-page]')].find((p) => p.getBoundingClientRect().bottom > top)
  pageNow = el ? Number(el.dataset.page) : undefined
}

/** 日本語と原文を並べた段落から、訳と原文の組を取り出す。 */
export function pairOf(root: HTMLElement, range: Range): { text: string; quote: string } | null {
  const hit = [...root.querySelectorAll<HTMLElement>('.k-two')].filter((el) => range.intersectsNode(el) && !(range.endContainer === el && range.endOffset === 0))
  if (!hit.length) return null
  const of = (c: string) => hit.map((el) => el.querySelector(c)?.textContent ?? '').join('\n').trim()
  const [ja, src] = [of('.k-ja'), of('.k-src')]
  if (hit.length === 1) {
    const at = (n: Node) => (n instanceof Element ? n : n.parentElement)?.closest('.k-ja, .k-src')
    const [a, b] = [at(range.startContainer), at(range.endContainer)]
    const part = range.toString().trim()
    if (a && a === b && part) return a.matches('.k-ja') ? { text: part, quote: src } : { text: ja, quote: part }
  }
  return { text: ja, quote: src }
}
