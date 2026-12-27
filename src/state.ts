import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { INBOX, type Advice, type Card, type Dest, type Check, type Feature, type Inquiry, type LeadMark, type Message, type Mode, type Outline, type Picks, type PlanAsk, type Resource, type Source, type Talk } from '../shared/types'
import { api, ApiError } from './api'
import { citedBy, putBack, track } from './bin'
import { artId, dropSlot, newSlotId, openSlot, slotName, slotsOf, splitId } from './slots'
import { addGrid, cellAt, guess, isCell, isTable, readGrid, rowNames, rowsFor, tableTab } from './tabledesk'
import * as flip from './flip'
import { merge } from './merge'
import { boardOf, borrow, cardsOn, giveBack, guestsOf, linksOn } from './links'
import { gistOf, type Leaf, loosened, opensFor, pathTo, restKey, seenColumns } from './gist'
import { addChecks, assign, questionOf } from './checks'
import { keyOf, type Lead, leadFor, leadsOf } from './leads'
import * as m from './model'
import { focusOf } from './next'
import { currentTalk, messagesOf, modeFor, modeOf, NEW, OLD, patchTalk, talksOf, usesWeb, type Way } from './talks'

export interface ReaderAt {
  id: string
  file?: string
  /** 開いた時に示す箇所 */
  at?: { quote?: string; page?: number; block?: number; line?: number }
  /** 開いてすぐに見せる、材料の候補 */
  show?: 'picks'
  nonce: number
}

export interface Toast {
  id: number
  text: string
  undo?: () => void
  /** 取り消すの代わりに出す、次の一手 */
  act?: { label: string; run: () => void }
  tone?: 'error'
}

/** readは記事を読む表示、outは書き出す画面。上のタブには出さない。 */
export type View = 'desk' | 'plan' | 'article' | 'read' | 'out'
export type Tab = 'inquiries' | 'archive' | 'trash' | 'articles' | 'guide'
export const TAB_NAME: Record<Tab, string> = { inquiries: '問いの一覧', archive: 'しまった問い', trash: 'ゴミ箱', articles: '記事の一覧', guide: '使い方' }
export const tabHash = (t: Tab) => (t === 'inquiries' ? '' : t)
export const VIEWS: View[] = ['desk', 'plan', 'article']
export const VIEW_NAME: Record<View, string> = { desk: '広げる', plan: '組み立てる', article: '記事', read: '読む', out: '書き出す' }

export interface State {
  doc: Inquiry | null
  /** 最初の画面で見ている方 */
  home: Tab
  /** 一覧とつなげて動かす記事 */
  hero: string | null
  /** 最後に開いていた問い。一覧に戻った時に、そこから続ける。 */
  last: string | null
  /** 読む画面で、開いた時に示す箇所 */
  jump: { part: string; nonce: number } | null
  /** 広げる(desk)、組み立てる(plan)、記事(article)、読む(read)、書き出す(out) */
  view: View
  /** 書き出す先と、書き出す画面を開く前にいた画面 */
  dest: Dest
  from: 'article' | 'read'
  /** AIに頼んで待っているもの。筋はoutlines、指摘はnotes、結論の案は章のid、清書はw:章のid、ブロックはp:ブロックのid */
  waiting: string[]
  planErrors: Record<string, string>
  /** 順番を待っている、清書する章 */
  queued: string[]
  loading: boolean
  selected: string[]
  focus: string | null
  editing: string | null
  editingQuestion: string | null
  reader: ReaderAt | null
  panel: 'palette' | 'help' | 'add' | 'bin' | 'review' | null
  /** goneは、別の画面でゴミ箱に移された時 */
  saving: 'saved' | 'saving' | 'error' | 'gone'
  toast: Toast | null
  busy: string[]
  streaming: { talk: string; text: string; status: string } | null
  /** 選んでいる頼み方 */
  mode: Way
  /** 机と、小さな問いの板ごとの、開いている会話。空の文字は新しい会話 */
  talks: Record<string, string>
  canUndo: boolean
  canRedo: boolean
  /** 材料をつかんでいる間だけの並び */
  cols: Record<string, string[]> | null
  dragging: string[]
  clip: Clip | null
  clipKind: 'fact' | 'view'
  /** 記事で選んでいるブロック */
  part: string | null
  /** 押した根拠の材料 */
  cite: string | null
  /** 種類を選んで足す一覧を出しているブロック */
  slash: string | null
  /** 見比べている前の版 */
  peek: { id: string; at: number } | null
  /** 広げる画面で開いている、小さな問いの板 */
  board: string | null
  /** 板で選んでいる線 */
  lines: string[]
  /** 一言を書いている線 */
  labeling: string | null
  /** キーかボタンでつなごうとしている、線の始まり */
  linking: string[] | null
  /** 根拠をたどって見せている考察 */
  trace: string | null
  /** 板の横からのぞいている、ほかの問い（未整理も含む） */
  beside: string | null
  /** 列で開いている考察と「まだ使っていない材料」 */
  opened: string[]
  /** 考察でまとめずに、材料をすべて並べる列 */
  flats: string[]
  /** 板の右の欄に、AIとの会話の代わりに章の流れを出している */
  flow: boolean
  /** 記事の代わりに見せているもの。draftは書き直した案、数は前の記事 */
  look: 'draft' | number | null
  /** 左の欄に出しているもの */
  rail: 'resources' | 'leads'
  /** 手がかりを絞っている問い */
  leadsOf: string | null
  /** AIと、どの問いについて話すか。板では、その板の問いになる。 */
  about: string | null
  /** 今、材料を探している確かめること。切り出す時の一番目の行き先になる。 */
  aim: { q: string; check: string } | null
  /** 開いている、確かめること */
  openCheck: string | null
  /** 練習用の机で、いま案内している機能 */
  coach: Feature | null
}

/** 板の中で途中になっている操作。画面を移る時と、選び直す時に片付ける。 */
export const CALM = { lines: [] as string[], labeling: null, linking: null, trace: null }
const NO_PART = { part: null, cite: null, slash: null, peek: null }

/** 資料の中で選んでいる箇所 */
export interface Clip {
  text: string
  rect: DOMRect
  source: Source
  who?: string
  /** textはAIの訳。原文はsource.quote */
  ja?: true
  /** 読み取った所の、元の画像 */
  image?: string
}

const savedMode = (): Way => {
  try { return modeOf(localStorage.getItem('chat-way') as Mode)?.id ?? 'auto' } catch { return 'auto' }
}

/** 今考えている問い。日が空いても続きから始められるよう、机ごとに覚える。空の文字は「机の全体」。 */
const ABOUT = 'about:'
const savedAbout = (d: Inquiry) => {
  try {
    const id = localStorage.getItem(ABOUT + d.id)
    if (id === '' || d.questions.some((q) => q.id === id)) return id || null
  } catch { /* 覚えていなくても、続きの問いは机から分かる。 */ }
  return focusOf(d)?.id ?? null
}

let state: State = {
  home: 'inquiries', hero: null, last: null, jump: null, doc: null, view: 'desk', dest: 'html', from: 'article', waiting: [], planErrors: {}, queued: [], loading: false, selected: [], focus: null, editing: null, editingQuestion: null, reader: null, panel: null,
  saving: 'saved', toast: null, busy: [], streaming: null, mode: savedMode(), talks: {},
  canUndo: false, canRedo: false, cols: null, dragging: [], clip: null, clipKind: 'view', part: null, cite: null, slash: null, peek: null, look: null,
  board: null, beside: null, flow: false, opened: [], flats: [], rail: 'resources', leadsOf: null, about: null, aim: null, coach: null, openCheck: null, ...CALM,
}
const subs = new Set<() => void>()

export const get = () => state
export function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  if ('about' in patch && state.doc) try { localStorage.setItem(ABOUT + state.doc.id, state.about ?? '') } catch { /* 覚えられなくても、今は使える */ }
  subs.forEach((f) => f())
}
export function useS<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => pick(state),
  )
}

// 取り消し -------------------------------------------------------------

type Shape = Pick<Inquiry, 'title' | 'premises' | 'questions' | 'columns' | 'cards' | 'links' | 'boards' | 'resources' | 'plan' | 'article' | 'outs' | 'removed' | 'leads' | 'big' | 'scout' | 'layout' | 'rows' | 'slot' | 'others'>
const shape = (d: Inquiry): Shape => ({
  title: d.title, premises: d.premises, questions: d.questions, columns: d.columns, cards: d.cards, links: d.links, boards: d.boards, resources: d.resources, plan: d.plan, article: d.article, outs: d.outs, removed: d.removed, leads: d.leads, big: d.big, scout: d.scout, layout: d.layout, rows: d.rows, slot: d.slot, others: d.others,
})
let past: Shape[] = []
let future: Shape[] = []

/** focusは、材料のidか、組み立てる画面の結論の欄 */
const exists = (doc: Inquiry, key: string | null) => {
  const chapter = m.chapterOfKey(key)
  return chapter ? !!doc.plan?.chapters.some((c) => c.id === chapter) : !!key && !!doc.cards[key]
}

