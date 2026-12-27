import { INBOX, type Card, type Inquiry, type Row, type Scope } from '../shared/types'
import { addCards, addQuestion, columnOf, type Dir, moveCards, uid } from './model'

/**
 * 表で整理する机。列は小さな問い、行は比べるもの。
 * 材料は今までと同じ columns に入れたまま、当てはまる行だけを材料に持たせる。だから、列と表はいつでも行き来できる。
 */

export const isTable = (d: Inquiry) => d.layout === 'table'
export const rowsOf = (d: Inquiry): Row[] => d.rows ?? []
/** その材料に付いている、今もある行 */
export const rowsFor = (d: Inquiry, c?: Card): string[] => (c?.rows ?? []).filter((id) => rowsOf(d).some((r) => r.id === id))
export const rowNames = (d: Inquiry, c?: Card) => rowsOf(d).filter((r) => c?.rows?.includes(r.id)).map((r) => r.text)

/** rowがnullの時は、どの行にも付いていない材料 */
export const cellOf = (d: Inquiry, q: string, row: string | null): string[] =>
  (d.columns[q] ?? []).filter((id) => { const rows = rowsFor(d, d.cards[id]); return row === null ? !rows.length : rows.includes(row) })

/** 行の決まっていない材料がある時だけ、最後に「共通・未定」の行を出す。 */
export const linesOf = (d: Inquiry): (string | null)[] => [...rowsOf(d).map((r) => r.id), ...(d.questions.some((q) => cellOf(d, q.id, null).length) ? [null] : [])]

const withRows = (d: Inquiry, id: string, rows: string[]): Inquiry => {
  const { rows: _, ...card } = d.cards[id]
  return { ...d, cards: { ...d.cards, [id]: rows.length ? { ...card, rows } : card } }
}

/** 読点か改行で区切って、まとめて足せる。同じ名前は足さない。 */
export const splitNames = (text: string) => [...new Set(text.split(/[、，,\n]/).map((t) => t.trim()).filter(Boolean))]
export function addRows(d: Inquiry, names: string[]): Inquiry {
  const has = new Set(rowsOf(d).map((r) => r.text))
  const fresh = names.filter((t) => !has.has(t))
  if (!fresh.length) return d
  const next = { ...d, rows: [...rowsOf(d), ...fresh.map((text) => ({ id: uid(), text }))] }
  // 後から行を足した時も、名前の出てくる材料は、その行へ入れる。
  return guess(next, next.questions.flatMap((q) => cellOf(next, q.id, null)))
}
export const renameRow = (d: Inquiry, id: string, text: string): Inquiry => ({ ...d, rows: rowsOf(d).map((r) => (r.id === id ? { ...r, text } : r)) })
export function moveRow(d: Inquiry, id: string, to: number): Inquiry {
  const rows = [...rowsOf(d)]
  const from = rows.findIndex((r) => r.id === id)
  if (from < 0 || to < 0 || to >= rows.length || from === to) return d
  rows.splice(to, 0, ...rows.splice(from, 1))
  return { ...d, rows }
}
/** 行を消しても材料は消さず、ほかの行か「共通・未定」に残す。 */
export function removeRow(d: Inquiry, id: string): Inquiry {
  let next: Inquiry = { ...d, rows: rowsOf(d).filter((r) => r.id !== id) }
  for (const c of Object.values(d.cards)) if (c.rows?.includes(id)) next = withRows(next, c.id, c.rows.filter((r) => r !== id))
  return next
}

/** 表計算や、Webページの表から写した文を読む。1行目が小さな問い、1列目が比べるもの。表に見えない時は何も返さない。 */
export function readGrid(text: string): string[][] | null {
  const grid: string[][] = [[]]
  let cell = ''
  let quoted = false
  const src = text.replace(/\r\n?/g, '\n')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (src[i + 1] === '"') { cell += c; i++ }
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === '\t') { grid.at(-1)!.push(cell.trim()); cell = '' }
    else if (c === '\n') { grid.at(-1)!.push(cell.trim()); cell = ''; grid.push([]) }
    else cell += c
  }
  grid.at(-1)!.push(cell.trim())
  const rows = grid.filter((r) => r.some(Boolean))
  const w = rows[0]?.length ?? 0
  const uniq = (t: string[]) => t.every(Boolean) && new Set(t).size === t.length
  if (rows.length < 2 || w < 2 || rows.some((r) => r.length !== w)) return null
  return uniq(rows[0].slice(1)) && uniq(rows.slice(1).map((r) => r[0])) ? rows : null
}

