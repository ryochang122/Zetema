import { INBOX, type Inquiry, type Link } from '../shared/types'
import { basisOf, differs, extrasOf, ideasOn, isIdea, linksOn, rootsOf } from './links'
import * as m from './model'

/**
 * 小さな問いの列を「分かったことの要約」として見せるための計算。
 * 考察があれば、答え、考察、元の材料の順の階層にする。考察がない問いは、材料をそのまま並べる。
 */

/** 列に出す1枚。同じ材料が2つの考察を支える時は、両方の下に出る。 */
export interface Leaf {
  id: string
  /** 開いたかどうかを覚える名前。上からたどった道で決まる */
  key: string
  idea: boolean
  /** 何度も出る材料の、最初の1枚。キー操作と動きは、この1枚に付ける */
  main: boolean
  /** ほかの問いから板に借りた材料 */
  guest: boolean
  /** 食い違うと書いた線でつながっている時の、その一言 */
  against?: string
  count: { ideas: number; cards: number; against: number }
  open: boolean
  /** 開いている時だけ中身が入る */
  groups: { title: string; leaves: Leaf[] }[]
  /** 支えている考察。閉じている時に1行ずつ見せる */
  under: string[]
}
export interface Gist {
  tops: Leaf[]
  rest: Leaf[]
  restKey: string
  restOpen: boolean
}

export const restKey = (q: string) => `rest/${q}`

/** 考察がない列と、材料をすべて並べると決めた列はnull */
export function gistOf(d: Inquiry, q: string, opened: string[], flats: string[]): Gist | null {
  if (q === INBOX || flats.includes(q) || !d.columns[q]) return null
  const links = linksOn(d, q)
  const ideas = ideasOn(d, q, links)
  if (!ideas.length) return null
  const open = new Set(opened)
  const own = new Set(d.columns[q])
  const seen = new Set<string>()
  const extras = extrasOf(d, q)

  const leaf = (id: string, path: string[], key: string, l?: Link): Leaf => {
    const guest = !own.has(id)
    const main = !guest && !seen.has(id)
    seen.add(id)
    const at = `${key}/${id}`
    const next = [...path, id]
    const idea = ideas.includes(id)
    const from = basisOf(links, id).filter((x) => !next.includes(x.a))
    const to = extras.filter((x) => x.a === id && !next.includes(x.b))
    const roots = [...rootsOf(links, id)].filter((x) => x !== id)
    const inside = roots.filter((x) => ideas.includes(x)).length
    const isOpen = open.has(at) && from.length + to.length > 0
    const labels = [...new Set(to.map((x) => x.label ?? ''))]
    return {
      id, key: at, idea, main, guest, open: isOpen,
      ...(l && differs(l) && { against: l.label }),
      count: idea ? { ideas: inside, cards: roots.length - inside, against: from.filter(differs).length } : { ideas: 0, cards: from.length + to.length, against: 0 },
      under: from.filter((x) => ideas.includes(x.a)).map((x) => x.a),
      groups: !isOpen ? [] : [
        ...(from.length ? [{ title: idea ? '' : '元になった材料', leaves: from.map((x) => leaf(x.a, next, at, x)) }] : []),
        ...labels.map((t) => ({ title: t || 'つながる材料', leaves: to.filter((x) => (x.label ?? '') === t).map((x) => leaf(x.b, next, at, x)) })),
      ],
    }
  }

  const tops = topsOf(d, q, links, ideas).map((id) => leaf(id, [], q))
  const restOpen = open.has(restKey(q))
  const rest = restOf(d, q, links, ideas).map((id): Leaf => ({ id, key: `${restKey(q)}/${id}`, idea: false, main: true, guest: false, open: false, count: { ideas: 0, cards: 0, against: 0 }, under: [], groups: [] }))
  return { tops, rest, restKey: restKey(q), restOpen }
}

/** ほかの考察を支えていない考察が、一番上に来る。考察から考えた考察を先に、あとは章の流れの順。 */
function topsOf(d: Inquiry, q: string, links = linksOn(d, q), ideas = ideasOn(d, q, links)): string[] {
  const set = new Set(ideas)
  const top = ideas.filter((id) => !links.some((l) => l.a === id && l.heads !== 'none' && set.has(l.b)))
  // 考察どうしが輪になっている時も、考察を見失わない。
  const reach = new Set(top.flatMap((id) => [id, ...rootsOf(links, id)]))
  for (const id of ideas) if (!reach.has(id)) { top.push(id); for (const x of [id, ...rootsOf(links, id)]) reach.add(x) }
  const deep = (id: string) => basisOf(links, id).some((l) => set.has(l.a))
  return [...top.filter(deep), ...top.filter((id) => !deep(id))]
}