/** 消えた問いの板は閉じ、消えた線は選択から外す。 */
function onBoard(doc: Inquiry, extra: Partial<State>): Partial<State> {
  const board = extra.board !== undefined ? extra.board : state.board
  if (!board) return {}
  if (!doc.questions.some((q) => q.id === board)) return { board: null, beside: null, flow: false, ...CALM }
  const has = (id?: string | null) => !!doc.links?.some((l) => l.id === id)
  const labeling = extra.labeling !== undefined ? extra.labeling : state.labeling
  const trace = extra.trace !== undefined ? extra.trace : state.trace
  return { lines: (extra.lines ?? state.lines).filter(has), labeling: has(labeling) ? labeling : null, trace: trace && doc.cards[trace] ? trace : null }
}

function show(doc: Inquiry, extra: Partial<State> = {}) {
  group = { key: '', from: 0, at: 0 }
  flip.capture()
  const selected = (extra.selected ?? state.selected).filter((id) => doc.cards[id])
  const focus = extra.focus !== undefined ? extra.focus : state.focus
  const opened = state.doc && !extra.opened ? [...new Set([...state.opened, ...opensFor(state.doc, doc)])] : state.opened
  flushSync(() => set({ opened, ...extra, ...onBoard(doc, extra), canUndo: past.length > 0, canRedo: future.length > 0, doc, selected, focus: exists(doc, focus) ? focus : null }))
  flip.play()
  scheduleSave()
}

/** 机を変える操作は必ずここを通す。取り消し、動き、保存がまとめて付く。 */
export function commit(next: Inquiry, extra: Partial<State> = {}) {
  const doc = state.doc
  if (!doc || next === doc) {
    if (Object.keys(extra).length) set(extra)
    return
  }
  past = [...past.slice(-199), shape(doc)]
  future = []
  show(track(doc, next), extra)
}

/** 書いている文を、ひとまとまりで取り消せるようにするための、今のまとまり */
let group = { key: '', from: 0, at: 0 }

/**
 * 文を書く時に使う。keyが同じで間が空いていない間は、一回の取り消しで戻るまとまりにする。
 * 書いている最中に周りが揺れないよう、並びの動きは付けない。
 */
export function write(next: Inquiry, key = '', extra: Partial<State> = {}) {
  const doc = state.doc
  if (!doc || next === doc) {
    if (Object.keys(extra).length) flushSync(() => set(extra))
    return
  }
  const now = performance.now()
  const more = key && key === group.key && past.length && now - group.at < 1200 && now - group.from < 8000
  if (!more) past = [...past.slice(-199), shape(doc)]
  group = { key, at: now, from: more ? group.from : now }
  future = []
  flushSync(() => set({ ...extra, doc: track(doc, next), canUndo: true, canRedo: false }))
  scheduleSave()
}

/** 取り消した所が見えるように、変わった方の画面へ移る。 */
function where(now: Inquiry, to: Shape): Partial<State> {
  if ((now.slot ?? '') !== (to.slot ?? '')) return { ...NO_PART, look: null, ...(state.view === 'read' || state.view === 'out' ? { view: 'article' as const } : {}) }
  if (now.layout !== to.layout || now.rows !== to.rows) return { view: 'desk', board: null }
  if (now.outs !== to.outs && now.article === to.article) {
    const dest = (['html', 'md', 'note', 'x'] as const).find((k) => now.outs?.[k] !== to.outs?.[k])
    return { view: 'out', ...(dest && { dest }) }
  }
  const board = boardChanged(now, to)
  if (board && now.article === to.article && now.plan === to.plan && (state.view !== 'desk' || state.board !== board)) return { view: 'desk', board, ...CALM, selected: [] }
  const desk = now.questions !== to.questions || now.columns !== to.columns || now.cards !== to.cards
  if (now.article !== to.article && now.plan === to.plan && !desk) return { view: state.view === 'read' ? 'read' : 'article', ...at(now, to) }
  if (now.questions !== to.questions && now.plan === to.plan) return { view: 'desk' }
  if (now.plan !== to.plan && now.questions === to.questions && now.columns === to.columns) return { view: 'plan' }
  return {}
}

/** 線や置き場所が変わった板。今の板が変わっていれば、それを優先する。 */
function boardChanged(now: Inquiry, to: Shape): string | undefined {
  if (now.links === to.links && now.boards === to.boards) return
  const ids = to.questions.map((q) => q.id)
  const moved = ids.filter((id) => now.boards?.[id] !== to.boards?.[id])
  if (!moved.length && now.links !== to.links) {
    const was = new Set(now.links)
    const is = new Set(to.links)
    const l = [...(to.links ?? []).filter((x) => !was.has(x)), ...(now.links ?? []).filter((x) => !is.has(x))][0]
    if (l) moved.push(...ids.filter((id) => to.columns[id]?.includes(l.b) || to.columns[id]?.includes(l.a)))
  }
  return moved.includes(state.board ?? '') ? state.board! : moved[0]
}

/** 記事で変わったブロック。見える所まで動かすために使う。 */
function at(now: Shape | Inquiry, to: Shape): Partial<State> {
  const [a, b] = [now.article?.parts ?? [], to.article?.parts ?? []]
  const i = b.findIndex((p, k) => p !== a[k])
  const part = b[i]?.id ?? null
  if (part) requestAnimationFrame(() => reveal(`b:${part}`))
  return { slash: null, peek: null, look: null, part: part ?? (state.part && b.some((p) => p.id === state.part) ? state.part : null) }
}

/** AIの案とコピー済みの控えは取り消しの対象ではない。別の記事に戻る時は、その記事のものに替える。 */
function restored(doc: Inquiry, to: Shape): Inquiry {
  if ((doc.slot ?? '') === (to.slot ?? '')) return { ...doc, ...to }
  const own = doc.others?.find((s) => s.id === (to.slot ?? ''))
  return { ...doc, ...to, advice: own?.advice, sent: own?.sent }
}

export function undo() {
  const prev = past.at(-1)
  if (!prev || !state.doc) return
  past = past.slice(0, -1)
  future = [...future, shape(state.doc)]
  show(restored(state.doc, prev), { toast: null, editing: null, ...where(state.doc, prev) })
  remember()
}

/** 置いたばかりの空の材料をやめる。なかったことにするので、取り消しにも残さない。 */
export function cancelNew(id: string): boolean {
  const prev = past.at(-1)
  if (!prev || !state.doc || prev.cards[id]) return false
  past = past.slice(0, -1)
  show({ ...state.doc, ...prev }, { editing: null, focus: null })
  return true
}

/** 板の置き場所を、開いた時に決めた分だけ書き込む。本人の操作ではないので、取り消しには入れない。 */
export function quiet(doc: Inquiry) {
  if (doc === state.doc) return
  set({ doc })
  scheduleSave()
}

export function redo() {
  const next = future.at(-1)
  if (!next || !state.doc) return
  future = future.slice(0, -1)
  past = [...past, shape(state.doc)]
  show(restored(state.doc, next), { editing: null, ...where(state.doc, next) })
  remember()
}

// 知らせ ---------------------------------------------------------------

let toastTimer = 0
let toastId = 0
export function toast(text: string, opt: Omit<Toast, 'id' | 'text'> = {}) {
  clearTimeout(toastTimer)
  set({ toast: { id: ++toastId, text, ...opt } })
  holdToast(false)
}
/** 指している間やキーで移っている間は、消えないようにする。 */
export function holdToast(on: boolean) {
  clearTimeout(toastTimer)
  if (!on && state.toast) toastTimer = window.setTimeout(() => set({ toast: null }), state.toast.tone === 'error' ? 9000 : 6000)
}
/** Escで書くのをやめた文を、押し間違いなら使えるようにする。 */
export const dropped = (use: () => void) => toast('書いた変更をやめました', { act: { label: 'やめた文を使う', run: use } })
export const fail = (e: unknown) => toast(e instanceof Error ? e.message : 'うまく処理できませんでした', { tone: 'error' })

// 保存 -----------------------------------------------------------------

let saveTimer = 0
let dirty = false
let inflight: Promise<void> | null = null
/** 最後に保存した中身。ほかのタブと食い違った時に、どちらが何を変えたかを知るために持つ。 */
let base: Inquiry | null = null

function scheduleSave() {
  dirty = true
  if (state.saving !== 'saving') set({ saving: 'saving' })
  clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => void save(), 350)
}

