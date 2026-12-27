import type { OcrLine } from '../shared/types'

/** 位置の付いた行を、段落にまとめる。英語の資料を、段落ごとに日本語と並べるために使う。 */
export type Placed = Pick<OcrLine, 't' | 'x' | 'y' | 'w' | 'h'>

const CJK = /[\u3040-\u30ff\u3400-\u9fff]/
export function join(a: string, b: string): string {
  if (!a) return b
  // 行末のハイフンは、続く語が小文字で始まる時だけ、つなぎとして外す。
  if (/[a-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b
  return CJK.test(a.at(-1)!) || CJK.test(b[0] ?? '') ? a + b : `${a} ${b}`
}

const middle = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)] ?? 0

export function paras(lines: Placed[]): string[] {
  const rows = lines.map((l) => ({ ...l, t: l.t.trim() })).filter((l) => l.t)
  if (!rows.length) return []
  const steps = rows.slice(1).map((l, i) => l.y - rows[i].y).filter((d) => d > 0)
  const step = middle(steps) || 1
  const size = middle(rows.map((l) => l.h))
  const wide = middle(rows.map((l) => l.w))
  const out: string[] = []
  let now = ''
  const flush = () => { if (now) out.push(now); now = '' }
  rows.forEach((l, i) => {
    const p = rows[i - 1]
    if (p) {
      const gap = l.y - p.y
      const column = gap < -step
      const far = gap > step * 1.35
      const sized = Math.abs(l.h - p.h) > size * 0.25
      const indented = l.x - p.x > size * 0.6 && l.x - p.x < wide * 0.3 && /[.!?。”"')\]]$/.test(p.t)
      const short = p.w < wide * 0.75 && /[.!?。”"')\]]$/.test(p.t)
      // 上付きの番号や字の大きさで行が離れても、文の途中なら続ける。
      const flows = !/[.!?。”"')\]]$/.test(p.t) && /^[a-z]/.test(l.t)
      if (!flows && ((column && /[.!?。”"')\]]$/.test(p.t)) || (!column && (far || sized || indented || short)))) flush()
    }
    now = join(now, l.t)
  })
  flush()
  // ページ番号や行番号だけの段落は、訳しても写しても使わない。
  return out.filter((t) => !/^[\d\s.,\-–]+$/.test(t)).flatMap(split)
}

/** 長い段落は、文の切れ目で400字ほどに分ける。訳と原文を見比べやすく、要る所だけ切り出せる。 */
export function split(t: string): string[] {
  if (t.length < 700) return [t]
  const out = ['']
  for (const s of t.split(/(?<=[.!?。]["”’)]?)(?<!\b(?:al|vs|cf|Fig|Dr|pp|e\.g|i\.e|[A-Z])\.)\s*(?=[\sA-Z“"(\u3040-\u9fff])/)) {
    if (out.at(-1)!.length >= 400) out.push('')
    out[out.length - 1] = join(out.at(-1)!, s.trim())
  }
  if (out.length > 1 && out.at(-1)!.length < 120) out.push(join(out.splice(-2, 1)[0], out.pop()!))
  return out
}

/** 日本語で読めない資料か。文字の少ない資料では決めない。 */
export function foreign(texts: string[]): boolean {
  const s = texts.join(' ').slice(0, 20_000)
  const latin = (s.match(/[a-zA-Z]/g) ?? []).length
  const ja = (s.match(/[\u3040-\u30ff\u4e00-\u9fff]/g) ?? []).length
  return latin > 120 && ja < latin * 0.05
}
