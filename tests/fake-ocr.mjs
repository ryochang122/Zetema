#!/usr/bin/env node
// 画面のテスト用。本物の文字認識と同じ形で、決まった行を返す。
import { writeFileSync } from 'node:fs'
const [, , , out, pages] = process.argv
const list = pages.split('=')[1].split(',').map(Number)
const lines = ['理解とは、知っていることを', '別の場面で使えることである。', '覚えているだけでは足りない。', 'その違いは、問い方で分かる。']
await new Promise((r) => setTimeout(r, 300))
writeFileSync(out, JSON.stringify(list.map((page) => ({ page, lines: lines.map((text, i) => ({ text, conf: i === 1 ? 0.3 : 1, x: 0.1, y: 0.1 + i * 0.07, w: (text.length * 0.8) / 14, h: 0.045 })) }))))
