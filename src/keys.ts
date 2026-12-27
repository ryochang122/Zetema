import { flushSync } from 'react-dom'
import { INBOX } from '../shared/types'
import { cycleKind } from './CardView'
import { duplicatePart, indexOf } from './article'
import { addAt, enter, pasteAt, pick, shift, step } from './Blocks'
import * as cv from './canvas'
import { clear, copy, copyOut, cutLines, nudge, pasteIn, pick as pickCards, pickAll, startJoin, join, think } from './boarddo'
import { setSpace } from './grab'
import { near, shift as shiftCard } from './gist'
import { nearest } from './links'
import { cellAt, isTable, tableEdge, tableNear, tableShift } from './tabledesk'
import * as m from './model'
import { askClip, placeCheck, stepBlock } from './Reader'
import {
  foldAt, boarding, commit, get, openBoard, importFiles, importUrl, moveTo, newChapter, newMemo, newQuestion, openOut, setDest, setView, openSource, cellNow, goCell, pasteGrid, place, placeClip, redo, remove, reveal, set, tabHash, targets, tellLoose, undo, VIEWS, newTalk, } from './state'
import { swapRead } from './ReadView'
import { DESTS } from './out'
import { dropPost, nextOut, shiftPost, stepPost } from './OutView'
import { lookAt } from './RecastView'
import { moveTile } from './Articles'
import { archive, askDelete, desks, restore, setDesks } from './desks'
import { togglePick } from './Home'
import { dropPart } from './writing'

const DIR: Record<string, m.Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
const turn = (dir: 1 | -1) => setView(VIEWS[(VIEWS.indexOf(get().view === 'read' || get().view === 'out' ? 'article' : get().view) + dir + VIEWS.length) % VIEWS.length])
const typing = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('input:not([type=checkbox]), textarea, select, [contenteditable]')

