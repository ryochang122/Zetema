import type { Due, FileChange, ShelfItem } from '../shared/types'

/** 見直すとよい理由の判定。日付は、このパソコンの暦で比べる。 */

/** 同じ印のものを、出てきた順にまとめる。 */
function group<T>(list: T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const x of list) out.get(key(x))?.push(x) ?? out.set(key(x), [x])
  return out
}
const pad = (n: number) => String(n).padStart(2, '0')
export const localDay = (d: Date | string) => {
  const x = new Date(d)
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}
/** 月末で日がない時は、その月の最後の日にする。 */
export function addMonth(from: Date, n = 1): Date {
  const d = new Date(from)
  d.setDate(1)
  d.setMonth(d.getMonth() + n)
  d.setDate(Math.min(from.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return d
}

/** 一番最近に来た時期の初日。まだ来ていなければundefined */
export function cameOn(due: Due, now: Date): string | undefined {
  const today = localDay(now)
  if (due.date) return due.date <= today ? due.date : undefined
  if (!due.month) return undefined
  const y = now.getFullYear()
  const at = `${y}-${pad(due.month)}-01`
  return at <= today ? at : `${y - 1}-${pad(due.month)}-01`
}
/** 時期が来ていて、その後にまだ確かめていない。決める前の時期は数えない。 */
export function isDue(due: Due, checkedAt: string, now: Date): boolean {
  const at = cameOn(due, now)
  return !!at && localDay(checkedAt) < at && localDay(due.createdAt) <= at
}
export const dueName = (d: Pick<Due, 'month' | 'date'>) => (d.month ? `毎年${d.month}月` : d.date ? new Date(`${d.date}T00:00:00`).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' }) : '')

export interface Reason {
  key: string
  type: 'due' | 'file' | 'todo'
  text: string
  changes?: FileChange[]
}

const SAY: Record<FileChange['state'], (f: string) => string> = {
  changed: (f) => `根拠にした「${f}」の、切り出した箇所が書き換わりました`,
  gone: (f) => `根拠にした「${f}」が見つかりません。移動したか、消された可能性があります`,
  unreadable: (f) => `根拠にした「${f}」を読めなくなりました`,
}

/** その記事の、今の理由。延ばしたもの、止めたものは除く。 */
export function reasonsOf(x: ShelfItem, files: FileChange[], now: Date): Reason[] {
  const out: Reason[] = []
  for (const d of x.dues ?? []) if (isDue(d, x.checkedAt, now)) out.push({ key: `due:${d.id}`, type: 'due', text: `${d.month ? `${d.month}月` : dueName(d)}になりました。${d.text}` })
  const news = files.filter((f) => !x.seen?.includes(f.key))
  // 同じファイルの複数の箇所は、一つの知らせにまとめる。
  for (const [file, list] of group(news, (f) => `${f.state}\n${f.file}`)) {
    out.push({ key: `file:${list.map((f) => f.key).sort().join('+')}`, type: 'file', text: SAY[list[0].state](file.split('\n')[1]), changes: list })
  }
  if (x.todos.length) {
    out.push({ key: `todo:${[...x.todos].sort().join('\n')}`, type: 'todo', text: x.todos.length > 1 ? `確かめることが${x.todos.length}件残っています。「${x.todos[0]}」ほか` : `確かめることが残っています。「${x.todos[0]}」` })
  }
  return out.filter((r) => { const s = x.snooze?.[r.key]; return !s || (s !== 'never' && Date.parse(s) <= now.getTime()) })
}

const FIRST: Reason['type'][] = ['due', 'file', 'todo']
/** 一覧に出すもの。一つの記事からは一番大事な理由だけを、全部で3件まで。 */
export const toReview = (items: ShelfItem[], files: Record<string, FileChange[]>, now: Date, max = 3) =>
  items.flatMap((x) => { const [r] = reasonsOf(x, files[x.id] ?? [], now); return r ? [{ item: x, reason: r }] : [] })
    .sort((a, b) => FIRST.indexOf(a.reason.type) - FIRST.indexOf(b.reason.type) || a.item.checkedAt.localeCompare(b.item.checkedAt)).slice(0, max)

/** 同じ資料を使っているか、テーマが同じ記事。資料が重なるものを先にする。 */
export function related(x: ShelfItem, items: ShelfItem[], max = 3): { item: ShelfItem; why: string }[] {
  const mine = new Set(x.sources.map((s) => s.key))
  return items.flatMap((item) => {
    if (item.id === x.id) return []
    const same = item.sources.filter((s) => mine.has(s.key))
    if (same.length) return [{ item, n: 10 + same.length, why: `同じ資料「${same[0].title}」${same.length > 1 ? `ほか${same.length - 1}件` : ''}を使っています` }]
    const theme = x.theme?.name && x.theme.name === item.theme?.name
    return theme ? [{ item, n: 1, why: `テーマが同じ「${x.theme!.name}」です` }] : []
  }).sort((a, b) => b.n - a.n || b.item.checkedAt.localeCompare(a.item.checkedAt)).slice(0, max)
}

export type Sort = 'theme' | 'new' | 'often'
export function sorted(items: ShelfItem[], sort: Sort): ShelfItem[] {
  const fresh = (a: ShelfItem, b: ShelfItem) => b.checkedAt.localeCompare(a.checkedAt) || b.updatedAt.localeCompare(a.updatedAt)
  return [...items].sort(sort === 'often' ? (a, b) => (b.reads ?? 0) - (a.reads ?? 0) || (b.readAt ?? '').localeCompare(a.readAt ?? '') || fresh(a, b) : fresh)
}
/** テーマのないものは最後。 */
export function byTheme(items: ShelfItem[]): [string, ShelfItem[]][] {
  return [...group(sorted(items, 'new'), (x) => x.theme?.name ?? '')].sort((a, b) => Number(!a[0]) - Number(!b[0]))
}
