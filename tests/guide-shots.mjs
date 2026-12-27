// 使い方のページに載せる画像を、ui-guide.mjs が撮ったPNGから作る。
// 使い方: node tests/guide-shots.mjs 撮った場所（環境変数 CHROME が要る）
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'

const from = process.argv[2]
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const p = await browser.newPage()
const png = (name) => `data:image/png;base64,${readFileSync(join(from, `${name}.png`)).toString('base64')}`
/** parts は [元の画像, 左端, 幅] */
const save = async (name, parts) => {
  const url = await p.evaluate(async (list) => {
    const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 820 })
    const g = c.getContext('2d')
    g.fillStyle = '#eef2f3'
    g.fillRect(0, 0, 1200, 820)
    g.imageSmoothingQuality = 'high'
    for (const [src, x, w] of list) {
      const img = new Image()
      img.src = src
      await img.decode()
      g.drawImage(img, x, 0, w, 820)
    }
    return c.toDataURL('image/webp', 0.86)
  }, parts)
  writeFileSync(new URL(`../src/shots/${name}.webp`, import.meta.url), Buffer.from(url.split(',')[1], 'base64'))
}
for (const name of ['scout', 'checks', 'leads', 'read', 'pick', 'next', 'back', 'table']) await save(name, [[png(name), 0, 1200]])
// 会話は縦長なので、履歴と頼み方の2枚を並べる。
await save('chat', [[png('chat-1'), 0, 592], [png('chat-2'), 608, 592]])
await browser.close()