export function onKey(e: KeyboardEvent) {
  const s = get()
  if (e.isComposing || e.keyCode === 229 || s.dragging.length) return
  const cmd = e.metaKey || e.ctrlKey
  const plan = s.view === 'plan'
  const act = (f: () => void) => {
    e.preventDefault()
    f()
  }
  if (cmd && e.key.toLowerCase() === 'k') return act(() => set({ panel: s.panel === 'palette' ? null : 'palette' }))
  if (!s.doc) return onHomeKey(e, act)
  if (s.view === 'read') return onReadKey(e, act)
  if (s.view === 'article') return onArticleKey(e, act)
  if (s.view === 'out') return onOutKey(e, act)
  if (s.panel || typing(e.target)) return
  if (cmd && e.key.toLowerCase() === 'z') return act(e.shiftKey ? redo : undo)
  const digit = e.shiftKey && !cmd && !e.altKey && s.clip ? /^Digit([1-5])$/.exec(e.code)?.[1] : undefined
  if (digit) return act(() => placeCheck(Number(digit)))
  if (boarding() && onBoardKey(e, act)) return
  const table = !plan && isTable(s.doc)
  const here = table ? cellNow() : undefined
  if (table && (e.key === 'Home' || e.key === 'End') && !e.altKey && !document.activeElement?.closest('.reader, .chat, .rail')) {
    const to = tableEdge(s.doc, here ?? s.focus, e.key === 'End', cmd)
    return act(() => { if (to) goCell(to) })
  }
  if (cmd) return

  const dir = DIR[e.key]
  if (dir && e.altKey) return act(() => {
    const id = plan && m.chapterOfKey(s.focus) ? s.focus : targets()[0]
    if (!id) return
    const was = get().doc!
    const next = plan ? m.planNudge(was, id, dir) : isTable(was) ? tableShift(was, id, dir) : shiftCard(was, id, dir, s.opened, s.flats)
    commit(next, { focus: id })
    if (!plan) tellLoose(was, next)
    requestAnimationFrame(() => reveal(id))
  })
  if (e.altKey) return

  // ボタンにいる時のEnterとSpaceは、そのボタンを押す操作のままにする。
  const button = e.target instanceof HTMLElement && !!e.target.closest('button, a, [type=checkbox]')
  if (button && (e.key === 'Enter' || e.key === ' ')) return

  if (dir && !(s.reader && document.activeElement?.closest('.reader'))) return act(() => {
    const next = plan ? m.planNeighbor(s.doc!, s.focus, dir) : table ? tableNear(s.doc!, here ?? s.focus, dir) : near(s.doc!, s.focus, dir, s.opened, s.flats)
    if (!next) return
    if (table && !s.doc!.cards[next]) return goCell(next)
    const selected = e.shiftKey ? [...new Set([...s.selected, ...(s.focus ? [s.focus] : []), next])].filter((id) => s.doc!.cards[id]) : []
    set({ focus: next, selected })
    reveal(next)
  })

  const n = /^[0-9]$/.test(e.key) ? Number(e.key) : -1
  if (n >= 0) {
    const col = n === 0 ? (plan ? m.UNUSED : INBOX) : (plan ? s.doc.plan?.chapters : s.doc.questions)?.[n - 1]?.id
    if (!col) return
    return act(() => (s.clip ? placeClip(col) : moveTo(col)))
  }

  switch (e.key) {
    case 'j': case 'J': if (s.reader) act(() => stepBlock(1)); return
    case 'k': case 'K': if (s.reader) act(() => stepBlock(-1)); return
    case 't': case 'T': return act(() => (s.clip ? set({ clipKind: s.clipKind === 'fact' ? 'view' : 'fact' }) : cycleKind()))
    case 'a': case 'A': return act(() => {
      if (s.clip) return askClip()
      if (!s.selected.length && !s.reader) set({ selected: targets() })
      // 会話の欄は広げる方にあるので、選んだ材料を持って移る。
      if (plan) setView('desk')
      if (s.flow) flushSync(() => set({ flow: false }))
      document.getElementById('ask')?.focus()
    })
    case 'c': case 'C': if (!plan) act(newTalk); return
    case 'n': case 'N': return act(() => {
      if (!here) return newMemo()
      const { q, row } = cellAt(s.doc!, here)
      newMemo(q, row ? [row] : [])
    })
    case 'q': case 'Q': return act(() => (plan ? newChapter() : newQuestion()))
    case 's': case 'S': return act(() => turn(e.shiftKey ? -1 : 1))
    case 'r': case 'R': return act(() => set({ panel: 'add' }))
    case 'p': case 'P': return act(() => dispatchEvent(new Event('edit-premises')))
    case 'o': case 'O': return act(() => {
      const [id] = targets()
      if (id) openSource(get().doc!.cards[id])
    })
    case 'w': case 'W': if (!plan && s.focus) act(() => foldAt(s.focus!)); return
    case '?': return act(() => set({ panel: 'help' }))
    case 'Enter': if (s.focus) act(() => set({ editing: s.focus })); return
    case ' ': if (s.focus && s.doc.cards[s.focus]) act(() => set({ selected: s.selected.includes(s.focus!) ? s.selected.filter((x) => x !== s.focus) : [...s.selected, s.focus!] })); return
    case 'Backspace': case 'Delete': return act(() => remove())
    case 'Escape':
      if (s.clip) getSelection()?.removeAllRanges(), set({ clip: null })
      else if (s.selected.length) set({ selected: [] })
      else if (s.reader) set({ reader: null })
      return
  }
}

/**
 * 問いの板。ホワイトボードのアプリに共通のキーに合わせる。処理した時と、机のキーに渡さない時はtrueを返す。
 * 矢印は選んだ材料を動かす。材料を移るのはTabと、何も選んでいない時の矢印。
 */
