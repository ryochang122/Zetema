import type { Block } from '../shared/types'
import { join } from './paras'

/** 資料の文を、場所の分かる一文ずつにする。AIには番号で選ばせ、原文はここから取り出すので、引用の文が変わらない。 */
export interface Sentence { text: string; page?: number; block?: number }

const END = /[.!?。！？]["”’)\]]?\d{0,3}(?:[,–-]\d{1,3})*$/
/** 文の切れ目。論文の「…mins.39 This」のように、番号が付いた後も切る。略語の後では切らない。 */
const CUT = /(?<=[.!?]["”’)\]]?(?:\d{1,3}(?:[,–-]\d{1,3})*)?)(?<!\b(?:al|vs|cf|Fig|Figs|Dr|Mr|Ms|pp|no|No|Eq|e\.g|i\.e|[A-Z])\.)\s+(?=["“(]?[A-Z0-9\u3040-\u9fff])|(?<=[。！？][」』）]?)(?![」』）]|と|って)/

export const sentences = (t: string) => t.split(CUT).map((s) => s.trim()).filter(Boolean)

const bare = (l: string) => l.replace(/\d+/g, '').replace(/\s+/g, ' ').trim()
/** どのページにも出る、雑誌の名前や「submit your manuscript」のような行 */
export function running(pages: string[]): Set<string> {
  const seen = new Map<string, number>()
  for (const p of pages) for (const l of new Set(p.split('\n').map(bare))) if (l && l.length < 120) seen.set(l, (seen.get(l) ?? 0) + 1)
  const many = Math.max(3, Math.ceil(pages.length * 0.3))
  return new Set([...seen].filter(([, n]) => n >= many).map(([l]) => l))
}
/** 柱は、行の取り出し方で二つに分かれることがあるので、柱の一部だけの行も外す。 */
export const isRunning = (l: string, set: Set<string>) => { const t = bare(l); return !t || set.has(t) || (t.length >= 8 && [...set].some((r) => r.includes(t))) }

export function ofPages(pages: string[]): Sentence[] {
  const junk = running(pages)
  const out: Sentence[] = []
  const sizes = pages.flatMap((p) => p.split('\n').map((l) => l.trim().length).filter((n) => n > 8)).sort((a, b) => a - b)
  const usual = sizes[Math.floor(sizes.length / 2)] ?? 0
  /** 見出しのように、短くて文が終わらず、次が新しい文で始まる行。次の文とつながないよう、そこで切る。 */
  const heading = (l: string, next?: string) => l.length < usual * 0.6 && !END.test(l) && !/[,;:、–-]$/.test(l) && !!next && /^[A-Z“"\u3040-\u9fff]/.test(next)
  pages.forEach((p, i) => {
    const lines = p.split('\n').map((l) => l.trim()).filter((l) => l && !isRunning(l, junk))
    const chunks = ['']
    lines.forEach((l, k) => {
      chunks[chunks.length - 1] = join(chunks.at(-1)!, l)
      if (heading(l, lines[k + 1])) chunks.push('')
    })
    const list = chunks.flatMap(sentences)
    const last = out.at(-1)
    // 文がページをまたぐ時は、始まったページの一文としてつなぐ。
    if (last && list[0] && !END.test(last.text) && /^[a-z]/.test(list[0])) last.text = join(last.text, list.shift()!)
    for (const s of list) out.push({ text: s, page: i + 1 })
  })
  return out
}
export const ofBlocks = (blocks: Block[]): Sentence[] => blocks.flatMap((b, i) => (b.type === 'pre' ? b.text.split(/\n+/).filter((l) => l.trim()) : sentences(b.text)).map((text) => ({ text, block: i })))