/** 読んだ表を足す。同じ名前の行と列には中身だけを入れ、同じマスに同じ文がある時は足さない。 */
export function addGrid(d: Inquiry, grid: string[][]): { next: Inquiry; rows: number; cols: number; cards: number } {
  const [head, ...body] = grid
  let next: Inquiry = { ...d, rows: [...rowsOf(d)] }
  const rowIds = body.map(([name]) => next.rows!.find((r) => r.text === name)?.id ?? (() => { const r = { id: uid(), text: name }; next.rows!.push(r); return r.id })())
  const qIds = head.slice(1).map((name) => {
    const q = next.questions.find((x) => x.text === name)
    if (q) return q.id
    const [more, id] = addQuestion(next, name)
    next = more
    return id
  })
  let cards = 0
  qIds.forEach((q, x) => {
    const has = new Set(rowIds.flatMap((r) => cellOf(next, q, r).map((id) => `${r} ${next.cards[id].text}`)))
    const made = rowIds.flatMap((r, y) => { const text = body[y][x + 1]; return text && !has.has(`${r} ${text}`) ? [{ kind: 'memo' as const, text, rows: [r] }] : [] })
    cards += made.length
    next = addCards(next, made, q)[0]
  })
  return { next, rows: next.rows!.length - rowsOf(d).length, cols: next.questions.length - d.questions.length, cards }
}

/** 材料の文、なければ出典の題名に、行の名前が1つだけ出てくる時は、その行に入れる。迷う時は決めない。 */
export function guess(d: Inquiry, ids: string[]): Inquiry {
  const only = (t = '') => {
    // 「ハト」と「キジバト」のように名前が含まれ合う時は、長い方だけを数える。
    const hit = rowsOf(d).filter((r) => t.includes(r.text))
    const long = hit.filter((r) => !hit.some((x) => x !== r && x.text.includes(r.text)))
    return long.length === 1 ? long[0].id : undefined
  }
  let next = d
  for (const id of ids) {
    const c = d.cards[id]
    if (!c || rowsFor(d, c).length) continue
    const row = only(c.text) ?? (rowsOf(d).some((r) => c.text.includes(r.text)) ? undefined : only(c.source?.title))
    if (row) next = withRows(next, id, [row])
  }
  return next
}

/** 材料をマスに置く。fromは、つかんだ行。ほかの行にも当てはまる材料は、つかんだ行だけを置き換える。 */
export function putIn(d: Inquiry, ids: string[], q: string, row: string | null, from?: string | null, at?: number): Inquiry {
  const set = new Set(ids)
  let index: number | undefined
  if (at !== undefined) {
    const cell = cellOf(d, q, row).filter((id) => !set.has(id))
    const list = d.columns[q].filter((id) => !set.has(id))
    index = at < cell.length ? list.indexOf(cell[at]) : cell.length ? list.indexOf(cell.at(-1)!) + 1 : list.length
  }
  let next = moveCards(d, ids, q, index)
  for (const id of ids) {
    const rows = rowsFor(d, d.cards[id])
    const rest = from && rows.includes(from) ? rows.filter((r) => r !== from) : rows.length > 1 ? rows : []
    next = withRows(next, id, row === null ? rest : [...new Set([...rest, row])])
  }
  return next
}

export function toggleRow(d: Inquiry, ids: string[], row: string): Inquiry {
  const on = ids.every((id) => rowsFor(d, d.cards[id]).includes(row))
  let next = d
  for (const id of ids) {
    const rows = rowsFor(d, d.cards[id])
    next = withRows(next, id, on ? rows.filter((r) => r !== row) : [...new Set([...rows, row])])
  }
  return next
}

