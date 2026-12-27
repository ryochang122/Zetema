import { useSyncExternalStore } from 'react'
import type { Summary } from '../shared/types'
import { api } from './api'
import { loadShelf } from './shelf'
import { closeInquiry, fail, get, save, toast } from './state'

/** 問いの一覧、しまった問い、ゴミ箱の状態。 */

interface Desks {
  list: Summary[] | null
  trash: Summary[]
  /** 選んでいる間だけ、選んだid */
  picked: Set<string> | null
  /** 消してよいか尋ねている問い */
  asking: Summary | null
}
let state: Desks = { list: null, trash: [], picked: null, asking: null }
const subs = new Set<() => void>()
export const desks = () => state
export function setDesks(patch: Partial<Desks>) {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}
const sub = (f: () => void) => (subs.add(f), () => void subs.delete(f))
export const useDesks = <T,>(pick: (s: Desks) => T): T => useSyncExternalStore(sub, () => pick(state))

const DAY = 86400_000
/** これより長く触っていない問いは、しまうよう勧める。 */
export const STALE = 60 * DAY
/** これより長く触っていない問いは、一覧の下にまとめる。 */
export const QUIET = 14 * DAY
export const older = (x: Summary, than: number) => Date.now() - Date.parse(x.updatedAt) > than

export async function loadDesks() {
  try {
    const [list, trash] = await Promise.all([api.list(), api.trashed()])
    setDesks({ list, trash })
  } catch (e) {
    // もう何かを知らせている時は、そちらを残す。
    if (!get().toast) fail(e)
  }
}
/** 一覧から行がなくなった後も、隣の行からキーで続けられるようにする。 */
function near(gone: string[]) {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-desk]')].map((el) => el.dataset.desk!)
  const i = rows.findIndex((x) => gone.includes(x))
  const to = i < 0 ? undefined : (rows.slice(i).find((x) => !gone.includes(x)) ?? rows.slice(0, i).reverse().find((x) => !gone.includes(x)))
  return () => void setTimeout(() => {
    const now = document.activeElement
    if (to && (!now || now === document.body)) document.querySelector<HTMLElement>(`[data-desk="${to}"] > [data-go]`)?.focus({ preventScroll: true })
  }, 60)
}
const names = (ids: string[]) => {
  const all = [...(state.list ?? []), ...state.trash]
  const one = all.find((x) => x.id === ids[0])
  return ids.length > 1 ? `${ids.length}件` : `「${one?.title ?? '問い'}」`
}

/** しまう、または一覧に戻す。中身も更新日も変えない。 */
export async function archive(ids: string[], on = true, say = true) {
  if (!ids.length) return
  const back = near(ids)
  try {
    const at = new Date().toISOString()
    await api.shelf(Object.fromEntries(ids.map((id) => [id, { archivedAt: on ? at : null }])))
    const has = state.list?.some((x) => ids.includes(x.id) && x.article)
    setDesks({ picked: null, list: state.list?.map((x) => (ids.includes(x.id) ? { ...x, archivedAt: on ? at : undefined } : x)) ?? null })
    back()
    if (say) toast(on ? `${names(ids)}をしまいました${has ? '。記事は「記事」にそのまま残ります' : ''}` : `${names(ids)}を一覧に戻しました`, { undo: () => void archive(ids, !on, false) })
  } catch (e) {
    fail(e)
  }
}

export async function askDelete(id: string) {
  if (!state.list?.some((x) => x.id === id) || get().doc) await loadDesks()
  setDesks({ asking: state.list?.find((x) => x.id === id) ?? null })
}

export async function toTrash(x: Summary) {
  const back = near([x.id])
  try {
    if (get().doc?.id === x.id) {
      await save()
      await closeInquiry(get().home)
      location.hash = get().home === 'inquiries' ? '' : get().home
    }
    await api.trash(x.id)
    setDesks({ asking: null, picked: null })
    await reload()
    back()
    toast(`「${x.title}」をゴミ箱に移しました`, { undo: () => void restore([x.id]) })
  } catch (e) {
    fail(e)
  }
}

export async function restore(ids: string[]) {
  const said = names(ids)
  const kept = state.trash.some((x) => ids.includes(x.id) && x.archivedAt)
  const done: string[] = []
  const back = near(ids)
  try {
    for (const id of ids) {
      await api.restore(id)
      done.push(id)
    }
    toast(`${said}を${kept ? '「しまった問い」' : '問いの一覧'}に戻しました`, ids.length === 1 ? { act: { label: '開く', run: () => (location.hash = ids[0]) } } : {})
  } catch (e) {
    fail(e)
  }
  if (done.length) setDesks({ picked: null })
  await reload()
  back()
}
const reload = () => Promise.all([loadDesks(), loadShelf()])
