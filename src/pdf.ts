import * as pdfjs from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { spaced } from './model'

pdfjs.GlobalWorkerOptions.workerSrc = worker

export const load = (url: string) =>
  pdfjs.getDocument({
    url,
    cMapUrl: '/pdf/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdf/standard_fonts/',
    wasmUrl: '/pdf/wasm/',
    isEvalSupported: false,
  } as Parameters<typeof pdfjs.getDocument>[0])

export const { TextLayer } = pdfjs
export type { PDFDocumentProxy } from 'pdfjs-dist'

export async function pdfText(url: string): Promise<string[]> {
  const task = load(url)
  const doc = await task.promise
  const pages: string[] = []
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent()
      pages.push(spaced(items.map((x) => ('str' in x ? x.str + (x.hasEOL ? '\n' : '') : '')).join('')))
    }
  } finally {
    await task.destroy()
  }
  return pages
}

/** 1ページの文字を、位置の付いた行にする。 */
export async function pageLines(doc: import('pdfjs-dist').PDFDocumentProxy, n: number) {
  const page = await doc.getPage(n)
  const { width, height } = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  const out: { t: string; x: number; y: number; w: number; h: number }[] = []
  let now: (typeof out)[number] | null = null
  for (const it of items) {
    if (!('str' in it)) continue
    const size = Math.hypot(it.transform[2], it.transform[3]) || it.height
    const x = it.transform[4] / width
    const y = 1 - it.transform[5] / height
    if (it.str) {
      const last: (typeof out)[number] | null = now
      // 高さがほぼ同じで、右へ続くものを一行にする。
      if (last && Math.abs(last.y - y) < (size / height) * 0.6 && x >= last.x + last.w - 0.02 && x - (last.x + last.w) < 0.06) {
        const gap = x - (last.x + last.w) > (size / width) * 0.15 && !/\s$/.test(last.t) && !/^\s/.test(it.str)
        last.t += (gap ? ' ' : '') + it.str
        last.w = x + it.width / width - last.x
        last.h = Math.max(last.h, size / height)
      } else if (it.str.trim()) out.push((now = { t: it.str, x, y, w: it.width / width, h: size / height }))
    }
    if (it.hasEOL) now = null
  }
  return out.map((l) => ({ ...l, t: spaced(l.t) }))
}
