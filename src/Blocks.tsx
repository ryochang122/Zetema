import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { KINDS, type Body, type Fix, type Part, type PartType, type Run } from '../shared/types'
import { api } from './api'
import {
  blank, convert, duplicatePart, editPart, indexOf, insertParts, isEmpty, mergeBack, movePart, norm, partOf, plain, removePart, shortcut, size, slice, splitPart, textOf, TEXTUAL, TYPE_NAME, withParts, words,
} from './article'
import { Cites, Figure, OddNumbers, SourceList, Still } from './Figure'
import { readPaste } from './paste'
import { caretTo, fieldEl, insert, link, Rich } from './Rich'
import { atEdge, selection } from './richdom'
import { commit, get, reveal, set, useS, write } from './state'
import { Table } from './Table'
import { AutoText, MenuButton, type Item } from './ui'
import { addImages, alignPart, applyFix, applyVersion, askShapes, dropFix, dropPart, drawing, drawItem, imagesIn, pickItem, makeFigure, newFigure, putSources, setStudio, working, writeChapters } from './writing'
import { Waiting } from './Waiting'

const doc = () => get().doc!

// 行き来 -------------------------------------------------------------------

/** ブロックそのものを選ぶ。文は書かず、矢印で動かしたり消したりできる。 */
export function pick(id: string | null) {
  set({ part: id, cite: null, slash: null })
  if (!id) return void (document.activeElement as HTMLElement | null)?.blur()
  document.querySelector<HTMLElement>(`[data-part="${id}"]`)?.focus({ preventScroll: true })
  reveal(`b:${id}`)
}

/** 中に入って書き始める。書く欄がないブロックは、ブロックごと選ぶ。 */
export function enter(id: string, at: 'start' | 'end' | number = 'end') {
  const p = partOf(doc(), id)
  if (!p) return
  if (p.type === 'table' && at !== 'start') {
    if (caretTo(`${id}:${p.rows!.length - 1}:0`, 'end')) return
  } else if (p.type === 'table') {
    if (caretTo(`${id}:0:0`, 'end')) return
  } else if (p.type === 'code') {
    const t = document.querySelector<HTMLTextAreaElement>(`[data-part="${id}"] textarea`)
    if (t) {
      t.focus()
      const n = at === 'start' ? 0 : t.value.length
      return t.setSelectionRange(n, n)
    }
  } else if ((TEXTUAL.has(p.type) || p.type === 'sources') && caretTo(id, at)) return
  pick(id)
}

export function step(id: string | null, dir: 1 | -1): string | undefined {
  const parts = doc().article?.parts ?? []
  return parts[id ? parts.findIndex((p) => p.id === id) + dir : dir > 0 ? 0 : parts.length - 1]?.id
}

export function shift(id: string, dir: 1 | -1) {
  const i = indexOf(doc(), id)
  const el = document.activeElement as HTMLElement | null
  const rich = el?.closest<HTMLElement>('.rich')
  const at = rich && selection(rich)
  commit(movePart(doc(), id, i + dir))
  // 並べ替えで要素が動いてフォーカスが外れた時は、同じ所へ戻す。
  if (rich && at && document.activeElement !== rich) caretTo(rich.dataset.rich!, at.from)
  requestAnimationFrame(() => reveal(`b:${id}`))
}

/** ブロックを足して、すぐに種類を選べるようにする。 */
export function addAt(i: number, slash = true) {
  const [next, [id]] = insertParts(doc(), [blank('p')], i)
  write(next, '', { slash: slash ? id : null, part: id, cite: null })
  enter(id, 'start')
}

