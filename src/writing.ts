import type { ArticleAsk, ArticleAnswer, Body, Fix, FixItem, Recast, Shape, Todo, Want } from '../shared/types'
import { api } from './api'
import {
  acceptAsIs, bodyOf, insertParts, indexOf, KEEP, mixChapter, newArticle, partOf, patchArticle, placeChapter, placeFix, removePart, replaceBody, stampOf, version, withParts,
} from './article'
import { cleanFigure, usable } from './safehtml'
import { uid } from './model'
import { addSources, applyEdition, applyRecast, baseOf, fillRecast, HEAD, openRecast, pageOf, pending, startRecast, undrawn } from './recast'
import { commit, get, request, reveal, save, set, setAdvice, setView, stopPlanning, toast, undo } from './state'

/** 記事に関わる操作。AIの返事は案として置き、本文に入れるのは本人が選んだ時だけにする（まだ本文のない章を除く）。 */

export const writing = (id: string) => `w:${id}`
export const working = (id: string) => `p:${id}`
const call = (ask: Omit<ArticleAsk, 'inquiryId'>, signal: AbortSignal) => api.article({ inquiryId: get().doc!.id, ...ask }, signal)
const BROKEN = 'うまく受け取れませんでした。もう一度頼んでください'

// 清書 -------------------------------------------------------------------

/** 同時に頼む数。速さと、Macへの重さの釣り合いを取る。 */
const AT_ONCE = 3

export async function writeChapters(ids: string[]) {
  const doc = get().doc!
  if (!ids.length) return
  if (!doc.article) commit({ ...doc, article: newArticle(doc) })
  setView('article')
  await save()
  const has = new Set([...get().queued, ...get().waiting.map((k) => k.slice(2))])
  set({ queued: [...get().queued, ...ids.filter((id) => !has.has(id))] })
  pump()
}

function pump() {
  while (get().queued.length && get().waiting.filter((k) => k.startsWith('w:')).length < AT_ONCE) {
    const [id, ...rest] = get().queued
    set({ queued: rest })
    void writeOne(id).then(pump)
  }
}

export function stopWriting() {
  set({ queued: [] })
  for (const k of get().waiting) if (k.startsWith('w:')) stopPlanning(k)
}

function writeOne(id: string) {
  const doc = get().doc
  const chapter = doc?.plan?.chapters.find((c) => c.id === id)
  if (!doc || !chapter) return Promise.resolve()
  const stamp = stampOf(doc, chapter)
  return request(writing(id), (signal) => call({ kind: 'chapter', chapterId: id }, signal), ({ bodies = [] }) => {
    const now = get().doc!
    // 待つ間に、記事か章を取り消していたら入れない。
    if (!now.article || !now.plan?.chapters.some((c) => c.id === id)) return
    if (now.article.parts.some((p) => p.chapterId === id)) {
      setAdvice({ rewrites: { ...now.advice?.rewrites, [id]: { bodies, stamp } } })
      return
    }
    commit(placeChapter(now, id, bodies, stamp))
  })
}

export function dropRewrite(id: string) {
  const { [id]: _, ...rewrites } = get().doc!.advice?.rewrites ?? {}
  setAdvice({ rewrites })
}

export function applyRewrite(id: string, keep: Set<string>, bodies: Body[]) {
  const doc = get().doc!
  const got = doc.advice?.rewrites?.[id]
  if (!got) return
  commit(mixChapter(doc, id, keep, bodies, got.stamp), { part: null })
  dropRewrite(id)
  toast('章を差し替えました', { undo })
}

export const keepChapter = (id: string) => {
  commit(acceptAsIs(get().doc!, id))
  toast('この章は、今の文のままにします', { undo })
}

// 記事全体 ----------------------------------------------------------------

export const recasting = (key: string) => `r:${key}`
const RECASTS = 3
/** 止めた後に、順番を待っていたまとまりを始めないための番号 */
let run = 0

