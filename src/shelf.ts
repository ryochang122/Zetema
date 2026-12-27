import { useMemo, useSyncExternalStore } from 'react'
import type { Article, Due, FileChange, Reply, Seg, ShelfItem, ShelfPatch } from '../shared/types'
import { api } from './api'
import { patchArticle } from './article'
import { uid } from './model'
import { artId } from './slots'
import { addMonth, type Reason, type Sort } from './review'
import { index, type Indexed } from './search'
import { commit, fail, get, onLeave, toast, undo, useS } from './state'

/** 記事の一覧、検索、見直す理由の状態。記事の中身とは別に持つ。 */

export interface Asked { q: string; busy: boolean; reply?: Reply; error?: string }
interface ShelfState {
  items: ShelfItem[] | null
  segs: Indexed[] | null
  files: Record<string, FileChange[]>
  q: string
  asked: Asked | null
  theming: boolean
  sort: Sort | null
}
const KEY = 'shelf-sort'
const kept = () => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'theme' || v === 'new' || v === 'often' ? v : null
  } catch {
    return null
  }
}
let state: ShelfState = { items: null, segs: null, files: {}, q: '', asked: null, theming: false, sort: kept() }
const subs = new Set<() => void>()
export const shelf = () => state
export function setShelf(patch: Partial<ShelfState>) {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}
const sub = (f: () => void) => {
  subs.add(f)
  return () => subs.delete(f)
}
export const useShelf = <T,>(pick: (s: ShelfState) => T): T => useSyncExternalStore(sub, () => pick(state))
export const setSort = (sort: Sort) => {
  setShelf({ sort })
  try {
    localStorage.setItem(KEY, sort)
  } catch {
    // 覚えられなくても、今の画面では使える。
  }
}
/** 選んでいなければ、テーマがある時だけテーマ別にする。 */
export const useSort = (): Sort => useShelf((s) => s.sort ?? (s.items?.some((x) => x.theme?.name) ? 'theme' : 'new'))

/** 一覧を先に出し、検索に使う本文と、ファイルの変化は後から足す。 */
export async function loadShelf(text = true) {
  try {
    setShelf({ items: await api.articles() })
  } catch (e) {
    return void (get().toast || fail(e))
  }
  const local = state.items!.some((x) => x.local)
  await Promise.all([
    text && api.articleText().then((s: Seg[]) => setShelf({ segs: index(s) }), fail),
    // ファイルを読めなくても、一覧は使える。
    local && api.articleFiles().then((files) => setShelf({ files }), console.error),
  ])
}

/** 先に画面を変え、保存できなければ読み直す。 */
async function patch(id: string, p: ShelfPatch) {
  setShelf({
    items: state.items?.map((x) => {
      if (x.id !== id) return x
      const snooze = p.snooze ? Object.fromEntries(Object.entries({ ...x.snooze, ...p.snooze }).filter((e): e is [string, string] => e[1] !== null)) : x.snooze
      return { ...x, ...(p.dues && { dues: p.dues }), ...(p.theme !== undefined && { theme: p.theme ?? undefined }), snooze }
    }) ?? null,
  })
  try {
    await api.shelf({ [id]: p })
  } catch (e) {
    fail(e)
    void loadShelf(false)
  }
}

// テーマ --------------------------------------------------------------------

export function setTheme(x: ShelfItem, name: string) {
  const was = x.theme ?? null
  void patch(x.id, { theme: { name, by: 'me' } })
  toast(name ? `テーマを「${name}」にしました` : 'テーマを外しました', { undo: () => void patch(x.id, { theme: was }) })
}

