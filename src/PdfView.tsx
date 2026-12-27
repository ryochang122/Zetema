import { useEffect, useRef, useState } from 'react'
import type { OcrLine, Resource } from '../shared/types'
import { api } from './api'
import { spaced } from './model'
import { load, TextLayer, type PDFDocumentProxy } from './pdf'
import { OcrLayer } from './ReadAid'
import { showAt } from './Reader'
import { useReading } from './reading'
import type { ReaderAt } from './state'

const plain = (s: string) => spaced(s).replace(/\s+/g, '')

function highlight(layer: HTMLElement, quote: string) {
  const spans = [...layer.querySelectorAll<HTMLElement>('span')].filter((s) => !s.children.length && s.textContent)
  const starts: number[] = []
  let all = ''
  for (const s of spans) {
    starts.push(all.length)
    all += plain(s.textContent!)
  }
  let q = plain(quote)
  let i = all.indexOf(q)
  // 行末のハイフンやページのまたぎで少し違う時は、始めの方だけで場所を示す。
  for (const n of [60, 30]) if (i < 0 && q.length > n) { q = q.slice(0, n); i = all.indexOf(q) }
  if (i < 0) return false
  const hit = spans.filter((s, k) => starts[k] < i + q.length && starts[k] + plain(s.textContent!).length > i)
  hit.forEach((s) => s.classList.add('mark'))
  showAt(hit[0])
  return true
}

export function PdfView({ r, at }: { r: Resource; at: ReaderAt }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [width, setWidth] = useState(0)
  const [ratio, setRatio] = useState(1.414)
  const box = useRef<HTMLDivElement>(null)
  const lines = useReading(r.id).data?.lines

  useEffect(() => {
    const task = load(api.raw(r.id))
    let live = true
    task.promise.then(
      async (d) => {
        const v = (await d.getPage(1)).getViewport({ scale: 1 })
        if (!live) return
        setRatio(v.height / v.width)
        setPdf(d)
      },
      () => live && setError('PDFを開けませんでした。パスワード付きか、壊れている可能性があります'),
    )
    return () => {
      live = false
      void task.destroy()
    }
  }, [r.id])

  // 資料の幅が動いている間は描き直さず、止まってから合わせる。
  useEffect(() => {
    let t = 0
    const o = new ResizeObserver(([e]) => {
      clearTimeout(t)
      t = window.setTimeout(() => setWidth(Math.floor(e.contentRect.width)), 160)
    })
    o.observe(box.current!)
    return () => {
      clearTimeout(t)
      o.disconnect()
    }
  }, [])

  const page = at.at?.page
  useEffect(() => {
    if (pdf && width && page) box.current?.querySelector(`[data-page="${page}"]`)?.scrollIntoView({ block: 'start' })
  }, [pdf, width > 0, page, at.nonce])

  return (
    <div className="pdf" ref={box}>
      {error && <p className="problem">{error}</p>}
      {pdf && width > 0 && Array.from({ length: pdf.numPages }, (_, i) => (
        <Page key={i} pdf={pdf} n={i + 1} width={width} ratio={ratio} quote={page === i + 1 ? at.at?.quote : undefined} nonce={at.nonce} lines={lines?.[i + 1]} />
      ))}
    </div>
  )
}

function Page({ pdf, n, width, ratio, quote, nonce, lines }: { lines?: OcrLine[]; pdf: PDFDocumentProxy; n: number; width: number; ratio: number; quote?: string; nonce: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [shape, setShape] = useState(ratio)
  const [ready, setReady] = useState(0)

  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: ref.current!.closest('.reader-body'), rootMargin: '1200px 0px' })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])

  useEffect(() => {
    if (!near) return
    let live = true
    let stop = () => {}
    void (async () => {
      const page = await pdf.getPage(n)
      if (!live) return
      const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
      setShape(viewport.height / viewport.width)
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const c = canvas.current!
      c.width = Math.floor(viewport.width * dpr)
      c.height = Math.floor(viewport.height * dpr)
      const job = page.render({ canvas: c, viewport, transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0] })
      const box = text.current!
      box.replaceChildren()
      box.style.setProperty('--total-scale-factor', String(viewport.scale))
      const layer = new TextLayer({ textContentSource: page.streamTextContent(), container: box, viewport })
      stop = () => {
        job.cancel()
        layer.cancel()
      }
      await Promise.all([job.promise, layer.render()])
      if (live) setReady((x) => x + 1)
    })().catch((e: Error) => {
      if (live && !/cancel/i.test(e.name + e.message)) console.error(e)
    })
    return () => {
      live = false
      stop()
    }
  }, [near, width, pdf, n])

  useEffect(() => {
    if (ready && quote) highlight(lines?.length ? ref.current!.querySelector<HTMLElement>('.ocrLayer')! : text.current!, quote)
  }, [ready, quote, nonce, lines])

  return (
    <div className="page" ref={ref} data-page={n} style={{ aspectRatio: `1 / ${shape}` }} aria-label={`${n}ページ`}>
      {near && <canvas ref={canvas} />}
      <div className="textLayer" ref={text} hidden={!!lines?.length} />
      {near && lines && lines.length > 0 && <OcrLayer lines={lines} ratio={shape} />}
    </div>
  )
}