export async function save(leaving = false): Promise<void> {
  clearTimeout(saveTimer)
  if (inflight) await inflight
  const doc = state.doc
  if (!doc || !dirty) return
  dirty = false
  let again = false
  inflight = (async () => {
    try {
      const { rev } = await api.save(doc, leaving)
      base = { ...doc, rev }
      if (!dirty) forget(doc.id)
      if (state.doc?.id === doc.id) set({ doc: { ...state.doc, rev }, saving: dirty ? 'saving' : 'saved' })
    } catch (e) {
      if (state.doc?.id !== doc.id) return
      if (e instanceof ApiError && e.status === 409) {
        const theirs = await api.get(doc.id).catch(() => null)
        dirty = true
        if (state.doc?.id !== doc.id) return
        if (!theirs || !base) return void retry()
        const got = merge(base, state.doc, theirs)
        base = theirs
        take(got.doc)
        toast(got.clashes ? `別のタブの変更と合わせました。同じ文を両方で直していた${got.clashes}か所は、別のタブの文を「未整理」に置きました` : '別のタブの変更と合わせました。どちらの文も残っています')
        again = true
        return
      }
      dirty = true
      if (e instanceof ApiError && e.status === 404) return set({ saving: 'gone' })
      set({ saving: 'error' })
      fail(e)
      retry()
    }
  })()
  await inflight
  inflight = null
  // 合わせたものを、続けて保存する。その間にまた変わっていれば、もう一度合わせる。
  if (again) await save(leaving)
}
const retry = () => (saveTimer = window.setTimeout(() => void save(), 4000))

/** ほかのタブの中身を取り込む。前の並びへ戻すと相手の変更まで消えるので、取り消しの記録は始め直す。 */
function take(doc: Inquiry) {
  past = []
  future = []
  set({ doc, canUndo: false, canRedo: false, selected: state.selected.filter((id) => doc.cards[id]) })
}

/** この画面に戻ってきた時、ほかのタブで直した分を先に取り込む。 */
async function refresh() {
  const doc = state.doc
  const idle = () => state.doc === doc && !dirty && !inflight && !state.editing && !state.streaming && !state.waiting.length && !state.dragging.length && !typing()
  if (!doc || !idle()) return
  const now = await api.get(doc.id).catch((e) => (e instanceof ApiError && e.status === 404 && state.doc?.id === doc.id && set({ saving: 'gone' }), null))
  if (!now || now.rev <= doc.rev || !idle()) return
  base = now
  take(tidyAdvice(now))
  toast('別のタブで直した分を取り込みました')
}
const typing = () => !!document.activeElement?.closest('input, textarea, [contenteditable]')
addEventListener('focus', () => void refresh())

/** ゴミ箱に移された問いを戻し、ここで書いた分を保存する。 */
export async function rescue() {
  if (!state.doc) return
  try {
    await api.restore(state.doc.id)
    dirty = true
    set({ saving: 'saving' })
    await save()
    toast('ゴミ箱から戻しました')
  } catch (e) {
    fail(e)
  }
}

addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') leave()
  else void refresh()
})
/** 書いている途中の欄を決定してから閉じる。 */
const settleInput = () => typing() && (document.activeElement as HTMLElement).blur()
addEventListener('pagehide', () => { settleInput(); leave() })
addEventListener('beforeunload', (e) => {
  settleInput()
  if (!leave()) e.preventDefault()
})

// 閉じる直前の変更は、送り終える前に画面がなくなることがある。このブラウザに控えを置き、次に開いた時に使う。
const spare = (id: string) => `desk-unsaved:${id}`
function forget(id: string) {
  try {
    localStorage.removeItem(spare(id))
  } catch {
    // 控えを使えないブラウザでは、閉じる前に確かめる。
  }
}
/** 控えを置けたか、残すものがなければtrue */
function leave(): boolean {
  if (!state.doc || !(dirty || inflight)) return true
  const kept = stash()
  if (state.saving !== 'gone') void save(true)
  return kept
}
function stash(): boolean {
  const doc = state.doc!
  for (const v of [{ doc, base }, { doc }]) {
    try {
      localStorage.setItem(spare(doc.id), JSON.stringify(v))
      return true
    } catch {
      // 大きすぎて置けない時は、分かれる前の中身を省く。それでも置けなければ、閉じる前に確かめる。
    }
  }
  return false
}
/** 閉じた後にほかで更新されていたら、両方の変更を合わせる。 */
function resume(doc: Inquiry): Inquiry | undefined {
  try {
    const raw = localStorage.getItem(spare(doc.id))
    if (!raw) return
    const { doc: kept, base: from } = JSON.parse(raw) as { doc: Inquiry; base?: Inquiry }
    if (kept.id !== doc.id) return
    // 分かれる前の中身がない控え（前の版のものなど）は、どちらが消したかが分からないので、両方を残す。
    if (doc.rev !== kept.rev) {
      const got = merge(from ?? ({} as Inquiry), kept, doc).doc
      if (JSON.stringify(got) === JSON.stringify(doc)) return forget(doc.id), undefined
      return got
    }
    const next = { ...kept, rev: doc.rev, updatedAt: doc.updatedAt }
    if (JSON.stringify(next) === JSON.stringify(doc)) return forget(doc.id), undefined
    return next
  } catch {
    return undefined
  }
}

// 行き来 ---------------------------------------------------------------

function transition(run: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return run()
  // 画面の外にあるものは、つなげると遠くから飛んでくるので、ただ現れるだけにする。
  for (const el of document.querySelectorAll<HTMLElement>('[style*="view-transition-name"]')) {
    const r = el.getBoundingClientRect()
    if (r.bottom < 64 || r.top > innerHeight) el.style.viewTransitionName = 'none'
  }
  // 続けて移ると、前の動きは飛ばされてreadyが拒否される。画面は正しく変わるので、知らせない。
  document.startViewTransition(() => flushSync(run)).ready.catch(() => {})
}

const hash = () => (state.doc ? `#${state.view === 'desk' ? state.doc.id : artId(state.doc)}${state.view === 'desk' ? (state.board ? `/desk/${state.board}` : '') : `/${state.view}`}${state.view === 'out' ? `/${state.dest}` : ''}` : '')
/** 開いている画面を場所の欄にも残し、開き直しと「戻る」で同じ画面に戻れるようにする。 */
const remember = () => {
  if (state.doc && location.hash !== hash()) history.pushState(null, '', hash())
}

/** 広げる、組み立てる、記事を行き来する。材料は、前の場所から新しい場所へ動く。 */
export function setView(view: View, extra: Partial<State> = {}) {
  if (!state.doc || (view === state.view && !Object.keys(extra).length)) return
  if (view === state.view) return set(extra)
  const focus = view !== 'plan' && m.chapterOfKey(state.focus) ? null : state.focus
  // 材料は広げると組み立てるの両方にあるので、つながって動かす。記事には同じ物がないので、現れるだけにする。
  const flat = (v: View) => v === 'article' || v === 'read' || v === 'out'
  const moves = !flat(view) && !flat(state.view)
  if (moves) flip.capture()
  flushSync(() => set({ view, focus, editing: null, editingQuestion: null, cols: null, dragging: [], toast: null, beside: null, ...CALM, ...NO_PART, ...extra }))
  if (moves) flip.play()
  remember()
}

/** 小さな問いの板を開く、閉じる。材料は、列から板の置き場所へ動く。 */
export function openBoard(board: string | null, extra: Partial<State> = {}) {
  if (!state.doc || (board && !state.doc.questions.some((q) => q.id === board))) return
  if (state.view !== 'desk') return setView('desk', { board, ...extra })
  if (board === state.board) return void (Object.keys(extra).length && set(extra))
  flip.capture()
  const stay = !board && state.focus
  flushSync(() => set({ board, beside: null, flow: board ? state.flow : false, selected: [], focus: stay || null, editing: null, editingQuestion: null, toast: null, ...CALM, ...extra }))
  flip.play()
  if (stay) requestAnimationFrame(() => reveal(stay, false))
  remember()
}
/** 今、板を見ているか */
export const boarding = () => (state.view === 'desk' && state.board) || null

const isDest = (x?: string): x is Dest => x === 'html' || x === 'md' || x === 'note' || x === 'x'
/** 書き出す画面を開く。閉じると、開く前の画面に戻る。 */
export function openOut(dest: Dest = state.dest) {
  if (!state.doc?.article) return
  setView('out', { dest, look: null, reader: null, ...(state.view === 'read' || state.view === 'article' ? { from: state.view } : {}) })
}
export function setDest(dest: Dest) {
  set({ dest })
  remember()
}

// 1つの問いから作る、何本かの記事 -------------------------------------------

/** なくなった記事へのリンクからは、いま開いている記事を開く。 */
const toSlot = (d: Inquiry, slot: string) => (slotsOf(d).some((s) => s.id === slot) ? openSlot(d, slot) : d)