let theming: AbortController | null = null
export async function askThemes() {
  if (theming) return
  const ctl = (theming = new AbortController())
  setShelf({ theming: true })
  try {
    const got = await api.themes(ctl.signal)
    if (ctl.signal.aborted) return
    const ids = Object.keys(got).filter((id) => got[id].theme?.by === 'ai' && !state.items?.find((x) => x.id === id)?.theme)
    setShelf({ items: state.items?.map((x) => (got[x.id] ? { ...x, theme: got[x.id].theme } : x)) ?? null })
    setSort('theme')
    toast(`${ids.length}本にテーマを付けました。それぞれのメニューから変えられます`, {
      undo: () => {
        setShelf({ items: state.items?.map((x) => (ids.includes(x.id) ? { ...x, theme: undefined } : x)) ?? null })
        void api.shelf(Object.fromEntries(ids.map((id) => [id, { theme: null }]))).catch(fail)
      },
    })
  } catch (e) {
    if (!ctl.signal.aborted) fail(e)
  } finally {
    if (theming === ctl) theming = null
    setShelf({ theming: false })
  }
}
export function stopThemes() {
  theming?.abort()
  theming = null
  setShelf({ theming: false })
}

// 見直す --------------------------------------------------------------------

export function snooze(x: ShelfItem, r: Reason, forever: boolean) {
  const was = x.snooze?.[r.key] ?? null
  const until = addMonth(new Date())
  void patch(x.id, { snooze: { [r.key]: forever ? 'never' : until.toISOString() } })
  toast(forever ? 'この理由では、もう知らせません' : `${until.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' })}にまた知らせます`, { undo: () => void patch(x.id, { snooze: { [r.key]: was } }) })
}
export function addDue(x: ShelfItem, due: Omit<Due, 'id' | 'createdAt'>) {
  void patch(x.id, { dues: [...(x.dues ?? []), { ...due, id: uid(), createdAt: new Date().toISOString() }] })
}
export function dropDue(x: ShelfItem, id: string) {
  const was = x.dues ?? []
  void patch(x.id, { dues: was.filter((d) => d.id !== id) })
  toast('見直す時期を外しました', { undo: () => void patch(x.id, { dues: was }) })
}

/** 中身が今も正しいと確かめた日を残す。出ていたファイルの変化も、見たことにする。 */
export function stillTrue() {
  const doc = get().doc!
  const seen = (state.files[artId(doc)] ?? []).map((f) => f.key)
  commit(patchArticle(doc, { checkedAt: new Date().toISOString(), seen: seen.length ? seen : undefined }))
  toast('確かめた日を今日にしました', { undo })
}

/** 一覧の要約に、開いている記事の今の値を重ねる。保存と読み直しを待たずに、理由と日付を合わせるため。 */
export function useItem(id: string): ShelfItem | undefined {
  const item = useShelf((s) => s.items?.find((x) => x.id === id))
  const a = useS((s) => (s.doc && artId(s.doc) === id ? s.doc.article : undefined))
  return useMemo(() => (item && a ? { ...item, ...live(a) } : item), [item, a])
}
const live = (a: Article) => ({ checkedAt: a.checkedAt, seen: a.seen, answer: a.answer, todos: a.todos.filter((t) => !t.done).map((t) => t.text) })
onLeave.add((d) => {
  if (d.article) setShelf({ items: state.items?.map((x) => (x.id === artId(d) ? { ...x, ...live(d.article!), title: d.article!.title.trim() || d.title, updatedAt: d.updatedAt } : x)) ?? null })
})

// 聞く ---------------------------------------------------------------------

let asking: AbortController | null = null
export async function askShelf(q = state.q.trim()) {
  if (!q) return
  asking?.abort()
  const ctl = (asking = new AbortController())
  setShelf({ asked: { q, busy: true } })
  try {
    const reply = await api.askArticles(q, ctl.signal)
    if (!ctl.signal.aborted) setShelf({ asked: { q, busy: false, reply } })
  } catch (e) {
    if (!ctl.signal.aborted) setShelf({ asked: { q, busy: false, error: e instanceof Error ? e.message : 'AIに聞けませんでした' } })
  } finally {
    if (asking === ctl) asking = null
  }
}
export function stopShelf() {
  asking?.abort()
  asking = null
  setShelf({ asked: null })
}
export function clearShelf() {
  stopShelf()
  setShelf({ q: '' })
}
