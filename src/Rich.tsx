import { createContext, memo, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Run } from '../shared/types'
import { allBold, norm, plain, safeHref, setLink, size, slice, toggleBold } from './article'
import { paint, parse, relabel, select, selection, type Label } from './richdom'
import { redo, undo } from './state'
import { composing, mod } from './ui'

/** 根拠の番号の付け方。並びが変わった時だけ作り直す。 */
export const Labels = createContext<Label>(() => [])

interface Field {
  el: HTMLElement
  runs: () => Run[]
  change: (runs: Run[], from: number, to: number) => void
  format: boolean
}
/** 今画面にある、直接書ける欄。太字とリンクの小さな帯から使う。 */
const fields = new Map<string, Field>()
export const fieldEl = (id: string) => fields.get(id)?.el

export function caretTo(id: string, at: number | 'start' | 'end'): boolean {
  const f = fields.get(id)
  if (!f) return false
  const n = at === 'start' ? 0 : at === 'end' ? size(f.runs()) : at
  select(f.el, n)
  f.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  return true
}

interface Props {
  id: string
  runs: Run[]
  label: string
  placeholder?: string
  className?: string
  /** 太字とリンクを使えるか。見出しと説明では使わない。 */
  format?: boolean
  onChange: (runs: Run[], el: HTMLElement) => void
  onKeyDown?: (e: React.KeyboardEvent, el: HTMLElement) => void
  onPaste?: (e: React.ClipboardEvent, el: HTMLElement) => void
  onFocus?: () => void
  onBlur?: () => void
}

/**
 * 直接書ける欄。中身のDOMはReactに任せず、データと違う時だけ描き直す。
 * 日本語の変換中は、データも画面も触らない。
 */
export const Rich = memo(function Rich({ id, runs, label, placeholder, className = '', format, onChange, onKeyDown, onPaste, onFocus, onBlur }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const ime = useRef(false)
  const labels = useContext(Labels)
  const now = useRef(runs)
  now.current = runs

  useLayoutEffect(() => {
    const el = ref.current!
    if (ime.current) return
    const shown = parse(el)
    if (JSON.stringify(shown) === JSON.stringify(runs) && el.childNodes.length) {
      el.toggleAttribute('data-empty', !runs.length)
      return relabel(el, labels)
    }
    const at = document.activeElement === el ? selection(el) : undefined
    paint(el, runs, labels)
    if (!at) return
    // 取り消しなどで外から変わった時は、変わった所の終わりにカーソルを置く。
    const [a, b] = [plain(shown), plain(runs)]
    let tail = 0
    while (a !== b && tail < Math.min(a.length, b.length) && a.at(-1 - tail) === b.at(-1 - tail)) tail++
    select(el, a === b ? Math.min(at.from, size(runs)) : size(runs) - tail)
  })

  useLayoutEffect(() => {
    const change = (next: Run[], from: number, to: number) => {
      onChange(next, ref.current!)
      select(ref.current!, from, to)
    }
    fields.set(id, { el: ref.current!, runs: () => now.current, change, format: !!format })
    return () => void fields.delete(id)
  })

  const read = () => {
    const el = ref.current!
    const next = parse(el)
    el.toggleAttribute('data-empty', !next.length)
    if (JSON.stringify(next) !== JSON.stringify(now.current)) onChange(next, el)
  }
  return (
    <div
      ref={ref}
      className={`rich ${className}`}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      data-rich={id}
      data-placeholder={placeholder}
      spellCheck={false}
      onFocus={onFocus}
      onBlur={onBlur}
      onCompositionStart={() => (ime.current = true)}
      onCompositionEnd={() => {
        ime.current = false
        read()
      }}
      onInput={() => !ime.current && read()}
      onDragStart={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (composing(e)) return
        const el = ref.current!
        if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'b') {
          e.preventDefault()
          if (format) bold(id)
          return
        }
        if ((e.metaKey || e.ctrlKey) && /^[iu]$/i.test(e.key)) return e.preventDefault()
        onKeyDown?.(e, el)
        if (e.defaultPrevented || e.key !== 'Enter') return
        // 改行は、ブラウザに段落を作らせず、一つの文字として入れる。
        e.preventDefault()
        insert(id, [{ t: '\n' }])
      }}
      onPaste={(e) => onPaste?.(e, ref.current!)}
      onBeforeInput={(e) => {
        const type = (e.nativeEvent as InputEvent).inputType
        if (type === 'historyUndo' || type === 'historyRedo') {
          e.preventDefault()
          if (type === 'historyUndo') undo()
          else redo()
        }
      }}
    />
  )
})

/** カーソルの所へ入れる。選んでいれば置き換える。 */
export function insert(id: string, runs: Run[]) {
  const f = fields.get(id)
  const at = f && selection(f.el)
  if (!f || !at) return
  const now = f.runs()
  const to = at.from + size(norm(runs))
  f.change(norm([...slice(now, 0, at.from), ...runs, ...slice(now, at.to)]), to, to)
}