/** 記事を替える。清書やAIの返事を待っている間は、届く先がなくなるので替えない。 */
function swapArticle(next: Inquiry, extra: Partial<State> = {}): boolean {
  if (next === state.doc) return true
  if (state.waiting.length || state.queued.length) {
    toast('AIの返事を待っています。届くか、止めてから、ほかの記事に移れます', { tone: 'error' })
    return false
  }
  set({ doc: tidyAdvice(next), selected: [], focus: null, editing: null, editingQuestion: null, look: null, planErrors: {}, cols: null, dragging: [], ...NO_PART, ...extra })
  scheduleSave()
  return true
}
export const openArticle = (slot: string) => {
  const ok = swapArticle(toSlot(state.doc!, slot))
  if (ok && state.view !== 'desk') remember()
  return ok
}
/** 別の記事を、範囲を選ぶ所から始める。 */
export function newArticleSlot() {
  if (!swapArticle(openSlot(state.doc!, newSlotId()))) return
  if (state.view === 'plan') remember()
  else setView('plan')
}
/** 開いている記事を、章立てごとやめる。机の材料は残る。 */
export function dropArticleSlot() {
  const doc = state.doc!
  const name = slotName(doc, slotsOf(doc).find((s) => s.id === (doc.slot ?? ''))!)
  past = [...past.slice(-199), shape(doc)]
  future = []
  if (!swapArticle(dropSlot(doc), { canUndo: true, canRedo: false, ...(state.view !== 'plan' && !dropSlot(doc).article ? { view: 'plan' as const } : {}) })) {
    past = past.slice(0, -1)
    return
  }
  remember()
  toast(`「${name}」を、章ごと消しました。机の材料は残っています`, { undo })
}

// 並べ方 ---------------------------------------------------------------

/** 列と表を行き来する。行と、材料に付いた行は、列に戻しても残す。 */
export function setLayout(table: boolean) {
  const { layout: _, ...rest } = state.doc!
  const ids = rest.questions.flatMap((q) => rest.columns[q.id])
  if (state.view !== 'desk' || state.board) openBoard(null)
  commit(table ? guess({ ...rest, layout: 'table' }, ids) : rest, { selected: [] })
  if (table) used('table')
  toast(table ? '表で整理します。材料はそのままです' : '列で整理します。表の行は残っているので、いつでも戻せます', { undo })
}

/** 続けて行き来した時に、前の移動が後から届いて、最後の行き先を上書きしないための番号 */
let trip = 0

export async function openInquiry(at: string, view: View = 'desk', part?: string) {
  const [id, slot] = splitId(at)
  const mine = ++trip
  const dest = view === 'out' && isDest(part) ? part : state.dest
  const jump = part && view === 'read' ? { part, nonce: Date.now() } : null
  if (state.doc?.id === id && view === 'desk') return openBoard(part ?? null)
  if (state.doc?.id === id && !openArticle(slot)) return remember()
  if (state.doc?.id === id) return view === 'out' ? (state.doc.article ? setView('out', { dest }) : setView('article')) : setView(view, jump ? { jump } : {})
  if (state.home === 'articles' && !state.doc) flushSync(() => set({ hero: at }))
  stopAsking()
  stopPlanning()
  await save()
  if (dirty && state.doc && !stash()) return void fail(new Error('保存できていない変更があります。つながってから、もう一度移ってください'))
  set({ loading: true })
  try {
    const saved = await api.get(id)
    if (mine !== trip) return
    const kept = resume(saved)
    const doc = tidyAdvice(view === 'desk' ? kept ?? saved : toSlot(kept ?? saved, slot))
    past = []
    future = []
    dirty = false
    clearTimeout(saveTimer)
    base = saved
    if ((view === 'read' || view === 'out') && !doc.article) view = 'article'
    set({ toast: null })
    transition(() =>
      mine === trip && set({ doc, view, dest, from: 'article', jump, hero: state.home === 'articles' ? at : state.hero, waiting: [], planErrors: {}, queued: [], loading: false, selected: [], focus: null, editing: null, editingQuestion: null, reader: null, panel: null, saving: 'saved', clip: null, cols: null, dragging: [], canUndo: false, canRedo: false, look: null, board: view === 'desk' && doc.questions.some((q) => q.id === part) ? part! : null, rail: 'resources', leadsOf: null, about: savedAbout(doc), talks: {}, aim: null, openCheck: null, beside: null, flow: false, ...foldsOf(id), ...CALM, ...NO_PART }),
    )
    if (kept) scheduleSave()
    document.title = `${doc.title} | Zetema`
  } catch (e) {
    set({ loading: false })
    if (mine !== trip) return
    const lost = e instanceof ApiError && e.status === 404
    const inBin = lost && (await api.trashed().catch(() => [])).some((x) => x.id === id)
    location.hash = inBin ? 'trash' : ''
    // 一覧へ移ると前の知らせは消えるので、移り終えてから出す。
    setTimeout(() => {
      if (inBin) toast('この問いはゴミ箱にあります。戻すと、また開けます')
      else if (lost) toast('開こうとした問いは見つかりません。一覧から選んでください', { tone: 'error' })
      else fail(e)
    }, 60)
  }
}

/** 机を閉じる直前に呼ぶ。一覧が、読み直す前から今の中身で出るようにするために使う。 */
export const onLeave = new Set<(doc: Inquiry) => void>()

export async function closeInquiry(home: Tab = 'inquiries') {
  const mine = ++trip
  if (!state.doc) return void (state.home !== home && set({ home, toast: null }))
  stopAsking()
  stopPlanning()
  await save()
  // 待つ間に、もう一方の操作で閉じていることがある。
  if (!state.doc || mine !== trip) return
  // つながらない時も、書いた分をこのブラウザに残して閉じられるようにする。
  const kept = dirty
  if (kept && !stash()) return void fail(new Error('保存できていない変更があります。つながってから、もう一度移ってください'))
  dirty = false
  clearTimeout(saveTimer)
  const last = state.doc.id
  onLeave.forEach((f) => f(state.doc!))
  set({ toast: null })
  transition(() => mine === trip && set({ doc: null, home, last, loading: false, reader: null, panel: null, saving: 'saved' }))
  if (kept) toast('保存できていない変更は、このブラウザに残しました。次に開いた時に続けます')
  document.title = 'Zetema'
}

// 資料 -----------------------------------------------------------------

export function openResource(id: string, opt: Omit<ReaderAt, 'id' | 'nonce'> = {}) {
  set({ reader: { id, ...opt, nonce: Date.now() }, panel: null })
}

export function openSource(card: Card) {
  const s = card.source
  if (!s) return
  if (!state.doc?.resources.some((r) => r.id === s.resourceId)) {
    const gone = state.doc?.removed?.find((x) => x.kind === 'resource' && x.resource.id === s.resourceId)
    if (gone) toast('この資料は、机から外してあります', { act: { label: '戻して開く', run: () => { commit(putBack(state.doc!, gone.id)); openSource(card) } } })
    else if (s.url) window.open(s.url, '_blank', 'noopener')
    else toast('元の資料は、この机から外されています')
    return
  }
  openResource(s.resourceId, { file: s.file, at: { quote: s.quote, page: s.page, block: s.block, line: s.line } })
}

async function adding(label: string, job: () => Promise<Resource>): Promise<Resource | undefined> {
  const docId = state.doc?.id
  set({ busy: [...state.busy, label] })
  try {
    const r = await job()
    if (state.doc?.id !== docId || !state.doc) return
    let next = m.addResource(state.doc, r)
    let focus = state.focus
    if (r.type === 'image' && !r.book) {
      const [withCard, ids] = m.addCards(next, [{ kind: 'memo', text: '', imageId: r.id, source: { resourceId: r.id, title: r.title } }], boarding() ?? INBOX)
      next = withCard
      focus = ids[0]
    }
    commit(next, { focus })
    return r
  } catch (e) {
    fail(e)
  } finally {
    const i = state.busy.indexOf(label)
    set({ busy: state.busy.filter((_, k) => k !== i) })
  }
}

/** 開けなかった手がかりに、訳を残す。棚に、PDFでつなぐ手順を出すために使う。 */
function failLead(url: string, why?: string) {
  const doc = state.doc
  const key = keyOf(url)
  if (!doc || !leadsOf(doc).some((l) => l.key === key) || doc.leads?.[key]?.fail === why) return
  const { fail: _, ...mark } = doc.leads?.[key] ?? {}
  set({ doc: { ...doc, leads: { ...doc.leads, [key]: why ? { ...mark, fail: why } : mark } } })
  scheduleSave()
}

export async function importUrl(url: string, title?: string) {
  const id = state.doc?.id
  let why = ''
  const r = await adding(url, async () => {
    const got = await api.importUrl(url.trim()).catch((e: Error) => { why = e.message; throw e })
    // PDFの題名はファイル名になるので、手がかりの題名があれば使う。
    return title && got.type === 'pdf' ? { ...got, title } : got
  })
  if (state.doc?.id === id) failLead(url, why || undefined)
  if (r?.type === 'pdf') void indexPdf(r.id)
  if (r) added(r)
  return r
}

/** 本を撮った写真。材料の写真とは分け、開いて文字を写せるようにする。 */
export async function importBook(files: File[]) {
  const last = [...(state.doc?.resources ?? [])].reverse().find((r) => r.book)
  let first: Resource | undefined
  for (const f of files) {
    const r = await adding(f.name, async () => {
      const got = await api.importFile(f)
      if (got.type !== 'image') throw new Error('写真ではないファイルです。PDFは「PDFや写真を選ぶ」から取り込めます')
      return { ...got, title: last?.title ?? '', book: {} }
    })
    first ??= r
  }
  if (first) openResource(first.id)
}