/** 先に全体の方針を決め、その後まとまりごとに書く。案が開いていれば、それに重ねて直す。 */
export function askRecast(order: string) {
  const doc = get().doc!
  if (!doc.article || !order.trim() || get().waiting.some((k) => k === 'recast' || k.startsWith('r:'))) return
  const was = openRecast(doc)
  const seen = pageOf(doc.article, was)
  if (!seen.page.sections.length) return toast('書き直す文が、まだありません', { tone: 'error' })
  const base = baseOf(doc.article)
  const asked = [...(was?.asked ?? []), order.trim()]
  void request('recast', async (signal) => {
    const { plan } = await call({ kind: 'recast', page: seen.page, asked }, signal)
    if (!plan) throw new Error(BROKEN)
    return plan
  }, (plan) => {
    const now = get().doc!
    if (!now.article) return
    const old = openRecast(now)
    setAdvice({ recast: startRecast(now, plan, asked, base, seen, was), recasts: old ? [old, ...(now.advice?.recasts ?? [])].slice(0, RECASTS) : [] })
    // 記事を書いている最中には、画面を切り替えない。
    if (get().view === 'article' && !document.activeElement?.closest('.article .paper')) set({ look: 'draft', part: null, cite: null, slash: null, peek: null })
    void writeRecast()
  })
}

/** まだ書けていないまとまりを、順に頼む。 */
export async function writeRecast() {
  const r = openRecast(get().doc)
  if (!r) return
  const mine = ++run
  const todo = pending(r).map((s) => s.key)
  const on = () => mine === run && openRecast(get().doc)?.id === r.id
  const drawn = new Set<string>()
  const next = () => {
    const now = openRecast(get().doc)
    const slot = now && undrawn(now).find((x) => !drawn.has(x.id))
    if (slot) drawn.add(slot.id)
    return slot
  }
  // 文章を先に読めるように、図は文章の後に描く。
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (on()) {
      const key = todo.shift()
      if (key) {
        await writeSection(r, key)
        continue
      }
      const slot = next()
      if (!slot) return
      await drawSlot(slot.id)
    }
  }))
}

const patchSlot = (id: string, patch: Partial<FixItem>) => {
  const r = openRecast(get().doc)
  if (r?.sections.some((s) => s.slots?.some((x) => x.id === id))) setAdvice({ recast: { ...r, sections: r.sections.map((s) => ({ ...s, ...(s.slots && { slots: s.slots.map((x) => (x.id === id ? { ...x, ...patch } : x)) }) })) } })
}
export const pickSlot = (id: string, on: boolean) => patchSlot(id, { off: on ? undefined : true })
/** 案に足す図を一つ描く。失敗しても文章の案はそのまま残る。 */
export function drawSlot(id: string) {
  const want = openRecast(get().doc)?.sections.flatMap((s) => s.slots ?? []).find((x) => x.id === id)?.want
  return want ? request(recasting(id), (signal) => draw(want, signal), (body) => patchSlot(id, { body })) : Promise.resolve()
}

function writeSection(r: Recast, key: string) {
  const doc = get().doc!
  const was = r.was ? doc.advice?.recasts?.find((x) => x.id === r.was) : undefined
  const seen = pageOf(doc.article!, was)
  const place = (s: Recast['sections'][number]) => (s.from || seen.keys.includes(s.key) ? seen.keys.indexOf(s.key) : undefined)
  const at = r.sections.findIndex((s) => s.key === key)
  const of = place(r.sections[at])
  // 待つ間に本人が消したまとまりは、書かない。
  if (of === -1) return Promise.resolve()
  const parts = of === undefined ? [] : seen.page.sections[of].parts
  const sections = r.sections.map((s) => {
    const i = place(s)
    return { heading: s.heading, brief: s.brief, ...(s.figure && { figure: s.figure }), ...(i !== undefined && i >= 0 && { of: i }) }
  })
  return request(recasting(key), async (signal) => {
    const got = await call({ kind: 'section', page: seen.page, asked: r.asked, at, plan: { title: r.title, answer: r.answer, tone: r.tone, note: '', rewrite: true, sections } }, signal)
    if (!got.slots) throw new Error(BROKEN)
    return got
  }, ({ slots, conclusion, note }) => {
    const now = get().doc!
    const open = openRecast(now)
    if (open?.id === r.id) setAdvice({ recast: fillRecast(now, open, key, slots!, conclusion, parts, was, note) })
  })
}

