import type { Run } from '../shared/types'
import { norm, safeHref } from './article'

/**
 * 直接書ける欄の中身（DOM）と、文のデータ（Run）を行き来する。
 * データからDOMを作る時は、HTMLの文字列を使わず、要素を一つずつ作る。
 */

/** 番号の後ろにカーソルを置けるように入れる、幅のない文字。データには残さない。 */
const ZW = '\u200b'

export type Label = (ids: string[]) => { id: string; text: string; weak?: boolean }[]

function citeEl(ids: string[], label: Label): HTMLElement {
  const el = document.createElement('span')
  el.className = 'cites'
  el.contentEditable = 'false'
  el.dataset.c = ids.join(' ')
  fillCite(el, label)
  return el
}

function fillCite(el: HTMLElement, label: Label) {
  const want = label(el.dataset.c!.split(' '))
  const sign = want.map((w) => `${w.id}${w.text}`).join('|')
  if (el.dataset.sign === sign) return
  el.dataset.sign = sign
  el.replaceChildren(...want.map((w) => {
    const b = document.createElement('span')
    b.className = `cite${w.weak ? ' weak' : ''}`
    b.dataset.cite = w.id
    b.textContent = `[${w.text}]`
    b.title = '根拠の材料を見る'
    return b
  }))
}

/** 並びが変わって番号がずれた時、番号の文字だけを直す。文とカーソルには触れない。 */
export const relabel = (el: HTMLElement, label: Label) => el.querySelectorAll<HTMLElement>('.cites').forEach((x) => fillCite(x, label))

export function paint(el: HTMLElement, runs: Run[], label: Label) {
  const out: Node[] = []
  runs.forEach((r, i) => {
    if (r.c) {
      out.push(citeEl(r.c, label))
      if (!runs[i + 1]?.t || runs[i + 1].t!.startsWith('\n')) out.push(document.createTextNode(ZW))
      return
    }
    const nodes: Node[] = r.t!.split('\n').flatMap((t, k) => [...(k ? [document.createElement('br')] : []), ...(t ? [document.createTextNode(t)] : [])])
    const wrap = (tag: string, set?: (e: HTMLElement) => void) => {
      const e = document.createElement(tag)
      set?.(e)
      e.append(...nodes.splice(0))
      nodes.push(e)
    }
    if (r.g) wrap('span', (e) => { e.dataset.g = r.t!; e.title = '材料にない、一般的な説明' })
    if (r.b) wrap('strong')
    const href = safeHref(r.a)
    if (href) wrap('a', (e) => { (e as HTMLAnchorElement).href = href; e.title = `${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'}を押しながら押すと開く` })
    out.push(...nodes)
  })
  // 最後の改行は、もう一つ改行がないと画面に出ない。
  if (runs.at(-1)?.t?.endsWith('\n')) out.push(document.createElement('br'))
  el.replaceChildren(...out)
  el.toggleAttribute('data-empty', !runs.length)
}

const BLOCK = /^(DIV|P|LI|H[1-6])$/

export function parse(el: Node): Run[] {
  const out: Run[] = []
  let br = false
  const walk = (n: Node, f: Run) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) {
        const t = (c.nodeValue ?? '').replaceAll(ZW, '').replaceAll('\u00a0', ' ')
        if (t) out.push({ ...f, t }), (br = false)
        continue
      }
      if (c.nodeType !== 1) continue
      const e = c as HTMLElement
      if (e.dataset.c !== undefined) {
        out.push({ c: e.dataset.c.split(' ').filter(Boolean) })
        br = false
        continue
      }
      if (e.tagName === 'BR') {
        out.push({ ...f, t: '\n' })
        br = true
        continue
      }
      if (e.tagName === 'STYLE' || e.tagName === 'SCRIPT') continue
      if (BLOCK.test(e.tagName) && out.length && !br) out.push({ t: '\n' })
      const next = { ...f }
      const w = e.style.fontWeight
      if (e.tagName === 'B' || e.tagName === 'STRONG' || w === 'bold' || Number(w) >= 600) next.b = true
      if (w === 'normal' || w === '400') delete next.b
      const href = e.tagName === 'A' ? safeHref(e.getAttribute('href')) : undefined
      if (href) next.a = href
      // 本人が書き直した所は、もう「一般的な説明」の印を付けない。
      if (e.dataset.g !== undefined) {
        const [was, now] = [e.dataset.g, (e.innerText ?? e.textContent ?? '').replaceAll(ZW, '')]
        if (was === now) next.g = true
        else if (was && now.startsWith(was) && !e.children.length) {
          // 後ろに書き足しただけなら、元の文の印は残す。
          out.push({ ...next, g: true, t: was }, { ...next, t: now.slice(was.length).replaceAll('\u00a0', ' ') })
          br = false
          continue
        }
        else e.removeAttribute('data-g')
      }
      walk(e, next)
    }
  }
  walk(el, {})
  if (br) out.pop()
  return norm(out)
}