function onBoardKey(e: KeyboardEvent, act: (f: () => void) => void): boolean {
  const s = get()
  const doc = s.doc!
  const el = e.target instanceof HTMLElement ? e.target : null
  // 資料や会話の欄にいる間は、その欄の操作のままにする。
  const outside = !!el?.closest('.chat, .rail, .reader, .top')
  const cmd = e.metaKey || e.ctrlKey
  const k = e.key.toLowerCase()
  const done = (f: () => void) => (act(f), true)
  if (cmd) {
    if (outside && k !== '0' && k !== '=' && k !== '-') return true
    if (k === 'a') return done(pickAll)
    if (k === 'd') return done(() => copy())
    if (k === 'c' && s.selected.length && getSelection()?.isCollapsed !== false) return done(copyOut)
    if (k === '=' || k === '+' || k === ';') return done(() => cv.zoomStep(1))
    if (k === '-') return done(() => cv.zoomStep(-1))
    if (k === '0') return done(() => cv.zoomTo(1))
    return true
  }
  if (e.shiftKey && (e.code === 'Digit1' || e.key === '!')) return done(() => cv.look())
  if (e.shiftKey && (e.code === 'Digit2' || e.key === '"' || e.key === '@')) return done(() => cv.look(s.selected.length ? s.selected : undefined))
  const button = !!el?.closest('button, a')
  if (e.key === ' ' && !button && !outside) return done(() => !e.repeat && setSpace(true))
  const dir = DIR[e.key]
  if (dir && !outside) return done(() => {
    if (s.selected.length && !s.linking && !e.altKey) {
      const n = e.shiftKey ? 48 : 8
      return nudge(dir === 'left' ? -n : dir === 'right' ? n : 0, dir === 'up' ? -n : dir === 'down' ? n : 0)
    }
    const from = s.focus && doc.cards[s.focus] ? cv.boxOf(s.focus) : null
    const next = from ? nearest(from, cv.placed().filter((id) => id !== s.focus).map((id) => [id, cv.boxOf(id)]), dir) : cv.placed()[0]
    if (!next) return
    if (s.linking) set({ focus: next })
    else pickCards([next])
    document.querySelector<HTMLElement>(`[data-spot="${next}"] > .card`)?.focus({ preventScroll: true })
    cv.show([next])
  })
  if (e.altKey) return true
  if (button && e.key === 'Enter') return true
  switch (k) {
    case 'n': return done(() => think())
    case 'l': return done(startJoin)
    case 'f': return done(() => set({ flow: !s.flow }))
    case 'p': return done(() => { openBoard(null); requestAnimationFrame(() => dispatchEvent(new Event('edit-premises'))) })
    case 'enter':
      if (s.linking && s.focus && !s.linking.includes(s.focus)) return done(() => join(s.linking!, s.focus!))
      if (s.lines.length === 1) return done(() => set({ labeling: s.lines[0] }))
      if (s.selected.length === 1) return done(() => set({ editing: s.selected[0], focus: s.selected[0] }))
      return true
    case 'backspace': case 'delete':
      return done(() => (s.lines.length ? cutLines() : s.selected.length && remove(s.selected)))
    case 'escape':
      if (s.clip) return false
      return done(() => {
        if (s.linking) set({ linking: null })
        else if (s.lines.length || s.selected.length || s.trace) clear()
        else if (s.beside) set({ beside: null })
        else if (s.reader) set({ reader: null })
        // 何も選んでいない時は何もしない。続けて押しても、板から出てしまわないようにする。
      })
  }
  // 数字、T、A、O、R、Q、Sは、机と同じ動きをする。
  return false
}

/** 並びや形が変わった後も、キーで続けられるように、同じ問いか隣の問いへ戻す。 */
const refocus = (id: string) => setTimeout(() => document.querySelector<HTMLElement>(`[data-desk="${id}"] > [data-go]`)?.focus({ preventScroll: true }), 60)