export function stopRecast() {
  run++
  for (const k of get().waiting) if (k === 'recast' || k.startsWith('r:')) stopPlanning(k)
}
export const setPick = (keys: string[], to: 'new' | 'now') => {
  const r = openRecast(get().doc)
  if (r) setAdvice({ recast: { ...r, pick: { ...r.pick, ...Object.fromEntries(keys.map((k) => [k, to])) } } })
}
/** すべてに案を使う。頼んだ後に本人が変えた所は、選び直さない限り残す。 */
export function takeRecast() {
  const doc = get().doc!
  const r = openRecast(doc)
  if (!r) return
  stopRecast()
  commit(applyRecast(doc, r), { look: null, part: null, cite: null })
  toast('記事を書き直した案にしました。前の記事は「記事全体の版」にあります', { undo })
}
export function dropRecast() {
  stopRecast()
  const doc = get().doc!
  const kept = { recast: doc.advice?.recast, recasts: doc.advice?.recasts }
  setAdvice({ recast: undefined, recasts: undefined })
  set({ look: null, cite: null })
  toast('案を片付けました。記事は変えていません', { undo: () => get().doc?.id === doc.id && setAdvice(kept) })
}
/** 頼み直す前の案に戻る。今の案は、代わりに前の案の列に入る。 */
export function backRecast(id: string) {
  stopRecast()
  const { recast, recasts = [] } = get().doc!.advice ?? {}
  const to = recasts.find((x) => x.id === id)
  if (to && recast) setAdvice({ recast: to, recasts: [recast, ...recasts.filter((x) => x !== to)] })
}
export function restoreEdition(at: number) {
  commit(applyEdition(get().doc!, at), { look: null, part: null, cite: null })
  toast('記事全体を前の版に戻しました', { undo })
}
export { HEAD }

// 出典 -------------------------------------------------------------------

