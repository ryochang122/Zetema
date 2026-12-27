import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './icons'

/** 日本語の変換を確定するEnterを、決定として扱わない。 */
export const composing = (e: { nativeEvent?: Event; isComposing?: boolean; keyCode?: number }) => {
  const n = (e.nativeEvent ?? e) as KeyboardEvent
  return n.isComposing || n.keyCode === 229
}

export const mac = /Mac|iPhone|iPad/.test(navigator.platform)
export const mod = mac ? '⌘' : 'Ctrl '

export interface Item {
  label: string
  hint?: string
  /** 下に添える説明 */
  sub?: string
  run: () => void
  danger?: boolean
  on?: boolean
  gap?: boolean
}
/** メニューを出す所。ボタンの下か、押した点。 */
export type Anchor = HTMLElement | { x: number; y: number }

/** gripを渡すと、押せばメニュー、つかめば動かせるボタンになる。 */
export function MenuButton({ label, items, icon = 'more', grip, text }: { label: string; text?: ReactNode; items: () => Item[]; icon?: IconName; grip?: { ref: (el: HTMLElement | null) => void; listeners?: object } }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={(el) => {
          btn.current = el
          grip?.ref(el)
        }}
        type="button"
        className={text ? 'btn small text' : `icon-btn${grip ? ' grip' : ''}`}
        aria-label={label}
        title={grip ? 'つかんで動かす。押すと操作を選べる' : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        onPointerDown={(e) => e.stopPropagation()}
        {...grip?.listeners}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(!open)
        }}
      >
        {text ?? <Icon name={icon} />}
      </button>
      {open && (
        <Menu
          anchor={btn.current!}
          label={label}
          items={items()}
          close={(back) => {
            setOpen(false)
            if (back) btn.current?.focus()
          }}
        />
      )}
    </>
  )
}

export function Menu({ anchor, items, close, label }: { anchor: Anchor; items: Item[]; close: (back: boolean) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  useLayoutEffect(() => {
    const m = ref.current!
    if (!(anchor instanceof HTMLElement)) {
      setPos({ left: Math.max(8, Math.min(anchor.x, innerWidth - m.offsetWidth - 8)), top: Math.max(8, Math.min(anchor.y, innerHeight - m.offsetHeight - 8)) })
      m.querySelector('button')?.focus()
      return
    }
    const a = anchor.getBoundingClientRect()
    setPos({
      // 説明の付いた幅の広いメニューは、左をそろえて、ボタンの下の欄に収める。
      left: Math.max(8, Math.min(m.querySelector('small') ? a.left : a.right - m.offsetWidth, innerWidth - m.offsetWidth - 8)),
      top: a.bottom + m.offsetHeight + 8 > innerHeight ? Math.max(8, a.top - m.offsetHeight - 4) : a.bottom + 4,
    })
    m.querySelector('button')?.focus()
  }, [anchor])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node) && !(anchor instanceof HTMLElement && anchor.contains(e.target as Node))) close(false)
    }
    addEventListener('pointerdown', down, true)
    return () => removeEventListener('pointerdown', down, true)
  })
  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={label}
      style={pos}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        const all = [...ref.current!.querySelectorAll('button')]
        const i = all.indexOf(document.activeElement as HTMLButtonElement)
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault()
          close(true)
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus()
        }
      }}
    >
      {items.map((it, i) => (
        <button
          key={i}
          type="button"
          role={it.on === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={it.on}
          className={`${it.danger ? 'danger' : ''}${it.gap ? ' gap' : ''}`}
          onClick={() => {
            close(false)
            it.run()
          }}
        >
          <span className="menu-label">{it.label}{it.sub && <small>{it.sub}</small>}</span>
          {it.on && <Icon name="check" size={16} />}
          {it.hint && <kbd>{it.hint}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  )
}

export function Dialog({ label, close, children, className = '' }: { label: string; close: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    ref.current?.showModal()
    return () => back?.focus?.({ preventScroll: true })
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={`dialog ${className}`}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      {children}
    </dialog>
  )
}

/**
 * 欄の幅を変えて折り返しが変わっても、読んでいた場所を見失わないようにする。
 * itemsは、場所の目印にする要素。endを渡すと、一番下を見ている間は一番下のままにする。
 */
export function useKeepPlace(ref: RefObject<HTMLElement | null>, items: string, end?: RefObject<boolean>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let width = el.clientWidth
    let mark: { el: Element; at: number; gap: number } | null = null
    const note = () => {
      // 幅が変わった直後の位置は、合わせ直す前のずれた位置なので覚えない。
      if (el.clientWidth !== width) return
      if (end) end.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
      mark = null
      if (el.scrollTop <= 0) return
      const box = el.getBoundingClientRect()
      for (const y of [4, 24, 48]) {
        const hit = document.elementFromPoint(box.left + el.clientWidth / 2, box.top + y)?.closest(items)
        if (!hit || !el.contains(hit)) continue
        const r = hit.getBoundingClientRect()
        // 段落の隙間が一番上にある時は、隙間の大きさをそのまま保つ。
        mark = { el: hit, at: Math.max(0, box.top - r.top) / r.height, gap: Math.max(0, r.top - box.top) }
        return
      }
    }
    const o = new ResizeObserver(() => {
      width = el.clientWidth
      if (end?.current) el.scrollTop = el.scrollHeight
      else if (mark?.el.isConnected) {
        const r = mark.el.getBoundingClientRect()
        el.scrollTop += r.top + mark.at * r.height - mark.gap - el.getBoundingClientRect().top
      }
    })
    o.observe(el)
    el.addEventListener('scroll', note, { passive: true })
    return () => {
      o.disconnect()
      el.removeEventListener('scroll', note)
    }
  }, [ref, items, end])
}

/** その場で書き直す一行。Enterとフォーカスが外れた時に決め、Escでやめる。doneには、やめた時はnullを渡す。 */
export function InlineEdit({ value, label, className = '', placeholder, done }: { value: string; label: string; className?: string; placeholder?: string; done: (text: string | null, byKey: boolean) => void }) {
  const [text, setText] = useState(value)
  const ended = useRef(false)
  const end = (v: string | null, byKey: boolean) => {
    if (ended.current) return
    ended.current = true
    done(v, byKey)
  }
  return (
    <input
      autoFocus
      className={`inline-edit ${className}`}
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => end(text, false)}
      onKeyDown={(e) => {
        if (composing(e) || (e.key !== 'Enter' && e.key !== 'Escape')) return
        // 決めた後に移るボタンを、同じEnterで押してしまわないようにする。
        e.preventDefault()
        end(e.key === 'Enter' ? text : null, true)
      }}
    />
  )
}

/** 中の文の長さに合わせて伸びる入力欄 */
export function AutoText({ value, onChange, ...rest }: Omit<React.ComponentProps<'textarea'>, 'onChange'> & { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const grow = () => {
    const el = ref.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }
  useLayoutEffect(grow, [value])
  // 欄の幅を変えると折り返しが変わるので、高さを合わせ直す。
  useEffect(() => {
    let width = ref.current!.clientWidth
    const o = new ResizeObserver(() => {
      if (ref.current?.clientWidth === width) return
      width = ref.current!.clientWidth
      grow()
    })
    o.observe(ref.current!)
    return () => o.disconnect()
  }, [])
  return <textarea ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
}
