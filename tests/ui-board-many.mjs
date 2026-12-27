// 材料60枚と線50本の板で、滑らかさと速さを測る。使い方は ui.mjs と同じ。
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { center, data, p, PORT, run, settle, shot, step } from './harness.mjs'

const at = '2026-12-01T00:00:00.000Z'
const N = 60
const kinds = ['fact', 'view', 'ai', 'memo']
const cards = Object.fromEntries(Array.from({ length: N }, (_, i) => [`c${i}`, { id: `c${i}`, kind: i >= 48 ? 'memo' : kinds[i % 4], text: `${i}番。${'理解の深さは、新しい場面で使えるかどうかに表れる。'.repeat(1 + (i % 4))}`, createdAt: at }]))
const links = Array.from({ length: 50 }, (_, i) => ({ id: `l${i}`, a: i < 45 ? `c${i}` : `c${48 + (i - 45)}`, b: i < 45 ? `c${48 + (i % 10)}` : 'c59', ...(i % 9 === 0 && { label: '食い違う' }) }))
mkdirSync(join(data, 'inquiries'), { recursive: true })
writeFileSync(join(data, 'inquiries', 'board-many.json'), JSON.stringify({ id: 'board-many', rev: 1, title: '材料の多い問い', premises: [], questions: [{ id: 'q1', text: '材料が60枚ある小さな問い' }, { id: 'q2', text: 'もう一つの問い' }], columns: { q1: Object.keys(cards), q2: [], inbox: [] }, cards, links, resources: [], chat: [], createdAt: at, updatedAt: at }))

const watch = () => p.evaluate(() => { window.gaps = []; let was = performance.now(); const f = (t) => { gaps.push(t - was); was = t; window.on = requestAnimationFrame(f) }; window.on = requestAnimationFrame((t) => { was = t; f(t) }) })
const gaps = async (name) => {
  const g = (await p.evaluate(() => (cancelAnimationFrame(window.on), gaps.slice(2)))).sort((a, b) => a - b)
  const r = { コマ: g.length, 九割五分: Math.round(g[Math.floor(g.length * 0.95)]), 最大: Math.round(g.at(-1)) }
  console.log(`  ${name}`, r)
  assert.ok(r.九割五分 <= 18, `${name}：${r.九割五分}ms`)
  assert.ok(r.最大 <= 34, `${name}：最大${r.最大}ms`)
}

await run(async () => {
  await step('60枚の板が、すぐ開く', async () => {
    await p.goto(`http://localhost:${PORT}/#board-many`)
    await p.locator('.column').first().waitFor()
    await settle()
    const ms = await p.evaluate(async () => {
      const b = document.querySelector('.open-board')
      const t = performance.now()
      b.click()
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      return document.querySelectorAll('.spot').length === 60 ? performance.now() - t : Infinity
    })
    console.log('  開くまで', Math.round(ms), 'ms')
    assert.ok(ms < 500)
    await settle()
    await shot('多い板')
  })
  await step('全体を見て、動かし、拡大しても滑らか', async () => {
    await watch()
    await p.keyboard.press('Shift+1')
    await p.waitForTimeout(500)
    await gaps('全体を見る')
    await shot('多い板の全体')
    const c = await center(p.locator('.canvas'))
    await p.mouse.move(...c)
    await watch()
    for (let i = 0; i < 40; i++) { await p.mouse.wheel(i < 20 ? 24 : -24, 10); await p.waitForTimeout(12) }
    await gaps('スクロール')
    await watch()
    await p.keyboard.down('Control')
    for (let i = 0; i < 40; i++) { await p.mouse.wheel(0, i < 20 ? -12 : 12); await p.waitForTimeout(12) }
    await p.keyboard.up('Control')
    await gaps('拡大と縮小')
  })
  await step('つかんで動かしても滑らかで、指の先からずれない', async () => {
    // 一枚を選び、そこへ寄る。
    await p.keyboard.press('Shift+1')
    await settle()
    await p.locator('.spot').nth(20).click({ position: { x: 12, y: 6 } })
    await p.keyboard.press('Shift+2')
    await settle()
    await p.keyboard.press('Escape')
    const id = await p.locator('.spot').evaluateAll((l) => l.find((e) => { const r = e.getBoundingClientRect(); const c = document.querySelector('.canvas').getBoundingClientRect(); return r.left > c.left + 60 && r.top > c.top + 60 && r.right < c.right - 60 && r.bottom < c.bottom - 120 })?.dataset.spot)
    const b = await p.locator(`[data-spot="${id}"]`).boundingBox()
    const from = [b.x + 60, b.y + 16]
    await p.mouse.move(...from)
    await p.mouse.down()
    await watch()
    // ⌘を押している間は、近い材料にそろえないので、ずれを測れる。
    await p.keyboard.down('Control')
    await p.mouse.move(from[0] + 90, from[1] + 70, { steps: 60 })
    await p.waitForTimeout(80)
    await gaps('つかんで動かす')
    const now = await p.locator(`[data-spot="${id}"]`).boundingBox()
    console.log('  指とのずれ', Math.abs(now.x - b.x - 90).toFixed(2), Math.abs(now.y - b.y - 70).toFixed(2), 'px')
    assert.ok(Math.abs(now.x - b.x - 90) <= 1 && Math.abs(now.y - b.y - 70) <= 1)
    await p.keyboard.up('Control')
    await p.mouse.up()
    await settle()
  })
  await step('押すとすぐ選ばれ、囲む間も滑らか', async () => {
    await p.keyboard.press('Escape')
    const ms = await p.evaluate(async () => {
      const r0 = document.querySelector('.canvas').getBoundingClientRect()
      const el = [...document.querySelectorAll('.spot .card')].find((e) => { const r = e.getBoundingClientRect(); return r.left > r0.left && r.top > r0.top && r.top < r0.bottom - 150 })
      const r = el.getBoundingClientRect()
      const o = { bubbles: true, pointerId: 1, isPrimary: true, button: 0, clientX: r.left + 40, clientY: r.top + 12, pointerType: 'mouse' }
      const t = performance.now()
      el.dispatchEvent(new PointerEvent('pointerdown', o))
      el.dispatchEvent(new PointerEvent('pointerup', o))
      await new Promise((f) => requestAnimationFrame(() => setTimeout(f)))
      return el.classList.contains('sel') ? performance.now() - t : Infinity
    })
    console.log('  選ぶまで', Math.round(ms), 'ms')
    assert.ok(ms < 100)
    await p.keyboard.press('Shift+1')
    await settle()
    const r = await p.locator('.canvas').boundingBox()
    await p.mouse.move(r.x + 16, r.y + 10)
    await p.mouse.down()
    await watch()
    await p.mouse.move(r.x + r.width - 60, r.y + r.height - 100, { steps: 60 })
    await gaps('囲む')
    await p.mouse.up()
    assert.ok((await p.locator('.card.sel').count()) > 30)
    await shot('多い板で囲んだ')
  })
})