/** 最初の画面。矢印で項目を移り、Enterはリンクの動きのまま開く。 */
function onHomeKey(e: KeyboardEvent, act: (f: () => void) => void) {
  const s = get()
  if (s.panel || desks().asking || typing(e.target)) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && s.toast?.undo) return act(() => { const { undo } = get().toast!; set({ toast: null }); undo!() })
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.target instanceof HTMLElement && e.target.closest('[role=menu], [role=radiogroup]')) return
  const dir = DIR[e.key]
  if (dir) return act(() => moveTile(dir))
  const { picked } = desks()
  if (e.key === 'Escape' && picked) return act(() => setDesks({ picked: null }))
  const row = e.target instanceof HTMLElement && e.target.matches('[data-go]') ? e.target.closest<HTMLElement>('[data-desk]') : null
  if (row) {
    const id = row.dataset.desk!
    const all = [...document.querySelectorAll<HTMLElement>('[data-desk]')].map((el) => el.dataset.desk!)
    if (e.key === ' ') return act(() => { togglePick(id, all, e.shiftKey); refocus(id) })
    if (e.key === 'e' || e.key === 'E') return act(() => { const ids = picked?.size ? [...picked] : [id]; void (s.home === 'trash' ? restore(ids) : archive(ids, s.home === 'inquiries')) })
    if ((e.key === 'Backspace' || e.key === 'Delete') && s.home !== 'trash' && !picked) return act(() => void askDelete(id))
  }
  switch (e.key) {
    case '/': case '／': return act(() => document.querySelector<HTMLInputElement>('.home input.big')?.focus())
    case 's': case 'S': return act(() => (location.hash = s.home === 'articles' ? '' : 'articles'))
    case '?': return act(() => set({ panel: 'help' }))
  }
}

/** 記事を読む表示。矢印とSpaceは、読み進める動きのままにする。 */
function onReadKey(e: KeyboardEvent, act: (f: () => void) => void) {
  const s = get()
  if (s.panel || typing(e.target)) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') return act(e.shiftKey ? redo : undo)
  if (e.metaKey || e.ctrlKey || e.altKey) return
  switch (e.key) {
    case 'e': case 'E': return act(swapRead)
    case 'x': case 'X': return act(() => openOut())
    case 's': case 'S': return act(() => turn(e.shiftKey ? -1 : 1))
    case 'o': case 'O': if (s.cite && s.doc!.cards[s.cite]) act(() => openSource(s.doc!.cards[s.cite!])); return
    case '?': return act(() => set({ panel: 'help' }))
    case 'Escape':
      if (s.reader) set({ reader: null })
      else if (s.cite) set({ cite: null })
      else location.hash = tabHash(s.home)
  }
}

/** 書き出す画面。Cで次のコピーに進み、数字で先を選ぶ。 */
function onOutKey(e: KeyboardEvent, act: (f: () => void) => void) {
  const s = get()
  if (s.panel) return
  const cmd = e.metaKey || e.ctrlKey
  const el = e.target instanceof HTMLElement ? e.target : null
  const post = el?.closest<HTMLElement>('[data-post]')?.dataset.post
  const inside = !!el?.closest('.out')
  if (cmd && e.key.toLowerCase() === 'z' && (inside || !typing(el))) return act(e.shiftKey ? redo : undo)
  if (post && e.altKey && !cmd && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return act(() => shiftPost(post, e.key === 'ArrowUp' ? -1 : 1))
  if (typing(el)) {
    if (e.key === 'Escape') act(() => { el!.blur(); if (post) el!.closest<HTMLElement>('[data-post]')!.focus() })
    return
  }
  if (cmd || e.altKey || el?.closest('[role=menu]')) return
  if (el?.closest('button, a') && (e.key === 'Enter' || e.key === ' ')) return
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && document.querySelector('[data-post]')) return act(() => stepPost(e.key === 'ArrowUp' ? -1 : 1))
  const dest = DESTS[Number(e.key) - 1]
  if (dest) return act(() => setDest(dest))
  switch (e.key) {
    case 'Enter': if (post) act(() => el!.querySelector('textarea')?.focus()); return
    case 'Backspace': case 'Delete': if (post) act(() => dropPost(post)); return
    case 'c': case 'C': return act(nextOut)
    case 's': case 'S': return act(() => turn(e.shiftKey ? -1 : 1))
    case '?': return act(() => set({ panel: 'help' }))
    case 'Escape': return act(() => setView(s.from))
  }
}