/** 番号を1文字と数えた時の、欄の頭からの位置 */
function offset(el: HTMLElement, node: Node, at: number): number {
  let n = 0
  const walk = (x: Node): boolean => {
    if (x === node && x.nodeType !== 3) {
      for (let i = 0; i < at; i++) if (walk(x.childNodes[i])) return true
      return true
    }
    if (x.nodeType === 3) {
      const t = x.nodeValue ?? ''
      n += (x === node ? t.slice(0, at) : t).replaceAll(ZW, '').length
      return x === node
    }
    const e = x as HTMLElement
    if (e.dataset?.c !== undefined) {
      n += 1
      return e.contains(node)
    }
    if (e.tagName === 'BR') n += 1
    for (const c of x.childNodes) if (walk(c)) return true
    return false
  }
  walk(el)
  return n
}

export function selection(el: HTMLElement): { from: number; to: number } | undefined {
  const s = getSelection()
  if (!s?.rangeCount) return
  const r = s.getRangeAt(0)
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return
  return { from: offset(el, r.startContainer, r.startOffset), to: offset(el, r.endContainer, r.endOffset) }
}

function point(el: HTMLElement, at: number): [Node, number] {
  let left = at
  let last: [Node, number] = [el, 0]
  const walk = (x: Node): [Node, number] | undefined => {
    for (const [i, c] of [...x.childNodes].entries()) {
      if (c.nodeType === 3) {
        const t = c.nodeValue ?? ''
        const real = t.replaceAll(ZW, '').length
        if (left <= real) return [c, t.startsWith(ZW) ? left + 1 : left]
        left -= real
        last = [c, t.length]
      } else if ((c as HTMLElement).dataset?.c !== undefined || (c as Element).tagName === 'BR') {
        if (!left) return [x, i]
        left -= 1
        last = [x, i + 1]
      } else {
        const hit = walk(c)
        if (hit) return hit
      }
    }
  }
  return walk(el) ?? last
}

export function select(el: HTMLElement, from: number, to = from) {
  el.focus({ preventScroll: true })
  const r = document.createRange()
  r.setStart(...point(el, from))
  r.setEnd(...point(el, to))
  const s = getSelection()!
  s.removeAllRanges()
  s.addRange(r)
}

/** カーソルが、欄の一番上の行、または一番下の行にあるか */
export function atEdge(el: HTMLElement, dir: 'up' | 'down'): boolean {
  const s = getSelection()
  if (!s?.rangeCount) return false
  const r = s.getRangeAt(0).cloneRange()
  let box = r.getClientRects()[0]
  if (!box) {
    const at = selection(el)
    if (!el.textContent || !at) return true
    // 空の行では位置が取れないので、前後に改行が残っているかで決める。
    const t = parse(el).map((x) => x.t ?? '-').join('')
    return dir === 'up' ? !t.slice(0, at.from).includes('\n') : !t.slice(at.to).includes('\n')
  }
  const whole = el.getBoundingClientRect()
  const pad = parseFloat(getComputedStyle(el).paddingTop) + box.height * 0.6
  return dir === 'up' ? box.top - whole.top < pad + 2 : whole.bottom - box.bottom < pad + 2
}