/** ブラウザで保存したPDFを、開けなかった手がかりの本文としてつなぐ。 */
export async function importFor(l: Lead, file: File) {
  const r = await adding(file.name, async () => ({ ...(await api.importFile(file)), title: l.title, url: l.url }))
  if (!r) return
  failLead(l.url)
  if (r.type === 'pdf') void indexPdf(r.id)
  if (l.q) set({ about: l.q })
  openResource(r.id)
}

/** ページの中のPDFを開く。まだ何も切り出していないページは、PDFに入れ替える。 */
export async function importInner(page: Resource, url: string) {
  const got = await adding(url, async () => ({ ...(await api.importUrl(url)), title: page.title, url: page.url }))
  if (!got) return
  if (got.type === 'pdf') void indexPdf(got.id)
  const doc = state.doc!
  if (!Object.values(doc.cards).some((c) => c.source?.resourceId === page.id)) commit({ ...doc, resources: doc.resources.filter((x) => x.id !== page.id) })
  openResource(got.id)
}

export async function importFiles(files: File[]) {
  for (const f of files) {
    const r = await adding(f.name, () => api.importFile(f))
    if (r?.type === 'pdf') void indexPdf(r.id)
    if (r && files.length === 1 && r.type !== 'image') added(r)
  }
}

export async function importText(title: string, text: string) {
  const r = await adding(title, () => api.importText(title, text))
  if (r) added(r)
}

export async function importLocal(path: string) {
  const r = await adding(path, () => api.importLocal(path))
  if (r) added(r)
}

export async function pickLocal(kind: 'file' | 'folder') {
  try {
    const { path } = await api.pick(kind)
    if (path) await importLocal(path)
  } catch (e) {
    fail(e)
  }
}

function added(r: Resource) {
  if (!state.reader) openResource(r.id)
  else toast(`「${r.title}」を資料に加えました`)
}

/** AIにも読めるように、PDFの文字をページごとに取り出しておく。 */
async function indexPdf(id: string) {
  try {
    const { pdfText } = await import('./pdf')
    const pages = await pdfText(api.raw(id))
    await api.setPages(id, pages)
    tie(id, pages[0] ?? '')
    // 文字のないページは、このパソコンで読み取る。外には送らないので、頼まれなくても始める。
    const { gotPages, readImages } = await import('./reading')
    await gotPages(id, pages)
    await readImages(id, pages)
  } catch (e) {
    console.error(e)
    toast('PDFの文字を取り出せませんでした。読むことはできますが、AIはこの資料の中身を見られません', { tone: 'error' })
  }
}

/** 手で入れたPDFの1ページ目に手がかりの題名があれば、その本文としてつなぐ。 */
function tie(id: string, first: string) {
  const doc = state.doc
  const r = doc?.resources.find((x) => x.id === id)
  const l = r && !r.url && leadFor(doc!, first)
  if (!l) return
  commit({ ...doc!, resources: doc!.resources.map((x) => (x.id === id ? { ...x, title: l.title, url: l.url } : x)) }, l.q ? { about: l.q } : {})
  failLead(l.url)
  toast(`手がかり「${l.title}」の本文としてつなぎました`, { undo })
}

export function renameResource(id: string, title: string) {
  if (state.doc) commit(m.renameResource(state.doc, id, title))
}

export function removeResource(r: Resource) {
  const doc = state.doc!
  commit({ ...doc, resources: doc.resources.filter((x) => x.id !== r.id) }, state.reader?.id === r.id ? { reader: null } : {})
  toast(`「${r.title}」を外しました。切り出した材料は残っています。後からは「この机のゴミ箱」で戻せます`, { undo })
}

/** 材料と章は残し、記事だけを消す。 */
export function removeArticle() {
  const { article: _, ...rest } = state.doc!
  commit(rest, { ...NO_PART, look: null, reader: null, view: state.view === 'read' || state.view === 'out' ? 'article' : state.view })
  remember()
  toast('記事だけを消しました。材料と章は残っています', { undo })
}

// 材料 -----------------------------------------------------------------

export function place(cards: Omit<Card, 'id' | 'createdAt'>[], col: string = boarding() ?? INBOX, index?: number, origin?: DOMRect, quiet = false, check?: string) {
  if (!state.doc) return
  const chapter = state.view === 'plan' ? state.doc.plan?.chapters.find((c) => c.id === col) : undefined
  let [next, ids] = m.addCards(state.doc, cards, chapter ? INBOX : col, chapter ? undefined : index)
  if (chapter) next = m.moveToChapter(next, ids, chapter.id, index)
  if (isTable(next) && !chapter) next = guess(next, ids)
  const goal = check && questionOf(next, col)?.checks?.find((c) => c.id === check)
  if (goal) { next = assign(next, ids, col, goal.id); used('checks') }
  flip.from(ids, origin)
  commit(next, { focus: ids[0], selected: boarding() === col ? ids : [], ...CALM, ...(!chapter && !boarding() && questionOf(next, col) && { about: col }) })
  requestAnimationFrame(() => reveal(ids[0]))
  if (goal) return void toast(`「${goal.text}」の材料にしました`, { undo })
  if (!quiet && boarding() !== col) {
    const q = state.doc.questions.find((x) => x.id === col)
    toast(`「${chapter ? chapter.title || '名前のない章' : q ? [...(isTable(next) ? rowNames(next, next.cards[ids[0]]) : []), q.text].join('」の「') : state.view === 'plan' ? 'まだ使っていない材料' : '未整理'}」に置きました`, { undo })
  }
}

// 列の畳み方 -----------------------------------------------------------
// 幅と同じく、ブラウザに覚える。机の中身ではないので、取り消しの対象にしない。

function foldsOf(id: string): Pick<State, 'opened' | 'flats'> {
  try {
    const v = JSON.parse(localStorage.getItem(`folds:${id}`) ?? '{}')
    return { opened: v.opened ?? [], flats: v.flats ?? [] }
  } catch { return { opened: [], flats: [] } }
}

function setFolds(patch: Partial<Pick<State, 'opened' | 'flats'>>, more: Partial<State> = {}) {
  flip.capture()
  flushSync(() => set({ ...patch, ...more }))
  flip.play()
  try { localStorage.setItem(`folds:${state.doc!.id}`, JSON.stringify({ opened: state.opened, flats: state.flats })) } catch { /* 覚えられなくても、画面は動く */ }
}

export function toggleFold(key: string) {
  if (!state.opened.includes(key)) return setFolds({ opened: [...state.opened, key] })
  // 閉じたら中も閉じる。中にいた時は、閉じた考察へ戻る。
  const opened = state.opened.filter((k) => k !== key && !k.startsWith(`${key}/`))
  const doc = state.doc!
  const hidden = state.focus && !!doc.cards[state.focus] && !Object.values(seenColumns(doc, opened, state.flats)).some((l) => l.includes(state.focus!))
  const at = key.split('/').at(-1)!
  setFolds({ opened }, hidden ? { focus: doc.cards[at] ? at : null } : {})
}

/** 材料をすべて並べるか、考察でまとめるかを切り替える。 */
export const toggleFlat = (q: string) => setFolds({ flats: state.flats.includes(q) ? state.flats.filter((x) => x !== q) : [...state.flats, q] })

/** 列の考察を、すべて開くか閉じる。 */
export function foldAll(q: string, open: boolean) {
  const doc = state.doc!
  const rest = state.opened.filter((k) => !k.startsWith(`${q}/`) && k !== restKey(q))
  if (!open) return setFolds({ opened: rest })
  let opened = [...rest, restKey(q)]
  // 考察は最後まで、材料はその1段先まで開く。
  const walk = (l: Leaf) => { if (!l.open && l.count.ideas + l.count.cards && (l.idea || l.key.split('/').length < 5)) opened.push(l.key); l.groups.forEach((g) => g.leaves.forEach(walk)) }
  for (let n = -1; n !== opened.length;) { n = opened.length; gistOf(doc, q, opened, state.flats)?.tops.forEach(walk); opened = [...new Set(opened)] }
  setFolds({ opened })
}

/** 今いる考察か材料の、中身を開く、閉じる。 */
export function foldAt(id: string) {
  const doc = state.doc!
  const q = m.columnOf(doc, id)
  const g = q && gistOf(doc, q, state.opened, state.flats)
  if (!g) return
  if (g.rest.some((l) => l.id === id)) return toggleFold(g.restKey)
  const find = (l: Leaf): Leaf | undefined => (l.id === id && l.main ? l : l.groups.flatMap((x) => x.leaves).map(find).find(Boolean))
  const l = g.tops.map(find).find(Boolean)
  if (l && l.count.ideas + l.count.cards) toggleFold(l.key)
}