/** まだ材料のない、行のid */
export const gaps = (d: Inquiry, q: string) => rowsOf(d).filter((r) => !cellOf(d, q, r.id).length)

// キー --------------------------------------------------------------------

/** 2つの行に出る材料は、上の行の1枚でキー操作を受ける。 */
export const lineOf = (d: Inquiry, id: string) => rowsOf(d).find((r) => rowsFor(d, d.cards[id]).includes(r.id))?.id ?? null
const mine = (d: Inquiry, q: string, row: string | null) => cellOf(d, q, row).filter((id) => lineOf(d, id) === row)

/** マスの名前。材料のidには空白が入らないので、材料と見分けられる。 */
export const cellKey = (q: string, row: string | null) => `${q} ${row ?? ''}`
export const isCell = (key?: string | null) => !!key?.includes(' ')
const readCell = (key: string): [string, string | null] => { const [q, row] = key.split(' '); return [q, row || null] }

/** 矢印の行き先。材料があれば材料を、なければ空いたマスを返す。見えている順に、1マスずつ動く。 */
export function tableNear(d: Inquiry, at: string | null, dir: Dir): string | undefined {
  const lines = linesOf(d)
  const qs = d.questions.map((q) => q.id)
  const inbox = d.columns[INBOX]
  const enter = (q: string, row: string | null, i = 0) => mine(d, q, row).at(i) ?? cellKey(q, row)
  if (!at || (!isCell(at) && !d.cards[at])) return qs.length && lines.length ? enter(qs[0], lines[0]) : inbox[0]
  const [q, row] = isCell(at) ? readCell(at) : [columnOf(d, at)!, lineOf(d, at)]
  if (q === INBOX) {
    const i = inbox.indexOf(at)
    if (dir === 'left' || dir === 'right') return inbox[i + (dir === 'left' ? -1 : 1)]
    return dir === 'up' && qs.length && lines.length ? enter(qs[0], lines.at(-1)!, -1) : undefined
  }
  const cell = mine(d, q, row)
  const i = cell.indexOf(at)
  const step = dir === 'up' || dir === 'left' ? -1 : 1
  if (dir === 'up' || dir === 'down') {
    if (i >= 0 && cell[i + step]) return cell[i + step]
    const to = lines.indexOf(row) + step
    if (to >= 0 && to < lines.length) return enter(q, lines[to], step > 0 ? 0 : -1)
    return step > 0 ? inbox[0] : undefined
  }
  const to = qs[qs.indexOf(q) + step]
  if (!to) return undefined
  const next = mine(d, to, row)
  return next[Math.min(Math.max(i, 0), next.length - 1)] ?? cellKey(to, row)
}

/** HomeとEndで行の端へ、⌘を足すと表の端へ飛ぶ。 */
export function tableEdge(d: Inquiry, at: string | null, end: boolean, whole: boolean): string | undefined {
  const lines = linesOf(d)
  const q = (end ? d.questions.at(-1) : d.questions[0])?.id
  if (!q || !lines.length) return undefined
  const here = !at || columnOf(d, at) === INBOX ? undefined : isCell(at) ? readCell(at)[1] : lineOf(d, at)
  const row = whole || here === undefined ? (end ? lines.at(-1)! : lines[0]) : here
  return mine(d, q, row).at(end && whole ? -1 : 0) ?? cellKey(q, row)
}

/** Tabの行き先。行の終わりでは次の行へ進み、表の終わりでは何も返さない。 */
export function tableTab(d: Inquiry, key: string, back: boolean): string | undefined {
  const [q, row] = readCell(key)
  const all = linesOf(d).flatMap((r) => d.questions.map((x) => cellKey(x.id, r)))
  return all[all.indexOf(cellKey(q, row)) + (back ? -1 : 1)]
}
/** そのマスで、書くか、中の材料へ移るかを決める。 */
export const cellAt = (d: Inquiry, key: string) => { const [q, row] = readCell(key); return { q, row, card: mine(d, q, row)[0], empty: !cellOf(d, q, row).length } }