export function setType(id: string, type: PartType, level?: 2 | 3) {
  const p = partOf(doc(), id)
  if (!p) return
  if (type === 'figure') return newFigure(id)
  // 一覧は記事に一つだけ。すでにあれば、そこへ移る。
  if (type === 'sources' && doc().article!.parts.some((x) => x.type === 'sources')) {
    write(isEmpty(p) ? removePart(doc(), id) : doc(), '', { slash: null, part: null })
    return putSources()
  }
  const body = convert(p, type, level)
  const next = type === 'image' ? blank('image') : type === 'table' && isEmpty(p) ? blank('table') : type === 'sources' ? blank('sources') : body
  const { chapterId, versions } = p
  write(withParts(doc(), doc().article!.parts.map((x) => (x.id === id ? { id, ...next, ...(chapterId && { chapterId }), ...(versions && { versions }) } : x))), '', { slash: null, part: id })
  enter(id, type === 'table' ? 'start' : 'end')
}

// 種類を選ぶ一覧 --------------------------------------------------------------

const KINDS_TO_ADD: { label: string; hint: string; words: string; type: PartType; level?: 2 | 3 }[] = [
  { label: '文章', hint: '', words: 'ぶんしょう 文章 text p', type: 'p' },
  { label: '大見出し', hint: '##', words: 'おおみだし 見出し みだし heading h2', type: 'h', level: 2 },
  { label: '小見出し', hint: '###', words: 'こみだし 見出し みだし heading h3', type: 'h', level: 3 },
  { label: '表', hint: '', words: 'ひょう 表 table', type: 'table' },
  { label: '画像', hint: '', words: 'がぞう 画像 写真 しゃしん image', type: 'image' },
  { label: '図をAIと作る', hint: '', words: 'ず 図 グラフ ぐらふ figure chart', type: 'figure' },
  { label: 'コード', hint: '```', words: 'こーど コード code', type: 'code' },
  { label: '引用', hint: '>', words: 'いんよう 引用 quote', type: 'quote' },
  { label: '出典の一覧', hint: '', words: 'しゅってん 出典 さんこう 参考 source', type: 'sources' },
]
const filter = (text: string) => {
  const q = text.replace(/^[/／]/, '').trim().toLowerCase()
  return q ? KINDS_TO_ADD.filter((k) => k.words.split(' ').some((w) => w.startsWith(q))) : KINDS_TO_ADD
}

function Slash({ id, text, at, setAt }: { id: string; text: string; at: number; setAt: (n: number) => void }) {
  const ref = useRef<HTMLUListElement>(null)
  const list = filter(text)
  const [up, setUp] = useState(false)
  // 下に収まらない時は、上に開く。
  useLayoutEffect(() => {
    const box = ref.current!.parentElement!.getBoundingClientRect()
    setUp(box.bottom + 380 > innerHeight && box.top - 380 > 64)
  }, [])
  useEffect(() => {
    ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [at, list.length])
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && set({ slash: null })
    addEventListener('pointerdown', down, true)
    return () => removeEventListener('pointerdown', down, true)
  }, [])
  return (
    <ul ref={ref} className={`slash${up ? ' up' : ''}`} role="listbox" aria-label="足すブロックの種類">
      {list.map((k, i) => (
        <li key={k.label} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(id, k)}>
          {k.label}{k.hint && <kbd>{k.hint}</kbd>}
        </li>
      ))}
      {!list.length && <li className="hint">合う種類がありません。Escで閉じます</li>}
    </ul>
  )
}
function choose(id: string, k: (typeof KINDS_TO_ADD)[number]) {
  const p = partOf(doc(), id)
  // 「/表」と打った文字は、選んだ後には残さない。
  if (p && /^[/／]/.test(plain(p.text))) write(editPart(doc(), id, { text: [] }))
  setType(id, k.type, k.level)
}

// 文 ---------------------------------------------------------------------

