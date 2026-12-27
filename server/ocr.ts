import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { OcrLine } from '../shared/types'
import { launch } from './exec'
import { ImportError } from './web'

const run = promisify(execFile)
const tools = join(dirname(fileURLToPath(import.meta.url)), '../tools')

let making: Promise<string> | undefined
/** Macに入っている文字認識を呼ぶ、小さな部品。初めて使う時に、tools/ocr.swift から作る。 */
function tool(): Promise<string> {
  if (process.env.OCR_BIN) return Promise.resolve(process.env.OCR_BIN)
  if (process.platform !== 'darwin') throw new ImportError('画像の文字の読み取りは、Macでだけ使えます')
  const bin = join(tools, 'ocr')
  if (existsSync(bin)) return Promise.resolve(bin)
  return (making ??= (async () => {
    await run('xcode-select', ['-p']).catch(() => { throw new ImportError('文字を読み取る部品を作れません。ターミナルで xcode-select --install を実行してから、もう一度試してください') })
    // 途中で止まっても、作りかけを使わないようにする。
    await run('swiftc', ['-O', join(tools, 'ocr.swift'), '-o', `${bin}.tmp`], { timeout: 180_000 }).catch((e) => { console.error(e); throw new ImportError('文字を読み取る部品を作れませんでした。macOS 13以上で使えます') })
    await rename(`${bin}.tmp`, bin)
    return bin
  })().finally(() => { making = undefined }))
}

const temp = async <T>(job: (dir: string) => Promise<T>): Promise<T> => {
  const dir = await mkdtemp(join(tmpdir(), 'desk-ocr-'))
  try {
    return await job(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Macの文字認識で、PDFの指定したページを読む。外には送らない。 */
export async function readPages(pdf: Uint8Array, pages: number[], signal: AbortSignal): Promise<Record<number, OcrLine[]>> {
  const bin = await tool()
  return temp(async (dir) => {
    await writeFile(join(dir, 'a.pdf'), pdf)
    try {
      await run(...launch(bin, [join(dir, 'a.pdf'), join(dir, 'a.json'), `pages=${pages.join(',')}`]), { timeout: 180_000, signal })
    } catch (e) {
      if (!signal.aborted) console.error(e)
      throw new ImportError('文字を読み取れませんでした。もう一度試してください')
    }
    const got = JSON.parse(await readFile(join(dir, 'a.json'), 'utf8')) as { page: number; lines: { text: string; conf: number; x: number; y: number; w: number; h: number }[] }[]
    const r = (v: number) => Math.round(v * 1e4) / 1e4
    return Object.fromEntries(got.map((p) => [p.page, p.lines.map((l) => ({ t: l.text, x: r(l.x), y: r(l.y), w: r(l.w), h: r(l.h), c: Math.round(l.conf * 100) / 100 }))]))
  })
}

/** JPEGの幅と高さ */
export function sizeOf(b: Uint8Array): [number, number] {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new ImportError('写真の形式を読めませんでした')
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) { i++; continue }
    const m = b[i + 1]
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b[i + 7] * 256 + b[i + 8], b[i + 5] * 256 + b[i + 6]]
    if (m === 0xff) { i++; continue }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue }
    i += 2 + b[i + 2] * 256 + b[i + 3]
  }
  throw new ImportError('写真の大きさを読めませんでした')
}

/** 文字認識の部品はPDFだけを受け取るので、写真を1ページのPDFに包む。200dpiで元の画素と同じ大きさになる。 */
export function wrapJpeg(jpeg: Uint8Array): Uint8Array {
  const [w, h] = sizeOf(jpeg)
  const [pw, ph] = [w * 0.36, h * 0.36].map((v) => v.toFixed(2))
  const draw = `q ${pw} 0 0 ${ph} 0 0 cm /I Do Q`
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')]
  const at: number[] = []
  const len = () => parts.reduce((s, p) => s + p.length, 0)
  const obj = (n: number, head: string, body?: Uint8Array) => {
    at[n] = len()
    parts.push(Buffer.from(`${n} 0 obj\n${head}\n`))
    if (body) parts.push(Buffer.from('stream\n'), Buffer.from(body), Buffer.from('\nendstream\n'))
    parts.push(Buffer.from('endobj\n'))
  }
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>`)
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg)
  obj(5, `<< /Length ${draw.length} >>`, Buffer.from(draw))
  const start = len()
  parts.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(at[n]).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`))
  return Buffer.concat(parts)
}

/** iPhoneの写真（HEIC）はブラウザで出せないので、Macに入っている道具でJPEGにする。 */
export async function heicToJpeg(bytes: Uint8Array): Promise<Uint8Array> {
  if (process.platform !== 'darwin') throw new ImportError('この写真の形式（HEIC）は、Macの上でだけ取り込めます')
  return temp(async (dir) => {
    await writeFile(join(dir, 'a.heic'), bytes)
    await run('/usr/bin/sips', ['-s', 'format', 'jpeg', join(dir, 'a.heic'), '--out', join(dir, 'a.jpg')], { timeout: 60_000 }).catch(() => { throw new ImportError('写真を開けませんでした') })
    return readFile(join(dir, 'a.jpg'))
  })
}