export function putSources() {
  const next = addSources(get().doc!)
  if (next !== get().doc) commit(next, { look: null })
  const id = next.article!.parts.find((p) => p.type === 'sources')!.id
  requestAnimationFrame(() => document.querySelector(`[data-part="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
}
export function showCites(on: boolean) {
  const doc = get().doc!
  commit(patchArticle(on ? doc : addSources(doc), { hideCites: !on }))
}

// 先頭 -------------------------------------------------------------------

export const askAnswer = () => request('answer', (signal) => call({ kind: 'answer' }, signal), ({ drafts }) => setAdvice({ answers: drafts }))

// ブロックを直す、図を作る ----------------------------------------------------

const setFix = (id: string, fix?: Fix) => {
  const { [id]: _, ...rest } = get().doc!.advice?.fixes ?? {}
  setAdvice({ fixes: fix ? { ...rest, [id]: fix } : rest })
}
export const setStudio = (id: string, patch: { cards?: string[]; shapes?: Shape[] }) => {
  const studio = get().doc!.advice?.studio ?? {}
  setAdvice({ studio: { ...studio, [id]: { ...(studio[id] ?? { cards: [] }), ...patch } } })
}

/** 図は、掃除した後に中身が残るものだけを受け取る。 */
function safe(body: Body | undefined): Body {
  if (!body) throw new Error(BROKEN)
  if (body.type !== 'figure') return body
  const html = cleanFigure(body.html ?? '')
  if (!usable(html)) throw new Error(BROKEN)
  return { ...body, html }
}

/** 図を描く。「図を作る」と同じ作り方と掃除を通す。 */
const draw = async (want: Want, signal: AbortSignal) => {
  const { kind, title, why, cards, base } = want
  return safe((await call(base ? { kind: 'fix', body: base, order: why || title, cards } : { kind: 'make', cards, shape: { kind, title, why } }, signal)).body)
}
export const drawing = (id: string) => `f:${id}`
const patchItem = (id: string, item: string, patch: Partial<FixItem>) => {
  const fix = get().doc!.advice?.fixes?.[id]
  if (fix?.items?.some((x) => x.id === item)) setFix(id, { ...fix, items: fix.items.map((x) => (x.id === item ? { ...x, ...patch } : x)) })
}
export const pickItem = (id: string, item: string, on: boolean) => patchItem(id, item, { off: on ? undefined : true })
export function drawItem(id: string, item: string) {
  const want = get().doc!.advice?.fixes?.[id]?.items?.find((x) => x.id === item)?.want
  if (want) void request(drawing(item), (signal) => draw(want, signal), (body) => patchItem(id, item, { body }))
}
const stopDrawing = (fix?: Fix) => fix?.items?.forEach((x) => stopPlanning(drawing(x.id)))
/** 案の中身。描けていない図は入らない。 */
export const bodiesOf = (fix: Fix): Body[] => (fix.items ? fix.items.flatMap((x) => (x.body && !x.off ? [x.body] : [])) : [fix.body])

function propose(id: string, got: ArticleAnswer, order: string) {
  const doc = get().doc!
  const part = partOf(doc, id)
  if (!part) return
  const list = got.items ?? [{ body: safe(got.body) }]
  const one = list.length === 1 && list[0].body
  const items = one ? undefined : list.map((x): FixItem => ({ id: uid(), ...x }))
  const body = one || list.find((x) => x.body)?.body || bodyOf(part)
  const was = doc.advice?.fixes?.[id]
  const old = was && !was.done ? was : undefined
  stopDrawing(old)
  const last = old ? bodiesOf(old) : []
  const kept = last.length ? [{ ...version(last[0], '一つ前の案'), ...(last.length > 1 && { more: last.slice(1) }) }] : []
  setFix(id, { body, ...(items && { items }), ...(got.note && { note: got.note }), asked: [...(old?.asked ?? []), order], versions: [...kept, ...(old?.versions ?? [])].slice(0, KEEP) })
  items?.forEach((x) => x.want && drawItem(id, x.id))
  set({ peek: null })
  requestAnimationFrame(() => reveal(`fix:${id}`))
}

/** 今出ている案があれば、その続きとして直す。 */
export function fixPart(id: string, order: string) {
  const doc = get().doc!
  const part = partOf(doc, id)
  if (!part || !order.trim()) return
  const now = doc.advice?.fixes?.[id]
  const open = now && (!now.done || part.draft) ? bodiesOf(now) : []
  const list = open.length ? open : [bodyOf(part)]
  const cards = doc.advice?.studio?.[id]?.cards
  void request(working(id), async (signal) => {
    const got = await call({ kind: 'fix', body: list[0], ...(list.length > 1 && { bodies: list }), order: order.trim(), chapterId: part.chapterId, cards }, signal)
    if (!got.items) safe(got.body)
    return got
  }, (got) => propose(id, got, order.trim()))
}

export const askShapes = (id: string, cards: string[]) => {
  setStudio(id, { cards })
  void request(working(id), (signal) => call({ kind: 'shapes', cards }, signal), ({ shapes }) => setStudio(id, { shapes }))
}

export const makeFigure = (id: string, shape: Shape) => {
  const cards = get().doc!.advice?.studio?.[id]?.cards ?? []
  void request(working(id), async (signal) => ({ body: safe((await call({ kind: 'make', cards, shape }, signal)).body) }), (got) => propose(id, got, shape.title))
}

export function applyFix(id: string) {
  const doc = get().doc!
  const part = partOf(doc, id)
  const fix = doc.advice?.fixes?.[id]
  if (!part || !fix) return
  stopDrawing(fix)
  if (fix.items) {
    const words = bodiesOf(fix).some((b) => b.type !== 'figure')
    commit(placeFix(doc, id, fix.items, fix.versions), { part: id })
    setFix(id, { ...fix, done: true })
    return toast(words ? '選んだものを記事に入れました' : '図を下に足しました。文は変えていません', { undo })
  }
  commit(replaceBody(doc, id, fix.body, 'AIで直す前', fix.versions), { part: id })
  setFix(id, { ...fix, done: true })
  toast(part.draft ? '記事に入れました' : '案に置き換えました。前の文は「これまでの版」にあります', { undo })
}
/** 図の中身は変えずに、見た目だけをアプリに揃える。前の見た目は版に残る。 */
export function alignPart(id: string) {
  const doc = get().doc!
  const part = partOf(doc, id)
  if (part?.type !== 'figure') return
  commit(replaceBody(doc, id, { ...bodyOf(part), look: 'app' }, 'アプリの見た目に揃える前'), { part: id })
  toast('アプリの見た目に揃えました。前の見た目は「これまでの版」にあります', { undo })
}
export const dropFix = (id: string) => {
  stopDrawing(get().doc!.advice?.fixes?.[id])
  setFix(id)
}

/** 前の版に戻す。作りかけの図では、案どうしの中で戻す。 */
export function applyVersion(id: string, at: number) {
  const doc = get().doc!
  const part = partOf(doc, id)
  const fix = doc.advice?.fixes?.[id]
  if (part?.draft && fix) {
    const v = fix.versions[at]
    setFix(id, { ...fix, body: v.body, versions: [version(fix.body, '戻す前の案'), ...fix.versions.filter((x) => x !== v)].slice(0, KEEP) })
    return set({ peek: null })
  }
  const v = part?.versions?.[at]
  if (!part || !v) return
  const next = replaceBody(withParts(doc, doc.article!.parts.map((p) => (p.id === id ? { ...p, versions: p.versions!.filter((x) => x !== v) } : p))), id, v.body, '前の版に戻す前')
  commit(v.more ? insertParts(next, v.more, indexOf(next, id) + 1)[0] : next, { peek: null })
  toast('前の版に戻しました', { undo })
}

export function newFigure(id: string) {
  const doc = get().doc!
  const part = partOf(doc, id)!
  const cards = doc.plan?.chapters.find((c) => c.id === part.chapterId)?.cards.filter((c) => doc.cards[c]) ?? []
  commit(withParts(doc, doc.article!.parts.map((p) => (p.id === id ? { id, ...(p.chapterId && { chapterId: p.chapterId }), type: 'figure' as const, draft: true as const } : p))), { part: id, slash: null })
  setStudio(id, { cards })
}

// 画像 -------------------------------------------------------------------

/** 記事に入れる画像は、机の材料には足さない。 */
export async function addImages(files: File[], at: number, replace?: string) {
  const id = get().doc?.id
  for (const f of files) {
    try {
      const r = await api.importFile(f)
      const doc = get().doc
      if (doc?.id !== id || !doc?.article) return
      if (r.type !== 'image') {
        toast(`「${f.name}」は画像ではないので、記事には入れられません`, { tone: 'error' })
        continue
      }
      const body: Body = { type: 'image', imageId: r.id, text: [] }
      if (replace && partOf(doc, replace)) {
        commit(replaceBody(doc, replace, body, '画像を入れる前'), { part: replace })
        at = indexOf(get().doc!, replace) + 1
        replace = undefined
        continue
      }
      const [next, [made]] = insertParts(doc, [body], Math.min(at, doc.article.parts.length))
      commit(next, { part: made })
      at++
    } catch (e) {
      toast(e instanceof Error ? e.message : '画像を入れられませんでした', { tone: 'error' })
    }
  }
}
export const imagesIn = (list: FileList | undefined | null) => [...(list ?? [])].filter((f) => /^image\/(png|jpeg|gif|webp)$/.test(f.type))

// ブロックとあとで確かめること -------------------------------------------------

export function dropPart(id: string) {
  const doc = get().doc!
  const i = indexOf(doc, id)
  const next = removePart(doc, id)
  const near = next.article!.parts[Math.min(i, next.article!.parts.length - 1)]?.id ?? null
  commit(next, { part: near, slash: null, peek: null })
  toast('ブロックを消しました', { undo })
  return near
}

export const setTodos = (f: (t: Todo[]) => Todo[]) => commit(patchArticle(get().doc!, { todos: f(get().doc!.article!.todos) }))
export const addTodo = (text: string) => setTodos((t) => [...t, { id: uid(), text }])