function TextPart({ part }: { part: Part }) {
  const { id } = part
  const slash = useS((s) => s.slash === id)
  const [at, setAt] = useState(0)
  const text = plain(part.text)
  const list = filter(text)
  const pos = Math.min(at, Math.max(0, list.length - 1))
  useEffect(() => setAt(0), [slash])

  const change = (runs: Run[]) => {
    const t = plain(runs)
    const as = part.type === 'p' ? shortcut(t) : undefined
    if (as) {
      const rest = slice(runs, as.cut)
      write(editPart(doc(), id, { text: runs }), `t:${id}`)
      write(withParts(doc(), doc().article!.parts.map((p) => (p.id === id ? { ...p, ...as.body, text: undefined, ...(as.body.type === 'code' ? { code: plain(rest) } : { text: rest }) } : p))))
      return enter(id, 'start')
    }
    const open = part.type === 'p' && /^[/／]\S{0,8}$/.test(t)
    write(editPart(doc(), id, { text: runs }), `t:${id}`, open ? { slash: id } : slash && t ? { slash: null } : {})
  }

  const leave = (e: React.KeyboardEvent, dir: 1 | -1) => {
    const to = step(id, dir)
    if (!to) return
    e.preventDefault()
    const x = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).getClientRects()[0]?.left : undefined
    enter(to, dir > 0 ? 'start' : 'end')
    // 隣の文でも、同じ横の位置にカーソルを置く。
    const el = fieldEl(to)
    if (x === undefined || !el || !(e.key === 'ArrowUp' || e.key === 'ArrowDown')) return
    const b = el.getBoundingClientRect()
    const r = document.caretRangeFromPoint?.(x, dir > 0 ? b.top + 14 : b.bottom - 14)
    if (r && el.contains(r.startContainer)) getSelection()!.setBaseAndExtent(r.startContainer, r.startOffset, r.startContainer, r.startOffset)
  }

  const key = (e: React.KeyboardEvent, el: HTMLElement) => {
    if (slash) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        return setAt((pos + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % (list.length || 1))
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && list[pos]) {
        e.preventDefault()
        return choose(id, list[pos])
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        return set({ slash: null })
      }
    }
    const sel = selection(el)
    if (!sel || e.metaKey || e.ctrlKey || e.altKey) return
    const flat = sel.from === sel.to
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      const [next, made] = splitPart(doc(), id, sel.from, sel.to)
      write(next)
      return enter(made, 'start')
    }
    if (e.key === 'Backspace' && flat && sel.from === 0) {
      e.preventDefault()
      if (part.type !== 'p') {
        write(withParts(doc(), doc().article!.parts.map((p) => (p.id === id ? { ...p, ...convert(p, 'p'), level: undefined, raw: undefined } : p))))
        return enter(id, 'start')
      }
      const got = mergeBack(doc(), id)
      if (got) {
        write(got[0])
        return enter(got[1], got[2])
      }
      const prev = step(id, -1)
      if (!size(part.text) && prev) write(removePart(doc(), id))
      if (prev) enter(prev, 'end')
      return
    }
    if (e.key === 'Delete' && flat && sel.from === size(part.text)) {
      const next = step(id, 1)
      const got = next && mergeBack(doc(), next)
      if (!got) return
      e.preventDefault()
      write(got[0])
      return enter(got[1], got[2])
    }
    if (e.shiftKey || !flat) return
    if ((e.key === 'ArrowUp' && atEdge(el, 'up')) || (e.key === 'ArrowLeft' && sel.from === 0)) leave(e, -1)
    if ((e.key === 'ArrowDown' && atEdge(el, 'down')) || (e.key === 'ArrowRight' && sel.from === size(part.text))) leave(e, 1)
  }

  const label = part.type === 'h' ? (part.level === 3 ? '小見出し' : '大見出し') : TYPE_NAME[part.type]
  return (
    <>
      <Rich
        id={id}
        runs={part.text ?? []}
        className={part.type === 'h' ? (part.level === 3 ? 'h3' : 'h2') : part.type === 'quote' ? 'quote' : ''}
        format={part.type !== 'h'}
        label={label}
        placeholder={part.type === 'p' ? '文章を書く。「/」で表や図を足す' : label}
        onChange={change}
        onKeyDown={key}
        onPaste={(e, el) => pasteText(e, el, part)}
        onFocus={() => get().part !== id && set({ part: id, cite: null, peek: null })}
      />
      {slash && <Slash id={id} text={/^[/／]/.test(text) ? text : ''} at={pos} setAt={setAt} />}
    </>
  )
}

