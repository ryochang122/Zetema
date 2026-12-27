import { describe, expect, it } from 'vitest'
import { bounds, defaults, DESK, fit, LIMIT, parse, resize } from '../src/layout'

describe('左右の欄の幅', () => {
  it('決めていなければ既定の幅のまま', () => {
    expect(fit(1440, 'rail', {})).toEqual({ rail: 244, unused: 300, none: 0, reader: 576, chat: 348 })
    expect(fit(1280, 'reader', {})).toEqual({ rail: 224, unused: 270, none: 0, reader: 420, chat: 300 })
  })
  it('どの幅を決めても机が残り、離した時にどちらの欄も動かない', () => {
    for (const win of [1000, 1280, 1440, 1920]) {
      for (const left of ['rail', 'unused', 'reader'] as const) {
        for (const own of [{}, { rail: 420, chat: 620, reader: 900 }, { rail: 180, chat: 260, reader: 320 }]) {
          const now = fit(win, left, own)
          expect(win - now[left] - now.chat).toBeGreaterThanOrEqual(DESK)
          for (const side of [left, 'chat'] as const) {
            for (const w of bounds(win, left, side, now)) {
              expect(fit(win, left, resize(win, left, own, side, w))).toMatchObject({ [left]: now[left], chat: now.chat, [side]: w })
            }
          }
        }
      }
    }
  })
  it('狭めて縮んだ欄は、広げれば決めた幅に戻る', () => {
    const own = { rail: 420, chat: 620 }
    expect(fit(1000, 'rail', own).chat).toBeLessThan(620)
    expect(fit(1600, 'rail', own)).toMatchObject(own)
  })
  it('読めない値と範囲の外の値は使わない', () => {
    for (const raw of [null, 'こわれた', 'null', '[]', '{"rail":"300"}', '{"rail":9999,"chat":1}']) expect(parse(raw)).toEqual({})
    expect(parse('{"rail":300,"chat":null,"x":1}')).toEqual({ rail: 300 })
    expect(defaults(1440, false).rail).toBeGreaterThan(LIMIT.rail[0])
  })
})
