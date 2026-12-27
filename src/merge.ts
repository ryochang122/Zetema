import { INBOX, type Inquiry, type Part } from '../shared/types'
import { textOf } from './article'
import { addCards } from './model'
import { openSlot } from './slots'

/**
 * 同じ問いを二つのタブで直した時に、両方の変更を合わせる。baseは、分かれる前の中身。
 * 片方だけが変えた所は、変えた方を使う。両方が同じ文を変えた時は手元の文を残し、もう一方の文は未整理にメモとして置く。
 */
export function merge(base: Inquiry, mine: Inquiry, theirs: Inquiry): { doc: Inquiry; clashes: number } {
  // 別々の記事を開いていた時は、手元で開いている記事にそろえてから合わせる。
  const slot = mine.slot ?? ''
  if (Array.isArray(base.questions)) base = openSlot(base, slot)
  theirs = openSlot(theirs, slot)
  const lost: string[] = []
  const doc = join(base, mine, theirs, [], lost) as Inquiry
  const out = tidy({ ...doc, rev: theirs.rev, updatedAt: theirs.updatedAt })
  const texts = [...new Set(lost)]
  return { doc: texts.length ? addCards(out, texts.map((t) => ({ kind: 'memo' as const, text: `別のタブで書いた文：${t}` })), INBOX)[0] : out, clashes: texts.length }
}

type Obj = Record<string, unknown>
const plain = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const TEXT = new Set(['text', 'title', 'conclusion', 'answer'])

function join(b: unknown, m: unknown, t: unknown, path: string[], lost: string[]): unknown {
  if (same(m, b) || same(m, t)) return t
  if (same(t, b)) return m
  // 消した方と直した方がある時は、直した方を残す。
  if (m === undefined) return t
  if (t === undefined) return m
  const part = path[0] === 'article' && path[1] === 'parts' && path.length === 3
  if (part) {
    note(textOf(m as Part), textOf(t as Part), lost)
    return m
  }
  if (Array.isArray(m) && Array.isArray(t)) return list(Array.isArray(b) ? b : [], m, t, path, lost)
  if (plain(m) && plain(t)) {
    const was = plain(b) ? b : {}
    const out: Obj = {}
    for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
      const v = join(was[k], m[k], t[k], [...path, k], lost)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (typeof m === 'string' && typeof t === 'string' && TEXT.has(path.at(-1)!) && path[0] !== 'advice' && path[0] !== 'chat') return note(m, t, lost)
  return m
}

/** 書き途中のものが先に届いていることがあるので、片方がもう片方を含む時は、食い違いに数えない。 */
function note(m: string, t: string, lost: string[]) {
  if (t.trim() && !m.includes(t.trim())) lost.push(t.trim())
  return m
}

const keyOf = (x: unknown) => (plain(x) && typeof x.id === 'string' ? x.id : typeof x === 'string' ? x : JSON.stringify(x))

function list(b: unknown[], m: unknown[], t: unknown[], path: string[], lost: string[]): unknown[] {
  const [bm, mm, tm] = [b, m, t].map((l) => new Map(l.map((x) => [keyOf(x), x])))
  const got = new Map<string, unknown>()
  for (const k of new Set([...mm.keys(), ...tm.keys()])) {
    const v = join(bm.get(k), mm.get(k), tm.get(k), [...path, k], lost)
    if (v !== undefined) got.set(k, v)
  }
  // 並べ替えた方の順番を使い、もう一方が足したものを、足した時の隣に入れる。
  const kept = (l: Map<string, unknown>) => [...l.keys()].filter((k) => bm.has(k) && mm.has(k) && tm.has(k)).join('\n')
  const [first, second] = kept(mm) === kept(bm) ? [tm, mm] : [mm, tm]
  const order = [...first.keys()]
  const other = [...second.keys()]
  other.forEach((k, i) => {
    if (first.has(k)) return
    const prev = other.slice(0, i).reverse().find((x) => order.includes(x))
    order.splice(prev === undefined ? 0 : order.indexOf(prev) + 1, 0, k)
  })
  return order.filter((k) => got.has(k)).map((k) => got.get(k))
}

/** 材料が二つの場所に入ったり、どこにもない状態になったりしないようにする。 */
function tidy(d: Inquiry): Inquiry {
  const seen = new Set<string>()
  const once = (ids: string[], used: Set<string>) => ids.filter((id) => d.cards[id] && !used.has(id) && used.add(id))
  const columns: Inquiry['columns'] = {}
  for (const c of [...d.questions.map((q) => q.id), INBOX]) columns[c] = once(d.columns[c] ?? [], seen)
  columns[INBOX].push(...Object.keys(d.cards).filter((id) => !seen.has(id)))
  const used = new Set<string>()
  const pairs = new Set<string>()
  const links = d.links?.filter((l) => d.cards[l.a] && d.cards[l.b] && !pairs.has([l.a, l.b].sort().join()) && pairs.add([l.a, l.b].sort().join()))
  const boards = d.boards && Object.fromEntries(Object.entries(d.boards).filter(([k]) => columns[k]))
  return { ...d, columns, ...(links && { links }), ...(boards && { boards }), ...(d.plan && { plan: { ...d.plan, chapters: d.plan.chapters.map((c) => ({ ...c, cards: once(c.cards, used) })) } }) }
}