/** 貼り付けた中の根拠の番号は、この机にある材料のものだけ残す。 */
const known = (b: Body): Body => ({
  ...b,
  ...(b.text && { text: norm(b.text.map((r) => (r.c ? { c: r.c.filter((id) => doc().cards[id]) } : r))) }),
  ...(b.rows && { rows: b.rows.map((r) => r.map((c) => norm(c.map((x) => (x.c ? { c: x.c.filter((id) => doc().cards[id]) } : x))))) }),
})

function pasteText(e: React.ClipboardEvent, el: HTMLElement, part: Part) {
  e.preventDefault()
  e.stopPropagation()
  const i = indexOf(doc(), part.id)
  const files = imagesIn(e.clipboardData.files)
  const [html, text] = [e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain')]
  if (files.length && !text.trim()) return void addImages(files, i + 1, part.type === 'p' && isEmpty(part) ? part.id : undefined)
  if (/^https?:\/\/\S+$/.test(text.trim()) && link(part.id, text.trim())) return
  const got = readPaste(html, text).map(known)
  const sel = selection(el)
  if (!got.length || !sel) return
  if (got.length === 1 && got[0].type === 'p') return insert(part.id, part.type === 'h' ? got[0].text!.map(({ b: _, a: __, ...r }) => r) : got[0].text!)
  const [left, right] = [slice(part.text ?? [], 0, sel.from), slice(part.text ?? [], sel.to)]
  const more = [...got]
  let next = doc()
  if (size(left)) next = editPart(next, part.id, { text: more[0].type === 'p' ? norm([...left, ...more.shift()!.text!]) : left })
  const tail: Body[] = size(right) ? [{ type: 'p', text: right }] : []
  const [made, ids] = insertParts(next, [...more, ...tail], i + 1)
  write(size(left) ? made : removePart(made, part.id))
  enter(ids.at(tail.length ? -2 : -1) ?? part.id, 'end')
}

/** ブロックを選んでいる時や、何も書いていない時の貼り付け */
export function pasteAt(data: DataTransfer, at: number): boolean {
  const files = imagesIn(data.files)
  if (files.length) return void addImages(files, at), true
  const got = readPaste(data.getData('text/html'), data.getData('text/plain')).map(known)
  if (!got.length) return false
  const [next, ids] = insertParts(doc(), got, at)
  commit(next)
  pick(ids.at(-1)!)
  return true
}

// 種類ごとの中身 --------------------------------------------------------------

function CodePart({ part }: { part: Part }) {
  return (
    <AutoText
      className="codebox"
      aria-label="コード"
      placeholder="コードを書くか、貼り付ける"
      spellCheck={false}
      value={part.code ?? ''}
      onChange={(code) => write(editPart(doc(), part.id, { code }), `t:${part.id}`)}
      onFocus={() => get().part !== part.id && set({ part: part.id, cite: null, peek: null })}
      onKeyDown={(e) => {
        const t = e.currentTarget
        const flat = t.selectionStart === t.selectionEnd
        if (e.nativeEvent.isComposing || e.altKey) return
        const go = (dir: 1 | -1) => {
          const to = step(part.id, dir)
          if (!to) return
          e.preventDefault()
          enter(to, dir > 0 ? 'start' : 'end')
        }
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          return addAt(indexOf(doc(), part.id) + 1, false)
        }
        if (e.key === 'Backspace' && !t.value) {
          e.preventDefault()
          return setType(part.id, 'p')
        }
        if (e.key === 'ArrowUp' && flat && !t.value.slice(0, t.selectionStart).includes('\n')) go(-1)
        if (e.key === 'ArrowDown' && flat && !t.value.slice(t.selectionEnd).includes('\n')) go(1)
      }}
    />
  )
}