/** この列にあって、まだどの考察にもつながっていない材料 */
function restOf(d: Inquiry, q: string, links = linksOn(d, q), ideas = ideasOn(d, q, links)): string[] {
  const used = new Set([...ideas.flatMap((id) => [id, ...rootsOf(links, id)]), ...extrasOf(d, q).map((l) => l.b)])
  return d.columns[q].filter((id) => d.cards[id] && !used.has(id))
}

const flat = (l: Leaf): Leaf[] => [l, ...l.groups.flatMap((g) => g.leaves.flatMap(flat))]

/** 見えている順の並び。矢印キーは、この並びをたどる。 */
export function seenColumns(d: Inquiry, opened: string[], flats: string[]): Record<string, string[]> {
  return Object.fromEntries(m.order(d).map((q) => {
    const g = gistOf(d, q, opened, flats)
    return [q, g ? [...g.tops.flatMap(flat), ...(g.restOpen ? g.rest : [])].filter((l) => l.main).map((l) => l.id) : d.columns[q]]
  }))
}

export function near(d: Inquiry, focus: string | null, dir: m.Dir, opened: string[], flats: string[]) {
  const columns = seenColumns(d, opened, flats)
  if (!focus || !d.cards[focus] || Object.values(columns).some((l) => l.includes(focus))) return m.neighbor({ ...d, columns }, focus, dir)
  // 畳んだ中にいた時は、その列の先頭から始める。
  return columns[m.columnOf(d, focus) ?? INBOX]?.[0]
}

/** 要約の列では、上下は見えている隣と入れ替える。左右は、ほかの列と同じ。 */
export function shift(d: Inquiry, id: string, dir: m.Dir, opened: string[], flats: string[]): Inquiry {
  const q = m.columnOf(d, id)
  const g = q && gistOf(d, q, opened, flats)
  if (!g || dir === 'left' || dir === 'right') return m.nudge(d, id, dir)
  const to = beside(d, q, id, dir === 'up' ? -1 : 1)
  return to ? swap(d, q, id, to) : d
}

/** 上下に並ぶ、入れ替えられる相手。考察は、同じ段の考察だけと入れ替わる。 */
export function beside(d: Inquiry, q: string, id: string, step: 1 | -1): string | undefined {
  const links = linksOn(d, q)
  const deep = (x: string) => basisOf(links, x).some((l) => isIdea(d, links, l.a))
  for (const list of [topsOf(d, q, links), restOf(d, q, links)]) {
    const i = list.indexOf(id)
    const to = i < 0 ? undefined : list[i + step]
    if (to && d.columns[q].includes(id) && d.columns[q].includes(to) && deep(id) === deep(to)) return to
  }
}

export function swap(d: Inquiry, q: string, a: string, b: string): Inquiry {
  return { ...d, columns: { ...d.columns, [q]: d.columns[q].map((x) => (x === a ? b : x === b ? a : x)) } }
}

/** 畳んだ中にある材料を見せるために、開く所。もう見えている時と、列にない時は空 */
export function pathTo(d: Inquiry, id: string, opened: string[], flats: string[]): string[] {
  const q = m.columnOf(d, id)
  if (!q || seenColumns(d, opened, flats)[q]?.includes(id)) return []
  if (restOf(d, q).includes(id)) return [restKey(q)]
  const links = linksOn(d, q)
  const extras = extrasOf(d, q)
  const walk = (at: string, path: string[]): string[] | null => {
    if (at === id) return path
    const next = [...basisOf(links, at).map((l) => l.a), ...extras.filter((l) => l.a === at).map((l) => l.b)]
    for (const x of next) {
      if (path.some((p) => p.split('/').includes(x))) continue
      const got = walk(x, [...path, `${path.at(-1) ?? q}/${at}`])
      if (got) return got
    }
    return null
  }
  for (const top of topsOf(d, q, links)) {
    const got = walk(top, [])
    if (got) return got
  }
  return []
}

/** 新しく入った材料が「まだ使っていない」に入る時は、そこを開いて見せる。 */
export function opensFor(was: Inquiry, now: Inquiry): string[] {
  if (was.id !== now.id || was.columns === now.columns) return []
  return now.questions.filter((q) => {
    const old = was.columns[q.id]
    const fresh = old && now.columns[q.id].filter((id) => !old.includes(id))
    return fresh?.length && ideasOn(now, q.id).length && restOf(now, q.id).some((id) => fresh.includes(id))
  }).map((q) => restKey(q.id))
}

/** 材料を別の問いへ移して、根拠が減った考察の数。線は残るので、戻せば元のつながりも戻る。 */
export function loosened(was: Inquiry, now: Inquiry): number {
  return was.questions.reduce((n, { id: q }) => {
    if (!now.columns[q]) return n
    const [a, b] = [linksOn(was, q), linksOn(now, q)]
    const here = new Set([...now.columns[q], ...(now.boards?.[q]?.guests ?? [])])
    return n + ideasOn(was, q, a).filter((id) => here.has(id) && basisOf(b, id).length < basisOf(a, id).length).length
  }, 0)
}
