import type { Seg, SegKind } from '../shared/types'

/** 記事の文字検索。画面でも、AIに渡す箇所を絞る時にも、同じ計算を使う。 */

const kana = (s: string) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
/** 全角と半角、大文字と小文字、ひらがなとカタカナ、語尾の伸ばす音の違いをなくす。 */
export const fold = (s: string) => kana(s.normalize('NFKC').toLowerCase()).replace(/ー/g, '')

/** foldした文字の位置から、元の文の位置へ戻せるようにする。 */
function foldMap(s: string): { text: string; at: number[] } {
  let text = ''
  const at: number[] = []
  for (let i = 0; i < s.length;) {
    let n = s.codePointAt(i)! > 0xffff ? 2 : 1
    while (/[\u3099\u309a\uff9e\uff9f]/.test(s[i + n] ?? '')) n++
    const f = fold(s.slice(i, i + n))
    for (let k = 0; k < f.length; k++) at.push(i)
    text += f
    i += n
  }
  at.push(s.length)
  return { text, at }
}

export interface Indexed extends Seg { f: string }
export const index = (segs: Seg[]): Indexed[] => segs.map((s) => ({ ...s, f: fold(s.text) }))

/**
 * 日本語は2文字ずつ、英数字は一語ずつに切る。値は言葉の重み。
 * 「だっけ」「くらい」のような、ひらがなだけのつながりは軽く見る。元がカタカナのものは軽くしない。
 */
function grams(q: string): Map<string, number> {
  const out = new Map<string, number>()
  const { text, at } = foldMap(q)
  for (const m of text.matchAll(/[a-z0-9_.]+|[\p{Script=Han}\p{Script=Hiragana}々]+/gu)) {
    const w = m[0]
    const put = (g: string, from: number) => {
      const was = q.slice(at[from], at[from + g.length])
      const soft = (was.match(/[ぁ-ん]/g) ?? []).length
      out.set(g, Math.max(out.get(g) ?? 0, soft >= g.length ? 0.2 : soft ? 0.6 : 1))
    }
    if (/^[a-z0-9_.]/.test(w) || w.length === 1) put(w, m.index)
    else for (let i = 0; i < w.length - 1; i++) put(w.slice(i, i + 2), m.index + i)
  }
  return out
}

const WEIGHT: Record<SegKind, number> = { title: 1.3, answer: 1.25, h: 1.1, p: 1, quote: 1, table: 1.05, caption: 1, code: 0.8 }

/** 珍しい言葉が合うほど高い点になる。0から1の割合に、箇所の種類の重みを掛ける。 */
export function rank(segs: Indexed[], q: string): { seg: Indexed; score: number }[] {
  const list = [...grams(q)]
  if (!list.length || !segs.length) return []
  const has = list.map(([g]) => segs.map((s) => s.f.includes(g)))
  const w = has.map((h, k) => Math.log(1 + segs.length / Math.max(1, h.reduce((n, x) => n + Number(x), 0))) * list[k][1])
  // どの記事にもない言葉も分母に入れる。言葉の多くが見つからない時に、高い点を付けないため。
  const all = w.reduce((a, b) => a + b, 0) || 1
  return segs.map((seg, i) => ({ seg, score: (list.reduce((n, _, k) => n + (has[k][i] ? w[k] : 0), 0) / all) * WEIGHT[seg.kind] })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
}

/** 記事ごとのまとまり。打つたびに作り直さない。 */
const groups = new WeakMap<Indexed[], { byId: Map<string, Indexed[]>; whole: Indexed[] }>()
function grouped(segs: Indexed[]) {
  const had = groups.get(segs)
  if (had) return had
  const byId = new Map<string, Indexed[]>()
  for (const s of segs) byId.get(s.id)?.push(s) ?? byId.set(s.id, [s])
  const whole = [...byId].map(([id, list]): Indexed => ({ id, part: '', kind: 'p', text: '', f: list.map((s) => s.f).join('\n') }))
  const made = { byId, whole }
  groups.set(segs, made)
  return made
}

export interface Hit { id: string; title: string; segs: Indexed[]; score: number }

/** 打つそばから出す候補。言葉がすべて入った箇所を先に、うろ覚えで一部だけ合う箇所を後に出す。 */
export function find(segs: Indexed[], q: string, max = 8): Hit[] {
  const words = fold(q).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const { byId, whole } = grouped(segs)
  const near = new Map<string, { seg: Indexed; score: number }[]>()
  for (const x of rank(segs, q)) near.get(x.seg.id)?.push(x) ?? near.set(x.seg.id, [x])
  const covers = new Map(rank(whole, q).map((x) => [x.seg.id, x.score]))
  const out: Hit[] = []
  for (const [id, list] of byId) {
    const title = list.find((s) => s.kind === 'title')?.text ?? ''
    const full = list.filter((s) => words.every((w) => s.f.includes(w)))
    const spread = !full.length && words.every((w) => list.some((s) => s.f.includes(w)))
    const best = near.get(id) ?? []
    const cover = covers.get(id) ?? 0
    const score = (full.length ? 2 : spread ? 1.2 : 0) + (best[0]?.score ?? 0) + cover + (full.some((s) => s.kind === 'title') ? 0.5 : 0)
    // 一部だけ合う時は、記事全体で言葉の4割ほどがそろったものに絞る。
    if (!full.length && !spread && cover < 0.4) continue
    const order = full.length ? full.sort((a, b) => WEIGHT[b.kind] - WEIGHT[a.kind]) : best.map((x) => x.seg)
    const body = order.filter((s) => s.kind !== 'title')
    out.push({ id, title, segs: (body.length ? body : list.filter((s) => s.kind === 'answer')).slice(0, 2), score })
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max)
}

/** 合った言葉の前後を抜き出し、合った所に印を付ける。 */
export function snippet(text: string, q: string, len = 76): { t: string; hit?: true }[] {
  const { text: f, at } = foldMap(text)
  const words = fold(q).split(/\s+/).filter(Boolean)
  const exact = words.filter((w) => f.includes(w))
  const marks = new Array<boolean>(text.length).fill(false)
  let first = Infinity
  for (const w of exact.length ? exact : [...grams(q)].flatMap(([g, n]) => (n > 0.2 ? [g] : []))) {
    for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + 1)) {
      first = Math.min(first, at[i])
      marks.fill(true, at[i], Math.max(at[i + w.length], at[i] + 1))
    }
  }
  const from = first === Infinity || first < 24 ? 0 : first - 16
  const out: { t: string; hit?: true }[] = from ? [{ t: '…' }] : []
  for (let i = from; i < Math.min(text.length, from + len); i++) {
    const last = out.at(-1)
    const c = text[i] === '\n' ? ' ' : text[i]
    if (last && !!last.hit === marks[i]) last.t += c
    else out.push(marks[i] ? { t: c, hit: true } : { t: c })
  }
  if (from + len < text.length) out.push({ t: '…' })
  return out
}