function bold(id: string) {
  const f = fields.get(id)
  const at = f && selection(f.el)
  if (!f || !at) return
  // 選んでいない時は、これから書く文字を太字にする。
  if (at.from === at.to) return void document.execCommand('bold')
  f.change(toggleBold(f.runs(), at.from, at.to), at.from, at.to)
}

export function link(id: string, href: string): boolean {
  const f = fields.get(id)
  const at = f && selection(f.el)
  if (!f?.format || !at || at.from === at.to) return false
  f.change(setLink(f.runs(), at.from, at.to, href), at.from, at.to)
  return true
}

interface Spot {
  id: string
  from: number
  to: number
  rect: DOMRect
  href?: string
  bold: boolean
}

/** カーソルのあるリンクの、始まりと終わり */
function around(runs: Run[], at: number): { from: number; to: number; href: string } | undefined {
  let n = 0
  for (const r of runs) {
    const end = n + (r.c ? 1 : r.t!.length)
    if (r.a && at > n && at < end) return { from: n, to: end, href: r.a }
    n = end
  }
}

/** 選んだ文字の上に出る、太字とリンクの帯 */
export function Bubble() {
  const [at, setAt] = useState<Spot | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let down = false
    const look = () => {
      if (down || ref.current?.contains(document.activeElement)) return
      const s = getSelection()
      const el = s?.rangeCount ? (s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode?.parentElement)?.closest<HTMLElement>('.rich') : undefined
      const f = el && document.activeElement === el ? fields.get(el.dataset.rich!) : undefined
      const pos = f?.format ? selection(f.el) : undefined
      if (!f || !pos) return setAt(null)
      const inside = pos.from === pos.to ? around(f.runs(), pos.from) : undefined
      const picked = slice(f.runs(), pos.from, pos.to)
      if (!inside && !plain(picked).trim()) return setAt(null)
      setUrl(null)
      const rect = s!.getRangeAt(0).getBoundingClientRect()
      setAt({ id: el!.dataset.rich!, from: pos.from, to: pos.to, ...inside, href: inside?.href ?? picked.find((r) => r.a)?.a, rect, bold: allBold(picked) })
    }
    const onDown = (e: PointerEvent) => (down = !ref.current?.contains(e.target as Node))
    const onUp = () => {
      down = false
      setTimeout(look)
    }
    const hide = (e: Event) => !ref.current?.contains(e.target as Node) && setAt(null)
    document.addEventListener('selectionchange', look)
    addEventListener('pointerdown', onDown, true)
    addEventListener('pointerup', onUp, true)
    addEventListener('scroll', hide, true)
    return () => {
      document.removeEventListener('selectionchange', look)
      removeEventListener('pointerdown', onDown, true)
      removeEventListener('pointerup', onUp, true)
      removeEventListener('scroll', hide, true)
    }
  }, [])
  if (!at) return null
  const f = fields.get(at.id)
  const back = () => {
    setUrl(null)
    if (f) select(f.el, at.from, at.to)
  }
  const apply = (href?: string) => {
    setUrl(null)
    setAt(null)
    f?.change(setLink(f.runs(), at.from, at.to, href), at.from, at.to)
  }
  const good = safeHref(url && !/^[a-z]+:/i.test(url) ? `https://${url}` : url)
  const wide = url === null ? 200 : 380
  return (
    <div ref={ref} className="bubble" role="toolbar" aria-label="文字の形"
      style={{ left: Math.max(8, Math.min(at.rect.left + at.rect.width / 2 - wide / 2, innerWidth - wide - 8)), top: at.rect.top > 124 ? at.rect.top - 58 : at.rect.bottom + 8 }}
      onMouseDown={(e) => !(e.target instanceof HTMLInputElement) && e.preventDefault()}
    >
      {url === null ? (
        <>
          {at.from !== at.to && <button type="button" aria-pressed={at.bold} title={`太字 ${mod}B`} onClick={() => bold(at.id)}><b>太字</b></button>}
          <button type="button" aria-pressed={!!at.href} onClick={() => setUrl(at.href ?? '')}>{at.href ? 'リンクを直す' : 'リンク'}</button>
          {at.href && <a href={at.href} target="_blank" rel="noreferrer" title={at.href}>開く</a>}
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (good) apply(good) }}>
          <input autoFocus aria-label="リンク先のURL" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (composing(e) && e.key === 'Enter') e.preventDefault()
              if (e.key === 'Escape') back()
            }}
          />
          {at.href && <button type="button" onClick={() => apply()}>外す</button>}
          <button disabled={!good}>決める</button>
        </form>
      )}
    </div>
  )
}
