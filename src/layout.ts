/** 左右の欄の幅の決まり。真ん中の机が狭くなりすぎない範囲に収める。 */

export type Side = 'rail' | 'unused' | 'none' | 'reader' | 'chat'
/** 左に出している欄。railは資料、unusedは組み立てる時の材料、noneは欄を出さない記事 */
export type Left = Exclude<Side, 'chat'>
/** 自分で決めた幅。決めていない欄は入れず、既定の幅を使う。 */
export type Widths = Partial<Record<Side, number>>

/** 机に必ず残す幅 */
export const DESK = 360
export const LIMIT: Record<Side, [min: number, max: number]> = { rail: [180, 420], unused: [220, 480], none: [0, 0], reader: [320, Infinity], chat: [260, 620] }

export function defaults(win: number, reading: boolean): Record<Side, number> {
  const small = win <= 1360
  return {
    rail: small ? 224 : 244,
    unused: small ? 270 : 300,
    none: 0,
    reader: small ? 420 : Math.max(420, Math.round(win * 0.4)),
    chat: small ? (reading ? 300 : 316) : reading ? 320 : 348,
  }
}

const clamp = (v: number, [min, max]: [number, number]) => Math.max(min, Math.min(max, v))

/** 実際に出す幅。入りきらない時は、左右を縮められる分に応じて縮める。決めた幅は変えないので、広げれば元に戻る。 */
export function fit(win: number, left: Left, own: Widths): Record<Side, number> {
  const base = { ...defaults(win, left === 'reader'), ...own }
  const out = { rail: clamp(base.rail, LIMIT.rail), unused: clamp(base.unused, LIMIT.unused), none: 0, reader: clamp(base.reader, LIMIT.reader), chat: clamp(base.chat, LIMIT.chat) }
  const over = out[left] + out.chat + DESK - win
  if (over <= 0) return out
  const a = out[left] - LIMIT[left][0]
  const b = out.chat - LIMIT.chat[0]
  if (over >= a + b) return { ...out, [left]: LIMIT[left][0], chat: LIMIT.chat[0] }
  const cut = Math.round((over * a) / (a + b))
  return { ...out, [left]: out[left] - cut, chat: out.chat - (over - cut) }
}

const opposite = (side: Side, left: Left): Side => (side === 'chat' ? left : 'chat')

/** 今の画面で動かせる範囲。反対側の欄の幅は変えない。 */
export function bounds(win: number, left: Left, side: Side, now: Record<Side, number>): [min: number, max: number] {
  const [min, max] = LIMIT[side]
  return [min, Math.max(min, Math.min(max, win - DESK - now[opposite(side, left)]))]
}

export function resize(win: number, left: Left, own: Widths, side: Side, width: number): Widths {
  const now = fit(win, left, own)
  const next = { ...own, [side]: width }
  // 反対側が縮めて出してあった時は、今見えている幅に決め直す。離した時に反対側が動かないようにするため。
  const other = opposite(side, left)
  if (fit(win, left, next)[other] !== now[other]) next[other] = now[other]
  return next
}

export function parse(raw: string | null): Widths {
  try {
    const v = JSON.parse(raw ?? '{}') as Record<string, unknown>
    const ok = (Object.keys(LIMIT) as Side[]).filter((k) => typeof v[k] === 'number' && v[k] >= LIMIT[k][0] && v[k] <= LIMIT[k][1])
    return Object.fromEntries(ok.map((k) => [k, v[k]]))
  } catch {
    return {}
  }
}