function Caption({ part, placeholder }: { part: Part; placeholder: string }) {
  return (
    <Rich
      id={part.id}
      className="caption"
      runs={part.text ?? []}
      label="説明"
      placeholder={placeholder}
      onChange={(text) => write(editPart(doc(), part.id, { text }), `t:${part.id}`)}
      onFocus={() => get().part !== part.id && set({ part: part.id, cite: null, peek: null })}
      onKeyDown={(e, el) => {
        const next = step(part.id, 1)
        if (e.key === 'Enter' && !e.shiftKey) e.preventDefault(), addAt(indexOf(doc(), part.id) + 1, false)
        else if (e.key === 'ArrowDown' && !e.altKey && atEdge(el, 'down') && next) e.preventDefault(), enter(next, 'start')
        else if (e.key === 'ArrowUp' && !e.altKey && atEdge(el, 'up')) e.preventDefault(), pick(part.id)
      }}
      onPaste={(e) => {
        e.preventDefault()
        e.stopPropagation()
        insert(part.id, words(e.clipboardData.getData('text/plain').trim()))
      }}
    />
  )
}

function ImagePart({ part }: { part: Part }) {
  const file = useRef<HTMLInputElement>(null)
  const cards = useS((s) => s.doc!.cards)
  if (part.imageId) {
    return (
      <>
        <img src={api.raw(part.imageId)} alt={plain(part.text)} draggable={false} onClick={() => pick(part.id)} />
        <Caption part={part} placeholder="写真の説明を書く（見えない時の代わりにもなります）" />
        {!!part.cards?.length && <p className="meta from">もとにした材料 <Cites ids={part.cards} /></p>}
      </>
    )
  }
  const photos = Object.values(cards).filter((c) => c.imageId)
  const put = (c: (typeof photos)[number]) =>
    commit(withParts(doc(), doc().article!.parts.map((p) => (p.id === part.id ? { ...p, imageId: c.imageId, text: words(c.text), cards: [c.id] } : p))))
  return (
    <div className="image-empty">
      <p className="hint">画像をここへドロップするか、貼り付けます。</p>
      <button type="button" className="btn small" onClick={() => file.current?.click()}>ファイルから選ぶ</button>
      <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => void addImages(imagesIn(e.target.files), 0, part.id)} />
      {photos.length > 0 && (
        <>
          <p className="meta">机にある写真</p>
          <div className="photos">
            {photos.map((c) => <button key={c.id} type="button" title={c.text || '写真'} aria-label={`「${c.text || '写真'}」を入れる`} onClick={() => put(c)}><img src={api.raw(c.imageId!)} alt="" /></button>)}
          </div>
        </>
      )}
    </div>
  )
}

function SourcesPart({ part }: { part: Part }) {
  return (
    <>
      <Rich
        id={part.id}
        className="h2"
        runs={part.text ?? []}
        format={false}
        label="出典の一覧の題名"
        placeholder="出典"
        onChange={(text) => write(editPart(doc(), part.id, { text }), `t:${part.id}`)}
        onFocus={() => get().part !== part.id && set({ part: part.id, cite: null, peek: null })}
        onKeyDown={(e, el) => {
          const to = step(part.id, e.key === 'ArrowUp' ? -1 : 1)
          if (e.key === 'Enter' && !e.shiftKey) e.preventDefault(), addAt(indexOf(doc(), part.id) + 1, false)
          else if (to && !e.altKey && ((e.key === 'ArrowDown' && atEdge(el, 'down')) || (e.key === 'ArrowUp' && atEdge(el, 'up')))) e.preventDefault(), enter(to, e.key === 'ArrowUp' ? 'end' : 'start')
        }}
        onPaste={(e) => {
          e.preventDefault()
          e.stopPropagation()
          insert(part.id, words(e.clipboardData.getData('text/plain').trim().replace(/\n/g, ' ')))
        }}
      />
      <SourceList />
    </>
  )
}

function FigurePart({ part }: { part: Part }) {
  if (part.draft) return <StudioView part={part} />
  return (
    <>
      <div onClick={() => pick(part.id)}><Figure html={part.html ?? ''} look={part.look} title={plain(part.text) || '図'} onAlign={() => alignPart(part.id)} /></div>
      <Caption part={part} placeholder="図の内容を言葉で書く" />
      <p className="meta from">もとにした材料 {part.cards?.length ? <Cites ids={part.cards} /> : 'なし'}</p>
    </>
  )
}

