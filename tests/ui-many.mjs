// 記事が200本ある時の、一覧、検索、スクロールの速さを測る。使い方は ui.mjs と同じ。
import assert from 'node:assert/strict'
process.env.SEED = '200'
process.env.THEMES = '1'
const { p, PORT, run, shot, step } = await import('./harness.mjs')
const url = `http://localhost:${PORT}`

await run(async () => {
  await step('200本の一覧がすぐ出る', async () => {
    const times = []
    for (let i = 0; i < 3; i++) {
      await p.goto('about:blank')
      const t = Date.now()
      await p.goto(`${url}/#articles`)
      await p.locator('.tile').first().waitFor()
      times.push(Date.now() - t)
    }
    const api = await p.evaluate(async () => { const t = performance.now(); const r = await (await fetch('/api/articles')).text(); return [Math.round(performance.now() - t), Math.round(r.length / 1024)] })
    console.log(`  表示まで ${times.join('、')}ミリ秒。要約の取得 ${api[0]}ミリ秒、${api[1]}KB`)
    assert.equal(await p.locator('.tile').count(), 200)
    assert.ok(Math.max(...times) < 1500)
    await p.waitForTimeout(800)
    await shot('200本')
  })
  await step('一文字ごとの候補が、次のコマまでに出る', async () => {
    const got = await p.evaluate(async () => {
      const el = document.getElementById('shelf-ask')
      const put = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      const out = []
      for (const q of ['冬', '冬の', '冬の水', '冬の水や', '冬の水やり', '冬の水やりの間隔はどのくらいだっけ', 'SQL', '10円玉']) {
        const t = performance.now()
        put.call(el, q)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
        out.push(Math.round(performance.now() - t))
      }
      return out
    })
    console.log(`  候補まで ${got.join('、')}ミリ秒`)
    assert.ok(Math.max(...got) < 100)
    await p.locator('#shelf-ask').fill('')
    await p.locator('.tile').first().waitFor()
  })
  await step('スクロールしても、コマが落ちにくい', async () => {
    await p.waitForTimeout(500)
    const gaps = await p.evaluate(async () => {
      const box = document.querySelector('.home')
      const out = []
      let last = performance.now()
      const end = last + 5000
      while (last < end) {
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        out.push(now - last)
        last = now
        box.scrollTop += 14
      }
      return out.sort((a, b) => a - b)
    })
    const at = (q) => Math.round(gaps[Math.floor(gaps.length * q)])
    console.log(`  コマの間隔 真ん中${at(0.5)}、95%${at(0.95)}、一番長い${Math.round(gaps.at(-1))}ミリ秒。50ミリ秒を超えたのは${gaps.filter((g) => g > 50).length}回`)
    assert.ok(at(0.95) < 34)
    assert.ok(await p.locator('.pic-in iframe').count() < 24)
  })
})