/** 上下はマスの中か隣の行へ、左右は隣の小さな問いへ動かす。 */
export function tableShift(d: Inquiry, id: string, dir: Dir): Inquiry {
  const lines = [...rowsOf(d).map((r) => r.id), null] as (string | null)[]
  const qs = d.questions.map((q) => q.id)
  const q = columnOf(d, id)
  if (!q) return d
  if (q === INBOX) {
    const i = d.columns[INBOX].indexOf(id)
    if (dir === 'up') return qs.length ? guess(moveCards(d, [id], qs[0]), [id]) : d
    if (dir === 'left' && i > 0) return moveCards(d, [id], INBOX, i - 1)
    return dir === 'right' && i < d.columns[INBOX].length - 1 ? moveCards(d, [id], INBOX, i + 1) : d
  }
  const row = lineOf(d, id)
  if (dir === 'left' || dir === 'right') {
    const to = qs[qs.indexOf(q) + (dir === 'left' ? -1 : 1)]
    return to ? moveCards(d, [id], to) : d
  }
  const step = dir === 'up' ? -1 : 1
  const cell = cellOf(d, q, row)
  const i = cell.indexOf(id) + step
  if (i >= 0 && i < cell.length) return putIn(d, [id], q, row, row, i)
  const to = lines.indexOf(row) + step
  if (to >= 0 && to < lines.length) return putIn(d, [id], q, lines[to], row, step > 0 ? 0 : undefined)
  return step > 0 ? moveCards(d, [id], INBOX, 0) : d
}

// 記事の範囲 ---------------------------------------------------------------

/** 範囲を決めた記事では、使う材料だけを並べる。どの行にも付いていない材料と未整理は、いつも見せる。 */
export function inScope(d: Inquiry, id: string): boolean {
  const s = d.plan?.scope
  if (!s || s.all) return true
  if (s.rows) { const rows = rowsFor(d, d.cards[id]); return !rows.length || rows.some((r) => s.rows!.includes(r)) }
  const q = columnOf(d, id)
  return !s.qs || q === INBOX || s.qs.includes(q ?? '')
}
export const beyond = (d: Inquiry) => Object.keys(d.cards).filter((id) => !inScope(d, id)).length

export function scopeName(d: Inquiry, s?: Scope): string {
  if (s?.rows) return rowsOf(d).filter((r) => s.rows!.includes(r.id)).map((r) => r.text).join('と')
  if (s?.qs) return d.questions.filter((q) => s.qs!.includes(q.id)).map((q) => q.text).join('と')
  return ''
}

/** 記事の題名の下書き。問いを選んだ記事は、比べる記事だと分かるようにする。 */
export function scopeTitle(d: Inquiry, s?: Scope): string {
  const name = scopeName(d, s)
  return s?.qs && name && !/[?？か]$/.test(name) ? `${name}で比べる` : name
}

/** 行を選んだ記事は小さな問いごとに、問いを選んだ記事は行ごとに、章を並べる。材料のない所は章にしない。 */
export function planFromTable(d: Inquiry, scope: Scope): Inquiry {
  const used = new Set<string>()
  const chapter = (title: string, ids: string[], more: { conclusion?: string; from?: string } = {}) => ({ id: uid(), title, cards: ids.filter((id) => !used.has(id) && used.add(id)), conclusion: '', ...more })
  const chapters = scope.qs
    ? d.questions.filter((q) => scope.qs!.includes(q.id)).flatMap((q) => rowsOf(d).map((r) => chapter(scope.qs!.length > 1 ? `${r.text}：${q.text}` : r.text, cellOf(d, q.id, r.id))))
    : d.questions.map((q) => chapter(q.text, (d.columns[q.id] ?? []).filter((id) => rowsFor(d, d.cards[id]).some((r) => scope.rows?.includes(r)))))
  return { ...d, plan: { chapters: chapters.filter((c) => c.cards.length), scope } }
}

export const tagCard = (d: Inquiry, id: string) => (isTable(d) && rowNames(d, d.cards[id]).length ? `〈${rowNames(d, d.cards[id]).join('、')}〉` : '')