/** 記事では、書いている間は修飾キーの付いた操作だけを受ける。ブロックを選んでいる間は、矢印と一文字の操作も効く。 */
function onArticleKey(e: KeyboardEvent, act: (f: () => void) => void) {
  const s = get()
  if (s.panel || !s.doc) return
  const reviewing = s.look !== null
  const cmd = e.metaKey || e.ctrlKey
  const el = e.target instanceof HTMLElement ? e.target : null
  const inside = el?.closest<HTMLElement>('.article')
  const writing = typing(el)
  const id = el?.closest<HTMLElement>('[data-part]')?.dataset.part ?? (writing ? null : s.part)
  // 記事の文は、欄ごとではなく記事の取り消しにまとめる。右の入力欄では、その欄の取り消しのままにする。
  if (cmd && e.key.toLowerCase() === 'z' && (inside || !writing)) return act(e.shiftKey ? redo : undo)
  if (s.doc.article && id) {
    if (cmd && e.key.toLowerCase() === 'd') return act(() => {
      if (get().doc!.article!.parts[indexOf(get().doc!, id)]?.type === 'sources') return
      const [next, made] = duplicatePart(get().doc!, id)
      commit(next)
      pick(made)
    })
    if (e.altKey && !cmd && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return act(() => shift(id, e.key === 'ArrowUp' ? -1 : 1))
    if (writing && e.key === 'Escape') return act(() => pick(id))
  }
  if (writing) {
    if (e.key === 'Escape') act(() => el!.blur())
    return
  }
  if (cmd || e.altKey) return
  if (el?.closest('button, a, [type=checkbox]') && (e.key === 'Enter' || e.key === ' ')) return
  const reading = !!s.reader && !!document.activeElement?.closest('.reader')
  if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !reading && !reviewing) {
    const to = step(s.part, e.key === 'ArrowUp' ? -1 : 1)
    if (to) act(() => pick(to))
    return
  }
  switch (e.key) {
    case 'Enter': if (s.part) act(() => enter(s.part!)); return
    case 'Backspace': case 'Delete': if (s.part) act(() => { const near = dropPart(s.part!); if (near) pick(near) }); return
    case '/': case '／': if (s.doc.article && !reviewing) act(() => addAt(s.part ? indexOf(s.doc!, s.part) + 1 : s.doc!.article!.parts.length)); return
    case 'j': case 'J': if (s.reader) act(() => stepBlock(1)); return
    case 'k': case 'K': if (s.reader) act(() => stepBlock(-1)); return
    case 'a': case 'A': return act(() => document.getElementById('ask')?.focus())
    case 's': case 'S': return act(() => turn(e.shiftKey ? -1 : 1))
    case 'e': case 'E': if (s.doc.article && !reviewing) act(swapRead); return
    case 'x': case 'X': if (s.doc.article && !reviewing) act(() => openOut()); return
    case 'r': case 'R': return act(() => set({ panel: 'add' }))
    case 'p': case 'P': return act(() => dispatchEvent(new Event('edit-premises')))
    case 'o': case 'O': if (s.cite && s.doc.cards[s.cite]) act(() => openSource(s.doc!.cards[s.cite!])); return
    case '?': return act(() => set({ panel: 'help' }))
    case 'Escape':
      if (s.clip) getSelection()?.removeAllRanges(), set({ clip: null })
      else if (s.reader) set({ reader: null })
      else if (reviewing) lookAt(null)
      else pick(null)
  }
}

export function onPaste(e: ClipboardEvent) {
  const s = get()
  if (!s.doc || s.panel || s.view === 'read' || s.view === 'out' || typing(e.target)) return
  if (s.view === 'article') {
    if (!s.doc.article || !e.clipboardData || s.look !== null) return
    if (pasteAt(e.clipboardData, s.part ? indexOf(s.doc, s.part) + 1 : s.doc.article.parts.length)) e.preventDefault()
    return
  }
  const files = [...(e.clipboardData?.files ?? [])]
  const text = e.clipboardData?.getData('text/plain').trim() ?? ''
  if (!files.length && !text) return
  e.preventDefault()
  if (files.length) void importFiles(files)
  else if (boarding() && pasteIn(text)) return
  // 表の左上は空のことが多いので、前の空白を落とさずに渡す。
  else if (pasteGrid(e.clipboardData!.getData('text/plain'))) return
  else if (m.isUrl(text)) void importUrl(text)
  else place([{ kind: 'memo', text }])
}