const SHAPE = { timeline: '時系列', table: '比較表', flow: '流れ図', relation: '関係図', decision: '判断図', chart: 'グラフ' }

/** 作りかけの図。材料を選び、形を選び、確かめてから記事に入れる。 */
function StudioView({ part }: { part: Part }) {
  const all = useS((s) => s.doc!)
  const waiting = useS((s) => s.waiting.includes(working(part.id)))
  const [wide, setWide] = useState(false)
  const studio = all.advice?.studio?.[part.id] ?? { cards: [] }
  const fix = all.advice?.fixes?.[part.id]
  const own = all.plan?.chapters.find((c) => c.id === part.chapterId)?.cards.filter((id) => all.cards[id]) ?? []
  const rest = Object.keys(all.cards).filter((id) => !own.includes(id) && all.cards[id].text)
  const shown = [...own, ...(wide || !own.length ? rest : rest.filter((id) => studio.cards.includes(id)))]
  const toggle = (id: string) => setStudio(part.id, { cards: studio.cards.includes(id) ? studio.cards.filter((x) => x !== id) : [...studio.cards, id], shapes: undefined })
  const picked = studio.cards.filter((id) => all.cards[id])
  if (fix) return null
  return (
    <div className="studio">
      <header><h3>図や表を作る</h3><button type="button" className="btn small text" onClick={() => dropPart(part.id)}>やめる</button></header>
      {!studio.shapes && (
        <>
          <p className="hint">{shown.length ? '図にする材料を選びます。' : '図にできる材料がまだありません。「広げる」で集めます。'}</p>
          <ul className="picks">
            {shown.map((id) => (
              <li key={id}>
                <label>
                  <input type="checkbox" checked={studio.cards.includes(id)} disabled={waiting} onChange={() => toggle(id)} />
                  <span className={`tag ${all.cards[id].kind}`}>{KINDS[all.cards[id].kind]}</span>
                  <span className="pick-text">{all.cards[id].who && <b>{all.cards[id].who} </b>}{all.cards[id].text || '写真'}</span>
                </label>
              </li>
            ))}
          </ul>
          {!wide && !!own.length && rest.length > 0 && <button type="button" className="btn small text" onClick={() => setWide(true)}>ほかの章と机の材料も見る</button>}
          {waiting ? <Waiting id={working(part.id)} text="合う形を考えています。ほかの所はそのまま書けます" /> : (
            <div className="acts"><button type="button" className="btn" disabled={!picked.length} onClick={() => askShapes(part.id, picked)}>合う形を出してもらう</button><span className="meta">{picked.length}枚を使います</span></div>
          )}
        </>
      )}
      {studio.shapes && (waiting ? <Waiting id={working(part.id)} text="作っています。30秒ほどかかることがあります" /> : (
        <>
          <p className="hint">作る形を選びます。記事に入れる前に確かめられます。</p>
          <div className="shapes">
            {studio.shapes.map((s, i) => (
              <button key={i} type="button" className="outline" onClick={() => makeFigure(part.id, s)}>
                <span className="tag fact">{SHAPE[s.kind]}</span><b>{s.title}</b><span className="meta">{s.why}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn small text" onClick={() => setStudio(part.id, { shapes: undefined })}>材料を選び直す</button>
        </>
      ))}
    </div>
  )
}

/** AIの案か、前の版。今のブロックのすぐ下で見比べて、本人が選ぶ。 */
function Choice({ part, fix }: { part: Part; fix?: Fix }) {
  const all = useS((s) => s.doc!)
  const peek = useS((s) => (s.peek?.id === part.id ? s.peek.at : null))
  const waiting = useS((s) => s.waiting.includes(working(part.id)))
  const list = part.draft ? fix?.versions : part.versions
  const old = peek !== null ? list?.[peek] : undefined
  if (old) {
    return (
      <div className="choice" data-flip={`fix:${part.id}`}>
        <span className="tag">前の版</span>
        {[old.body, ...(old.more ?? [])].map((b, i) => <Still key={i} body={b} />)}
        <div className="acts">
          <button type="button" className="btn small" onClick={() => applyVersion(part.id, peek!)}>この版に戻す</button>
          <button type="button" className="btn small text" onClick={() => set({ peek: null })}>今のままにする</button>
        </div>
      </div>
    )
  }
  if (!fix || (fix.done && !part.draft)) return null
  if (fix.items) return <Several part={part} fix={fix} waiting={waiting} />
  return (
    <div className="choice" data-flip={`fix:${part.id}`} aria-busy={waiting}>
      <span className="tag">AIの案</span>
      <Still body={fix.body} />
      <OddNumbers body={fix.body} asked={fix.asked} cards={all.advice?.studio?.[part.id]?.cards} />
      {fix.note && <p className="ai-note"><span className="tag ai">AIから</span>{fix.note}</p>}
      <div className="acts">
        <button type="button" className="btn small" disabled={waiting} onClick={() => applyFix(part.id)}>{part.draft ? '記事に入れる' : 'この案に置き換える'}</button>
        <button type="button" className="btn small text" disabled={waiting} onClick={() => dropFix(part.id)}>{part.draft ? '形を選び直す' : '今のままにする'}</button>
        <span className="meta">{waiting ? 'AIが直しています' : '右の「どう直すか」で、続けて直せます'}</span>
      </div>
    </div>
  )
}

/** これから描く図の場所。描けなかった時も、ここからもう一度頼める。 */
export function Undrawn({ id, title, retry }: { id: string; title: string; retry: () => void }) {
  const waiting = useS((s) => s.waiting.includes(id))
  const error = useS((s) => s.planErrors[id])
  return (
    <div className="undrawn" aria-busy={waiting}>
      <b>{title}</b>
      {waiting ? <Waiting id={id} text="図を作っています。文章は先に読めます" /> : (
        <div className="acts"><span className="meta" role={error ? 'alert' : undefined}>{error ? '図だけ作れませんでした。文章の案は残っています' : '図は、まだ作っていません'}</span><button type="button" className="btn small" onClick={retry}>図を作る</button></div>
      )}
    </div>
  )
}

/** 複数のブロックに分かれた案。一つずつ、入れるかどうかを選べる。 */
function Several({ part, fix, waiting }: { part: Part; fix: Fix; waiting: boolean }) {
  const items = fix.items!
  const on = items.filter((x) => x.body && !x.off)
  const words = on.some((x) => x.body!.type !== 'figure')
  const left = items.some((x) => x.want && !x.body && !x.off)
  return (
    <div className="choice several" data-flip={`fix:${part.id}`} aria-busy={waiting}>
      <span className="tag">AIの案</span>
      {items.map((x) => {
        const name = TYPE_NAME[x.body?.type ?? 'figure']
        return (
          <div key={x.id} className={`item${x.off ? ' off' : ''}`}>
            {items.length > 1 && <label className="check"><input type="checkbox" checked={!x.off} disabled={waiting} aria-label={`${name}を入れる`} onChange={(e) => pickItem(part.id, x.id, e.target.checked)} /><span>{name}</span></label>}
            {x.off ? null : x.body ? <><Still body={x.body} /><OddNumbers body={x.body} asked={fix.asked} cards={x.want?.cards} /></> : <Undrawn id={drawing(x.id)} title={x.want!.title} retry={() => drawItem(part.id, x.id)} />}
          </div>
        )
      })}
      {fix.note && <p className="ai-note"><span className="tag ai">AIから</span>{fix.note}</p>}
      {on.length > 0 && !words && <p className="meta">今の{TYPE_NAME[part.type]}は残し、下に図を足します。</p>}
      <div className="acts">
        {items.length > 0 && <button type="button" className="btn small" disabled={waiting || !on.length} onClick={() => applyFix(part.id)}>{left && on.length ? '図を待たずに入れる' : words ? 'この案に置き換える' : '図を足す'}</button>}
        <button type="button" className="btn small text" disabled={waiting} onClick={() => dropFix(part.id)}>今のままにする</button>
        <span className="meta">{waiting ? 'AIが直しています' : ''}</span>
      </div>
    </div>
  )
}

// 一つのブロック --------------------------------------------------------------

function menu(id: string): Item[] {
  const p = partOf(doc(), id)!
  const i = indexOf(doc(), id)
  const last = doc().article!.parts.length - 1
  const is = (type: PartType, level?: number) => p.type === type && (type !== 'h' || p.level === level)
  const chapter = p.type === 'h' && p.level === 2 ? doc().plan?.chapters.find((c) => c.id === p.chapterId && c.conclusion.trim()) : undefined
  const turn: Item[] = TEXTUAL.has(p.type) || p.type === 'code'
    ? KINDS_TO_ADD.filter((k) => TEXTUAL.has(k.type) || k.type === 'code').map((k, n) => ({ label: `${k.label}にする`, on: is(k.type, k.level), gap: n === 0, run: () => setType(id, k.type, k.level) }))
    : []
  return [
    { label: '上に足す', run: () => addAt(i) },
    { label: '下に足す', run: () => addAt(i + 1) },
    ...turn,
    ...(p.draft || p.type === 'sources' ? [] : [{ label: '複製する', gap: true, run: () => { const [next, made] = duplicatePart(doc(), id); commit(next); pick(made) } }]),
    ...(i > 0 ? [{ label: '上へ動かす', hint: '⌥↑', run: () => shift(id, -1) }] : []),
    ...(i < last ? [{ label: '下へ動かす', hint: '⌥↓', run: () => shift(id, 1) }] : []),
    ...(chapter ? [{ label: 'この章を清書し直す', gap: true, run: () => void writeChapters([chapter.id]) }] : []),
    { label: '消す', hint: '⌫', danger: true, gap: true, run: () => { const near = dropPart(id); if (near) pick(near) } },
  ]
}

export const PartView = memo(function PartView({ part, fix, after }: { part: Part; fix?: Fix; after: boolean }) {
  const { id } = part
  const on = useS((s) => s.part === id)
  const { setNodeRef, setActivatorNodeRef, listeners, transform, transition, isDragging } = useSortable({ id })
  const name = part.type === 'h' ? '見出し' : TYPE_NAME[part.type]
  return (
    <section
      ref={setNodeRef}
      data-part={id}
      data-flip={`b:${id}`}
      tabIndex={-1}
      aria-label={`${name}、${textOf(part).slice(0, 40) || '空'}`}
      className={`part ${part.type}${part.level === 3 ? ' small' : ''}${on ? ' on' : ''}${isDragging ? ' col-hole' : ''}${after ? ' after' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <div className="gutter">
        <button type="button" className="icon-btn add" aria-label="この下に足す" title="この下に足す" onClick={() => addAt(indexOf(doc(), id) + 1)}>＋</button>
        <MenuButton label={`${name}の操作`} icon="grip" grip={{ ref: setActivatorNodeRef, listeners }} items={() => menu(id)} />
      </div>
      <div className="inside">
        {part.type === 'table' ? (
          <Table part={part} leave={(e, dir) => {
            const to = step(id, dir === 'up' ? -1 : 1)
            if (to) e.preventDefault(), enter(to, dir === 'up' ? 'end' : 'start')
          }} />
        ) : part.type === 'code' ? <CodePart part={part} /> : part.type === 'image' ? <ImagePart part={part} /> : part.type === 'figure' ? <FigurePart part={part} /> : part.type === 'sources' ? <SourcesPart part={part} /> : <TextPart part={part} />}
        {part.type === 'code' && !!part.cards?.length && <p className="meta from">もとにした材料 <Cites ids={part.cards} /></p>}
        <Choice part={part} fix={fix} />
      </div>
    </section>
  )
})

export const snippet = (p: Part) => `${TYPE_NAME[p.type]}　${textOf(p).slice(0, 28)}`