/** 隠れている時だけ、見える所までスクロールする。openをfalseにすると、畳んだ所は開かずに、その上の考察を見せる。 */
export function reveal(id: string, open = true) {
  if (state.view === 'desk' && !boarding() && state.doc?.cards[id] && !isTable(state.doc)) {
    const path = pathTo(state.doc, id, state.opened, state.flats)
    if (path.length && open) setFolds({ opened: [...new Set([...state.opened, ...path])] })
    else if (path.length) id = path[0].split('/').at(-1)!
  }
  // 板は自分で動かすので、ブラウザのスクロールには任せない。
  if (boarding()) return void dispatchEvent(new CustomEvent('board-show', { detail: id }))
  document.querySelector(`[data-flip="${id}"], [data-card="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
}

/** 今の画面での、材料の置き場ごとの並び */
export const columnsNow = (doc = state.doc!) =>
  state.view === 'plan' ? m.planColumns(doc) : Object.fromEntries(m.order(doc).map((c) => [c, doc.columns[c]]))

export function targets(): string[] {
  if (state.selected.length) {
    const s = new Set(state.selected)
    return Object.values(columnsNow()).flat().filter((id) => s.has(id))
  }
  return state.focus && state.doc!.cards[state.focus] ? [state.focus] : []
}

/** 運んだ材料が考察を支えていた時は、根拠が減ったことを知らせる。 */
export function tellLoose(was: Inquiry, now: Inquiry) {
  const n = loosened(was, now)
  if (n) toast(`移しました。考察${n}つの根拠が減りました`, { undo })
}

export function moveTo(col: string, ids = targets()) {
  const doc = state.doc!
  if (!ids.length) return
  const board = boarding()
  if (board) {
    // 板から移した材料は、行き先の板で新しく置き直す。
    const own = ids.filter((id) => m.columnOf(doc, id) !== col)
    if (!own.length) return
    commit(m.moveCards(giveBack(doc, board, ids), own, col), { selected: [], focus: null, ...CALM })
    const q = doc.questions.find((x) => x.id === col)
    return toast(`${ids.length > 1 ? `${ids.length}枚を` : ''}「${q?.text ?? '未整理'}」へ移しました`, { undo })
  }
  const moved = state.view === 'plan' ? m.moveToChapter(doc, ids, col) : m.moveCards(doc, ids, col)
  const next = isTable(doc) && state.view === 'desk' && col !== INBOX ? guess(moved, ids) : moved
  commit(next, { selected: [] })
  tellLoose(doc, next)
  requestAnimationFrame(() => reveal(ids[0]))
}

export function remove(ids = targets()) {
  const doc = state.doc!
  if (!ids.length) return
  const board = boarding()
  if (board) {
    // 借りた材料は、この板から外すだけにする。元の問いには残る。
    const lent = guestsOf(doc, board).filter((id) => ids.includes(id))
    const own = ids.filter((id) => !lent.includes(id))
    const ideas = new Set(linksOn(doc, board).filter((l) => ids.includes(l.a) && !ids.includes(l.b) && doc.cards[l.b].kind === 'memo').map((l) => l.b)).size
    commit(m.removeCards(giveBack(doc, board, lent), own), { selected: [], editing: null, focus: null, ...CALM })
    const what = own.length ? `材料を${own.length > 1 ? `${own.length}枚` : ''}消しました` : `${lent.length}枚をこの板から外しました。元の問いには残っています`
    return toast(`${what}${ideas ? `。考察${ideas}つの根拠が減りました` : ''}`, { undo })
  }
  const cols = columnsNow()
  const col = Object.keys(cols).find((k) => cols[k].includes(ids[0]))!
  const next = m.removeCards(doc, ids)
  const left = columnsNow(next)[col]
  commit(next, { selected: [], editing: null, focus: left[Math.min(cols[col].indexOf(ids[0]), left.length - 1)] ?? null })
  const used = citedBy(doc, ids)
  toast(`${ids.length > 1 ? `材料を${ids.length}枚消しました` : '材料を消しました'}${used ? `。記事の${used}か所で根拠にしています` : ''}`, { undo })
}

export function newMemo(col?: string, rows?: string[]) {
  const doc = state.doc!
  const plan = state.view === 'plan'
  const cols = columnsNow()
  const to = col ?? m.chapterOfKey(state.focus) ?? Object.keys(cols).find((k) => cols[k].includes(state.focus ?? ''))
  // 表では、いる材料と同じマスに書く。
  const line = rows ?? (!col && !plan && isTable(doc) && to !== INBOX ? rowsFor(doc, doc.cards[state.focus ?? '']).slice(0, 1) : undefined)
  let [next, ids] = m.addCards(doc, [{ kind: 'memo', text: '', ...(line?.length && { rows: line }) }], plan ? INBOX : to)
  if (plan && to) next = m.moveToChapter(next, ids, to)
  commit(next, { focus: ids[0], selected: [], editing: ids[0] })
  requestAnimationFrame(() => reveal(ids[0]))
}

/** 今いる、空いたマス。材料にいる時や、ほかの欄にいる時は何も返さない。 */
export const cellNow = () => {
  const el = document.activeElement
  return state.doc && isTable(state.doc) && el?.matches('.tb-none, .tb-more') ? el.closest<HTMLElement>('[data-cell]')?.dataset.cell : undefined
}

/** 表の中の材料か、空いたマスへ移る。 */
export function goCell(key: string) {
  if (!isCell(key)) {
    set({ focus: key })
    return reveal(key)
  }
  set({ focus: null })
  const cell = document.querySelector<HTMLElement>(`[data-cell="${key}"]`)
  cell?.querySelector<HTMLElement>(':scope > .tb-none, :scope > .tb-more')?.focus({ preventScroll: true })
  cell?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' })
}

/** 書き終えたマスの隣へ進む。空いていれば続けて書き、材料があればそこへ移る。 */
export function writeNext(key: string, back: boolean) {
  const to = tableTab(state.doc!, key, back)
  if (!to) return
  const { q, row, card, empty } = cellAt(state.doc!, to)
  if (state.about !== q) set({ about: q })
  if (empty) newMemo(q, row ? [row] : [])
  else goCell(card ?? to)
}

/** 表計算から写した表を、行、列、マスに分けて入れる。表でなければ何もしない。 */
export function pasteGrid(text: string): boolean {
  const doc = state.doc!
  if (state.view !== 'desk' || boarding() || !isTable(doc)) return false
  const grid = readGrid(text)
  if (!grid) return false
  const { next, rows, cols, cards } = addGrid(doc, grid)
  if (!rows && !cols && !cards) toast('貼った表の中身は、もう全部入っています')
  else {
    commit(next, { selected: [] })
    used('table')
    toast(`表を貼りました。行${rows}つ、列${cols}つ、材料${cards}枚を足しました`, { undo })
  }
  return true
}

export function newChapter() {
  const [next, id] = m.addChapter(state.doc!)
  commit(next, { editingQuestion: id })
  requestAnimationFrame(() => reveal(`q:${id}`))
}

export function newQuestion(text = '', origin?: DOMRect) {
  if (boarding()) {
    // 板からは新しい列が見えないので、書く時は列へ戻り、足しただけの時は知らせる。
    if (!text) openBoard(null)
    else {
      commit(m.addQuestion(state.doc!, text)[0])
      return toast(`「${text}」を小さな問いに足しました`, { undo })
    }
  }
  const [next, id] = m.addQuestion(state.doc!, text)
  flip.from([`q:${id}`], origin)
  const now = questionOf(state.doc!, state.about)
  commit(next, { ...(!text && { editingQuestion: id }), ...((!now || now.answer?.trim()) && { about: id }) })
  requestAnimationFrame(() =>
    document.querySelector(`[data-col="${id}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }),
  )
}

export function placeClip(col: string, index?: number, check?: string) {
  const { clip, clipKind } = state
  if (!clip) return
  const sel = getSelection()
  const rect = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : clip.rect
  getSelection()?.removeAllRanges()
  set({ clip: null })
  const from = rect.width ? rect : clip.rect
  place([{ kind: clipKind, text: clip.text, who: clip.who, source: clip.source, ...(clip.ja && { ja: true as const }) }], col, index, from, false, check)
  if (clip.ja || clip.source.ocr) used('read')
}

// AI -------------------------------------------------------------------

let asking: AbortController | null = null
let lastAsk: { talk: string; text: string; label: string; cardIds: string[]; how: How } | null = null
export interface About { q?: string; check?: string }
/** 頼み方。省いた時は、入力欄で選んでいる頼み方と、今の会話になる。 */
export interface How extends About { mode?: Mode; strong?: boolean; talk?: string; /** 抜き出す資料 */ resource?: string }

/** 使い方のページに印を付けるために、機能を使った回数だけを数える。中身は記録しない。 */
export const used = (f: Feature) => void api.countUsed(f).catch(() => {})

const addMessage = (msg: Omit<Message, 'id'>) => {
  const doc = state.doc!
  set({ doc: { ...doc, chat: [...doc.chat, { ...msg, id: m.uid(), at: new Date().toISOString() }] } })
  scheduleSave()
}

export const talkNow = (s: State = state) => (s.doc ? currentTalk(s.doc, s.talks, s.view === 'desk' ? s.board : null) : NEW)
export const showTalk = (id: string) => {
  const q = id !== NEW && talksOf(state.doc!).find((t) => t.id === id)?.q
  set({ talks: { ...state.talks, [boarding() ?? 'desk']: id }, ...(q && !boarding() && { about: q }) })
}
export function newTalk() {
  if (state.flow) set({ flow: false })
  used('chat')
  showTalk(NEW)
  requestAnimationFrame(() => document.getElementById('ask')?.focus())
}
/** 取り消しの対象は机の並びだけなので、会話の名前と片付けは、ここで直接書き込む。 */
export function changeTalk(id: string, p: Partial<Talk>) {
  set({ doc: patchTalk(state.doc!, id, p) })
  scheduleSave()
}
export function dropTalk(id: string) {
  const was = state.talks
  const now = talkNow() === id
  changeTalk(id, { gone: true })
  if (now) showTalk(NEW)
  toast('会話を消しました。手がかりと、机に置いた材料は残ります', { undo: () => { if (state.doc) { changeTalk(id, { gone: undefined }); set({ talks: was }) } } })
}
export function setMode(mode: Way) {
  used('chat')
  set({ mode })
  try { localStorage.setItem('chat-way', mode) } catch { /* 覚えられなくても、今は使える */ }
}

/** 長い質問の時だけ、短い題名を付けてもらう。本人が付けた名前は変えない。 */
async function nameTalk(id: string, talk: string, question: string, answer: string) {
  if (question.length <= 24) return
  const got = await api.talkTitle(question, answer).catch(() => null)
  if (got && state.doc?.id === id && !state.doc.talks?.find((t) => t.id === talk)?.title) changeTalk(talk, { title: got.title })
}

/** labelは、決まった頼みごとの時に、会話の欄に出す短い言い方。 */
export async function ask(text: string, label = text, only?: string[], how: How = { q: boarding() ?? state.about ?? undefined }) {
  const doc = state.doc
  if (!doc || asking || !text.trim()) return
  const cardIds = only?.filter((id) => doc.cards[id]) ?? (state.selected.length ? targets() : boarding() ? cardsOn(doc, boarding()!) : [])
  const mode = how.mode ?? modeFor(state.mode, text, !!readingNow())
  const from1 = mode === 'pick' ? doc.resources.find((r) => r.id === (how.resource ?? readingNow()?.id)) : undefined
  if (mode === 'pick') {
    if (!from1) return void toast('先に、抜き出したい資料を開いてください', { tone: 'error' })
    how = { ...how, q: questionOf(doc, how.q)?.id ?? focusOf(doc)?.id ?? doc.questions[0]?.id }
    if (!how.q) return void toast('先に、小さな問いを1つ足してください', { tone: 'error' })
  }
  let talk = how.talk ?? talkNow()
  const first = !messagesOf(doc, talk).length
  if (first && (talk === NEW || talk === OLD)) talk = m.uid()
  lastAsk = { talk, text, label: label.trim(), cardIds, how }
  const mark = { talk: talk === OLD ? undefined : talk, mode, ...(how.q && { q: how.q }), ...(how.check && { check: how.check }) }
  const reader = state.reader
  const picked = !!only?.length || (!only && !!state.selected.length)
  const res = reader && !only && !picked ? doc.resources.find((r) => r.id === reader.id) : undefined
  const ctl = new AbortController()
  asking = ctl
  // 質問は会話の履歴ではなく「今の質問」として渡すので、先に保存してから画面に足す。
  await save()
  if (first) {
    set({ doc: patchTalk(state.doc!, talk, { at: new Date().toISOString(), ...(how.q && { q: how.q }) }) })
    showTalk(talk)
  }
  addMessage({ ...mark, role: 'user', text: label.trim(), cards: (picked && cardIds.length) || undefined, resource: from1?.title ?? (res ? (reader?.file ?? res.title) : undefined) })
  const wait = mode === 'pick' ? '資料から、使えそうな所を探しています' : usesWeb(mode) ? 'Webで探す準備をしています' : '考えています'
  set({ streaming: { talk, text: '', status: wait } })
  let answer = ''
  let error = ''
  let model: string | undefined
  const from = Date.now()
  try {
    if (from1) {
      const key = quotesKey(from1.id, how.q!)
      ctl.signal.addEventListener('abort', () => stopPlanning(key))
      openResource(from1.id, { show: 'picks' })
      const got = await askPicks(from1.id, how.q!, { order: text.trim() })
      if (got) answer = got.list.length ? `「${questionOf(doc, how.q)!.text}」に使えそうな所を、${got.list.length}件挙げました。使うものを選ぶと、原文とページが付いた材料になります。${got.note ? `\n\n${got.note}` : ''}` : `この資料には、「${questionOf(doc, how.q)!.text}」に使えそうな所が見つかりませんでした。${got.note ?? ''}`
      else if (!ctl.signal.aborted) error = state.planErrors[key] ?? '候補を受け取れませんでした。もう一度頼んでください'
    } else await api.ask(
      { inquiryId: doc.id, message: text.trim(), cardIds, questionId: how.q, resourceId: res?.id, file: res ? reader?.file : undefined, mode, talk: mark.talk, ...(how.strong && { strong: true }) },
      ctl.signal,
      (e) => {
        if (e.t === 'delta') answer += e.text
        if (e.t === 'done') { answer = e.text; model = e.model }
        if (e.t === 'error') error = e.text
        else set({ streaming: { talk, text: answer, status: e.t === 'status' ? e.text : answer ? '' : wait } })
      },
    )
    if (!answer && !error) error = '返事が途中で切れました。もう一度聞いてください'
  } catch (e) {
    if (!ctl.signal.aborted) error = e instanceof Error ? e.message : 'AIに聞けませんでした'
  }
  if (asking === ctl) asking = null
  if (state.doc?.id !== doc.id) return
  set({ streaming: null })
  if (answer) addMessage({ ...mark, role: 'ai', text: answer.trim(), ...(from1 && { pick: from1.id }), sec: Math.round((Date.now() - from) / 1000), ...(model && { model }), ...(ctl.signal.aborted && { stopped: true }) })
  if (error) addMessage({ ...mark, role: 'ai', text: error, error: true })
  // 答えが出る前に止めた時も、聞き直す道を残す。
  else if (!answer && ctl.signal.aborted) addMessage({ ...mark, role: 'ai', text: '答えが出る前に止めました', error: true, stopped: true })
  // 待つ間に別の会話へ移っていた時は、届いたことを知らせる。
  if ((answer || error) && !ctl.signal.aborted && state.view === 'desk' && talkNow() !== talk) toast(error ? '前の会話で、返事を受け取れませんでした' : '前の会話に、返事が届きました', { act: { label: '見る', run: () => showTalk(talk) } })
  if (first && answer && !ctl.signal.aborted) void nameTalk(doc.id, talk, label.trim(), answer)
}

/** 返事の元になった質問 */
export const questionFor = (doc: Inquiry, answerId: string) => {
  const a = doc.chat.find((x) => x.id === answerId)
  if (!a) return
  const all = messagesOf(doc, a.talk ?? OLD)
  return all.slice(0, all.indexOf(a)).findLast((x) => x.role === 'user')
}

/** 聞き直す。失敗した分の記録は新しい返事に置き換え、答えが出ていた分は残して、下に足す。 */
export function askAgain(answerId: string, how: Pick<How, 'mode' | 'strong'> = {}) {
  const doc = state.doc
  if (!doc || asking) return
  const q = questionFor(doc, answerId)
  if (!q) return
  const talk = q.talk ?? OLD
  const had = lastAsk?.talk === talk && lastAsk.label === q.text ? lastAsk : null
  if (doc.chat.find((x) => x.id === answerId)?.error) {
    set({ doc: { ...doc, chat: doc.chat.filter((x) => x.id !== answerId && x.id !== q.id) } })
    scheduleSave()
  }
  const about = { q: q.q, check: q.check, mode: q.mode, resource: doc.chat.find((x) => x.id === answerId)?.pick, ...had?.how, ...how }
  // 一つ目の質問を置き換える時も、同じ会話のまま続ける。
  void ask(had?.text ?? q.text, q.text, had?.cardIds, { ...about, talk })
}

/** いま開いていて、文字を抜き出せる資料 */
export const canPick = (r?: Resource) => !!r && (r.type === 'web' || r.type === 'pdf' || r.type === 'text' || (r.type === 'image' && !!r.book))
export const readingNow = () => { const r = state.reader && state.doc?.resources.find((x) => x.id === state.reader!.id); return r && canPick(r) ? r : undefined }

const quotesKey = (id: string, q: string) => `quotes:${id}:${q}`
/** 開いている資料から、問いに使える所を候補に出してもらう。選ぶまでは机に入れない。 */
export async function askPicks(id: string, q: string, more: { order?: string; from?: number } = {}): Promise<Picks | undefined> {
  used('pick')
  let out: Picks | undefined
  const { gotPicks, loadContent } = await import('./reading')
  await request(quotesKey(id, q), async (signal) => {
    await loadContent(id)
    return api.assist({ inquiryId: state.doc!.id, kind: 'quotes', questionId: q, resourceId: id, ...more }, signal)
  }, (got) => { out = got.picks; if (out) gotPicks(id, q, out) })
  return out
}
/** 資料を、材料の候補から開く。前に出したものがあれば、それを見せる。 */
export async function readPicks(id: string, q?: string) {
  openResource(id, { show: 'picks' })
  if (!q) return
  const { loadContent, reading } = await import('./reading')
  await loadContent(id)
  if (!reading(id).data?.picks?.[q]) void askPicks(id, q)
}

/** 問いを今の問いにして、見える所まで動かす。 */
export function focusColumn(q: string) {
  if (state.view !== 'desk') setView('desk')
  set({ about: q })
  requestAnimationFrame(() => document.querySelector(`[data-col="${q}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }))
}

export function stopAsking() {
  asking?.abort()
}

export function decide(messageId: string, idea: string, how: 'added' | 'skipped' | 'check', origin?: DOMRect) {
  const doc = state.doc!
  set({
    doc: { ...doc, chat: doc.chat.map((x) => (x.id === messageId ? { ...x, decided: { ...x.decided, [idea]: how } } : x)) },
  })
  const q = doc.chat.find((x) => x.id === messageId)?.q
  if (how === 'check' && q) {
    commit(addChecks(state.doc!, q, [idea]))
    used('checks')
    toast(`「${questionOf(state.doc!, q)!.text}」の確かめることに入れました`, { undo })
  } else if (how === 'added') newQuestion(idea, origin)
  else scheduleSave()
}

// 組み立てる -------------------------------------------------------------

const planning = new Map<string, AbortController>()

/** 消したブロックに付いていたAIの案は、開き直した時に片付ける。 */
function tidyAdvice(doc: Inquiry): Inquiry {
  const { fixes, studio } = doc.advice ?? {}
  if (!fixes && !studio) return doc
  const has = new Set(doc.article?.parts.map((p) => p.id))
  const only = <T,>(x: Record<string, T> = {}) => Object.fromEntries(Object.entries(x).filter(([k]) => has.has(k)))
  return { ...doc, advice: { ...doc.advice, fixes: only(fixes), studio: only(studio) } }
}

export const setAdvice = (patch: Partial<Advice>, more: Partial<Inquiry> = {}) => {
  const doc = state.doc!
  set({ doc: { ...doc, ...more, advice: { ...doc.advice, ...patch } } })
  scheduleSave()
}

/** 本人が頼んだ時だけ呼ぶ。待っている印、止めること、失敗の知らせをまとめて受け持つ。 */
export async function request<T>(key: string, job: (signal: AbortSignal) => Promise<T>, done: (got: T) => void) {
  const id = state.doc?.id
  if (!id || planning.has(key)) return
  const ctl = new AbortController()
  planning.set(key, ctl)
  const { [key]: _, ...planErrors } = state.planErrors
  set({ waiting: [...state.waiting, key], planErrors })
  try {
    await save()
    const got = await job(ctl.signal)
    if (ctl.signal.aborted || state.doc?.id !== id) return
    done(got)
  } catch (e) {
    if (!ctl.signal.aborted && state.doc?.id === id) {
      set({ planErrors: { ...state.planErrors, [key]: e instanceof Error ? e.message : 'うまく受け取れませんでした。もう一度頼んでください' } })
    }
  } finally {
    if (planning.get(key) === ctl) {
      planning.delete(key)
      set({ waiting: state.waiting.filter((k) => k !== key) })
    }
  }
}

/** 返事は案として置くだけで、章立てと結論には触れない。 */
export const askPlan = (kind: PlanAsk['kind'], chapterId?: string) =>
  request(chapterId ?? kind, (signal) => api.plan({ inquiryId: state.doc!.id, kind, chapterId }, signal), (got) => {
    if (got.outlines) setAdvice({ outlines: got.outlines })
    if (got.notes) setAdvice({ notes: got.notes })
    if (got.drafts && state.doc!.plan?.chapters.some((c) => c.id === chapterId)) setAdvice({ drafts: { ...state.doc!.advice?.drafts, [chapterId!]: got.drafts } })
  })

export function stopPlanning(key?: string) {
  for (const [k, ctl] of [...planning]) {
    if (key && k !== key) continue
    ctl.abort()
    planning.delete(k)
    set({ waiting: state.waiting.filter((x) => x !== k) })
  }
}

export function chooseOutline(o: Outline) {
  const doc = state.doc!
  const next = m.applyOutline(doc, o)
  const used = new Set(next.plan!.chapters.flatMap((c) => c.cards))
  const back = (doc.plan?.chapters ?? []).flatMap((c) => c.cards).filter((id) => doc.cards[id] && !used.has(id)).length
  commit(next, { selected: [], editing: null, editingQuestion: null })
  toast(back ? `章立てを変えました。材料${back}枚は「まだ使っていない材料」に戻しました` : '章立てを変えました', { undo })
}

export function writeConclusion(chapterId: string, text: string) {
  const old = state.doc!.plan!.chapters.find((c) => c.id === chapterId)?.conclusion
  commit(old === text ? state.doc! : m.updateChapter(state.doc!, chapterId, { conclusion: text }), { editing: null, focus: m.conclusionKey(chapterId) })
  return old
}

export const skipNote = (id: string, skipped: boolean) =>
  setAdvice({ notes: state.doc!.advice?.notes?.map((n) => (n.id === id ? { ...n, skipped } : n)) })

/** 足りないことを小さな問いとして机に足し、広げる方へ戻る。 */
export function backToDesk(text: string) {
  const doc = state.doc!
  const has = doc.questions.find((q) => q.text === text)
  const [next, id] = has ? [doc, has.id] : m.addQuestion(doc, text)
  if (!has) commit(next)
  setView('desk')
  requestAnimationFrame(() => document.querySelector(`[data-col="${id}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }))
  if (!has) toast(`「${text}」を小さな問いに足しました`, { undo })
}

/** ほかの問いの材料を、この板にも出す。 */
export function lend(ids: string[]) {
  const q = boarding()
  if (!q) return
  commit(borrow(state.doc!, q, ids), { selected: ids, focus: ids[0], ...CALM })
  toast('この板にも出しました。元の問いにも残っています', { undo })
}

/** 板の置き場所がまだない材料 */
export const unplaced = (doc: Inquiry, q: string) => cardsOn(doc, q).filter((id) => !boardOf(doc, q).pos[id])

// 確かめることと手がかり --------------------------------------------------

/** 決まった頼みごとは、同じ問いの会話を開いていれば続きに、そうでなければ新しい会話にする。 */
export function talkFor(q: string) {
  const now = talkNow()
  return messagesOf(state.doc!, now).findLast((x) => x.role === 'user')?.q === q ? now : NEW
}

/** 資料を1つ探してもらう。答えではなく、読む先だけを頼む。cellは、表の空いているマスの名前 */
export function seek(q: string, check?: Pick<Check, 'id' | 'text'>, cell?: string) {
  const text = questionOf(state.doc!, q)?.text
  if (!text) return
  const goal = check?.text ?? cell ?? text
  set({ about: boarding() ? state.about : q, aim: check ? { q, check: check.id } : state.aim, flow: false })
  used(check ? 'checks' : 'leads')
  void ask(
    `「${text}」という問いのうち、「${goal}」を確かめられる資料を、Webで3つまで探して。実際に開いて中身を確かめたページだけを挙げる。一つの段落に一つずつ、[題名](URL) と、何が書いてあって、なぜこの確認に使えるかを一文か二文で書く。答えやまとめは書かない。公的機関、論文、一次資料を優先する。見つからなければ、そう書いて、試すとよい検索の言葉を挙げる。「? 」の行は書かない。`,
    `「${goal}」を確かめられる資料を探して`, [], { q, check: check?.id, mode: 'find', talk: talkFor(q) },
  )
}

export function markLead(key: string, mark: Partial<LeadMark>, say?: string) {
  const doc = state.doc!
  const all = { ...doc.leads }
  // 「次に読む」は1本だけにする。
  if (mark.state === 'next') for (const [k, v] of Object.entries(all)) if (v.state === 'next') all[k] = { ...v, state: 'later' }
  const next = { ...all[key], ...mark }
  if ('state' in mark && !mark.state) delete next.state
  commit({ ...doc, leads: { ...all, [key]: next } })
  used('leads')
  if (say) toast(say, { undo })
}

/** 手がかりを資料にして開く。切り出す時に、探していた確かめることが一番目の行き先になる。 */
export async function readLead(l: Lead) {
  used('leads')
  const checks = questionOf(state.doc!, l.q)?.checks ?? []
  const aim = l.q && checks.some((c) => c.id === l.check) ? { q: l.q, check: l.check! } : null
  set({ aim, about: l.q ?? state.about })
  if (l.resourceId) return openResource(l.resourceId)
  const id = state.doc!.id
  const r = await importUrl(l.url, l.title)
  if (state.doc?.id !== id) return
  if (r) return openResource(r.id)
  // 棚のその行に、ブラウザで開いてPDFでつなぐ手順を出す。
  showLeads(l.q ?? null)
  requestAnimationFrame(() => document.querySelector(`[data-lead="${CSS.escape(l.key)}"]`)?.scrollIntoView({ block: 'nearest' }))
}

export const showLeads = (q: string | null) => set({ rail: 'leads', leadsOf: q, reader: null })
