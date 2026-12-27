import { useRef, useState } from 'react'
import type { Part } from '../shared/types'
import { addCol, addRow, dropCol, dropRow, editPart, fill, moveCol, moveRow, plain, setCell, type Rows } from './article'
import { readPaste, readTable } from './paste'
import { atEdge } from './richdom'
import { caretTo, insert, Rich } from './Rich'
import { get, set, write } from './state'
import { MenuButton } from './ui'

const at = (id: string, r: number, c: number) => `${id}:${r}:${c}`

/** マスを直接書ける表。1行目が見出し。 */
export function Table({ part, leave }: { part: Part; leave: (e: React.KeyboardEvent, dir: 'up' | 'down') => void }) {
  const rows = part.rows!
  const [now, setNow] = useState<[number, number]>([0, 0])
  const box = useRef<HTMLDivElement>(null)
  const [r, c] = [Math.min(now[0], rows.length - 1), Math.min(now[1], rows[0].length - 1)]
  const put = (next: Rows, to: [number, number] = [r, c], key = '') => {
    write(editPart(get().doc!, part.id, { rows: next }), key)
    if (key) return
    setNow(to)
    caretTo(at(part.id, ...to), 'end')
  }
  const go = (e: React.KeyboardEvent, y: number, x: number) => {
    e.preventDefault()
    caretTo(at(part.id, y, x), 'end')
  }
  const onKey = (e: React.KeyboardEvent, el: HTMLElement, y: number, x: number) => {
    const [h, w] = [rows.length, rows[0].length]
    if (e.key === 'Tab') {
      e.preventDefault()
      const i = y * w + x + (e.shiftKey ? -1 : 1)
      if (i < 0) return
      // 最後のマスでTabを押すと、行が増える。
      if (i >= h * w) return put(addRow(rows, h), [h, 0])
      return void caretTo(at(part.id, Math.floor(i / w), i % w), 'end')
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
      if (y + 1 < h) return go(e, y + 1, x)
      e.preventDefault()
      return put(addRow(rows, h), [h, x])
    }
    if (e.altKey || e.shiftKey || e.metaKey) return
    if (e.key === 'ArrowUp' && atEdge(el, 'up')) return y > 0 ? go(e, y - 1, x) : leave(e, 'up')
    if (e.key === 'ArrowDown' && atEdge(el, 'down')) return y + 1 < h ? go(e, y + 1, x) : leave(e, 'down')
  }
  const onPaste = (e: React.ClipboardEvent, y: number, x: number) => {
    e.preventDefault()
    e.stopPropagation()
    const [html, text] = [e.clipboardData.getData('text/html'), e.clipboardData.getData('text/plain')]
    const got = readPaste(html, text)
    const grid = got.find((b) => b.rows)?.rows ?? readTable(text)
    if (grid) return put(fill(rows, y, x, grid), [y + grid.length - 1, x + grid[0].length - 1])
    insert(at(part.id, y, x), got.flatMap((b, i) => [...(i ? [{ t: '\n' }] : []), ...(b.type === 'code' ? [{ t: b.code }] : (b.text ?? []))]))
  }
  return (
    <div ref={box} className="table-box">
      <div className="table-scroll">
        <table>
          <tbody>
            {rows.map((row, y) => (
              <tr key={y}>
                {row.map((runs, x) => {
                  const Cell = y ? 'td' : 'th'
                  return (
                    <Cell key={x}>
                      <Rich
                        id={at(part.id, y, x)}
                        runs={runs}
                        format={y > 0}
                        label={`${y + 1}行${x + 1}列${y ? `、${plain(rows[0][x])}` : '、見出し'}`}
                        placeholder={y ? '' : '見出し'}
                        onFocus={() => {
                          setNow([y, x])
                          if (get().part !== part.id) set({ part: part.id, cite: null })
                        }}
                        onChange={(next) => put(setCell(rows, y, x, next), [y, x], at(part.id, y, x))}
                        onKeyDown={(e, el) => onKey(e, el, y, x)}
                        onPaste={(e) => onPaste(e, y, x)}
                      />
                    </Cell>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-tools">
        <MenuButton text={`${r + 1}行目`} label="カーソルのある行の操作" items={() => [
          ...(r > 0 ? [{ label: '上に行を足す', run: () => put(addRow(rows, r), [r, c]) }] : []),
          { label: '下に行を足す', run: () => put(addRow(rows, r + 1), [r + 1, c]) },
          ...(r > 0 ? [{ label: '行を上へ動かす', gap: true, run: () => put(moveRow(rows, r, r - 1), [r - 1, c]) }] : []),
          ...(r < rows.length - 1 ? [{ label: '行を下へ動かす', gap: r === 0, run: () => put(moveRow(rows, r, r + 1), [r + 1, c]) }] : []),
          ...(rows.length > 1 ? [{ label: '行を消す', danger: true, gap: true, run: () => put(dropRow(rows, r), [Math.max(0, r - 1), c]) }] : []),
        ]} />
        <MenuButton text={`${c + 1}列目`} label="カーソルのある列の操作" items={() => [
          { label: '左に列を足す', run: () => put(addCol(rows, c), [r, c]) },
          { label: '右に列を足す', run: () => put(addCol(rows, c + 1), [r, c + 1]) },
          ...(c > 0 ? [{ label: '列を左へ動かす', gap: true, run: () => put(moveCol(rows, c, c - 1), [r, c - 1]) }] : []),
          ...(c < rows[0].length - 1 ? [{ label: '列を右へ動かす', gap: c === 0, run: () => put(moveCol(rows, c, c + 1), [r, c + 1]) }] : []),
          ...(rows[0].length > 1 ? [{ label: '列を消す', danger: true, gap: true, run: () => put(dropCol(rows, c), [r, Math.max(0, c - 1)]) }] : []),
        ]} />
        <span className="meta">Tabで次のマスへ</span>
      </div>
    </div>
  )
}
