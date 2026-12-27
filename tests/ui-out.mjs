// 本物のブラウザで、1つの記事を4つの先（HTML、Markdown、note、X）へ書き出す所を通す。使い方は ui.mjs と同じ。
// noteやXのサイトには触れない。貼り付けは、一般的な編集欄に貼って確かめる。
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
process.env.SEED = '3'
const { ctx, data, p, PORT, run, settle, shot, step, drag, center } = await import('./harness.mjs')

const url = `http://localhost:${PORT}`
const ID = 'article-0000'
const path = join(data, 'inquiries', `${ID}.json`)
const read = () => JSON.parse(readFileSync(path, 'utf8'))
const undo = async () => { await p.keyboard.press('ControlOrMeta+z'); await settle() }
const saved = async (press) => {
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), press()])
  return { name: d.suggestedFilename(), data: readFileSync(await d.path()) }
}
const clip = () => p.evaluate(async () => {
  const out = {}
  for (const item of await navigator.clipboard.read()) for (const t of item.types) {
    const b = await item.getType(t)
    out[t] = t.startsWith('image/') ? await (async () => {
      const bmp = await createImageBitmap(b)
      const c = new OffscreenCanvas(bmp.width, bmp.height)
      const x = c.getContext('2d')
      x.drawImage(bmp, 0, 0)
      const d = x.getImageData(0, 0, bmp.width, bmp.height).data
      const seen = new Set()
      let edge = 0
      for (let i = 0; i < d.length; i += 4) {
        const k = (i / 4) % bmp.width
        const y = Math.floor(i / 4 / bmp.width)
        seen.add((d[i] >> 4 << 8) | (d[i + 1] >> 4 << 4) | (d[i + 2] >> 4))
        if ((k < 4 || y < 4 || k >= bmp.width - 4 || y >= bmp.height - 4) && d[i] + d[i + 1] + d[i + 2] < 600) edge++
      }
      return { w: bmp.width, h: bmp.height, colors: seen.size, edge }
    })() : await b.text()
  }
  return out
})
const dest = async (name) => { await p.getByRole('radiogroup', { name: '載せる先' }).getByRole('radio', { name, exact: true }).click(); await p.getByText('画像にしています').first().waitFor({ state: 'detached', timeout: 20000 }); await settle() }
const primary = p.locator('#out-next')
/** ZIPの中身（圧縮なし） */
const unzip = (b) => {
  const out = {}
  for (let i = 0; b.readUInt32LE(i) === 0x04034b50;) {
    const [size, n, x] = [b.readUInt32LE(i + 18), b.readUInt16LE(i + 26), b.readUInt16LE(i + 28)]
    const at = i + 30 + n + x
    out[b.subarray(i + 30, i + 30 + n).toString()] = b.subarray(at, at + size)
    i = at + size
  }
  return out
}
const SECRET = /東の窓辺|\/Users\/|article-0000|res-shared|photo-gps|GPS|data-cite|data-part|"kind"|一般的な説明/
let before

await run(async () => {
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url })
  await step('記事に、点検と書き出しで難しいものを混ぜる', async () => {
    await p.goto(url)
    // 位置情報の入った写真
    const jpg = Buffer.from(await p.evaluate(async () => {
      const c = new OffscreenCanvas(480, 300)
      const x = c.getContext('2d')
      const g = x.createLinearGradient(0, 0, 480, 300)
      g.addColorStop(0, '#2f6f73'); g.addColorStop(1, '#e0b060')
      x.fillStyle = g; x.fillRect(0, 0, 480, 300)
      return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())]
    }))
    const exif = Buffer.from('Exif\0\0GPSLatitude 35.6812 GPSLongitude 139.7671')
    const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2])
    writeFileSync(join(data, 'resources', 'photo-gps.bin'), Buffer.concat([jpg.subarray(0, 2), head, exif, jpg.subarray(2)]))
    writeFileSync(join(data, 'resources', 'photo-gps.json'), JSON.stringify({ resource: { id: 'photo-gps', type: 'image', title: 'photo', addedAt: '2026-12-01T00:00:00Z' }, mime: 'image/jpeg' }))
    const d = read()
    d.premises = ['東の窓辺に置いている', '鉢は直径12cm']
    const cite = `${ID}-c`
    d.cards.m1 = { id: 'm1', kind: 'memo', text: '葉が垂れたのは水のやりすぎの後だった', createdAt: d.createdAt }
    d.columns.inbox.push('m1')
    d.article.parts.push(
      { id: 'q1', type: 'h', level: 3, text: [{ t: '置き場所と*記号*の確かめ' }] },
      { id: 'q2', type: 'table', rows: [[[{ t: '場所' }], [{ t: '夜の気温' }]], [[{ t: '東の窓辺' }], [{ t: '8℃' }, { c: [cite] }]], [[{ t: '部屋の中央' }], [{ t: '14℃' }]]] },
      { id: 'q3', type: 'image', imageId: 'photo-gps', text: [{ t: '置いている棚' }] },
      { id: 'q4', type: 'p', text: [{ t: '記録は/Users/hanako/plants/log.csvに付け、' }, { t: '太字', b: true }, { t: 'で残す。質問はhanako@example.comへ。' }, { c: ['m1'] }] },
      { id: 'q5', type: 'quote', text: [{ t: '根は低温で水を吸わなくなるとみられる。' }, { c: [cite] }] },
      { id: 'q6', type: 'code', code: 'if (dry > 3) water()\n# <終わり>' },
      { id: 'q7', type: 'p', text: [{ t: '暖房を切る夜は、床から離すと冷えにくいかもしれない。', g: true }] },
    )
    d.article.todos = [{ id: 't1', text: '10℃の根拠をもう1つ探す' }]
    writeFileSync(path, JSON.stringify(d))
    before = JSON.stringify(read().article)
    await p.goto(`${url}/#${ID}/read`)
    await p.locator('.article.read').waitFor()
  })
  await step('読む表示から、書き出す画面を開いて戻れる', async () => {
    await p.getByRole('button', { name: '書き出す' }).click()
    await p.locator('.out').waitFor()
    assert.ok(p.url().endsWith('/out/html'))
    await settle()
    await shot('HTML')
    await p.keyboard.press('Escape')
    await p.locator('.article.read').waitFor()
    await p.keyboard.press('x')
    await p.locator('.out').waitFor()
    await settle()
  })
  await step('HTMLは1つのファイルで、通信を止めても、スクリプトなしで同じに見える', async () => {
    const f = await saved(() => primary.click())
    const html = f.data.toString()
    assert.equal(f.name, 'アロカシアの冬越し.html')
    assert.ok(!/<script|<link|@import|url\((?!["']?data:)|src="(?!data:)/i.test(html))
    assert.ok(!html.includes('GPSLatitude') && !Buffer.from(html).includes(Buffer.from('GPSLatitude').toString('base64').slice(0, 10)))
    assert.ok(!/article-0000|res-shared|photo-gps|一般的な説明/.test(html))
    const file = join(data, 'out.html')
    writeFileSync(file, f.data)
    const far = await ctx.browser().newContext({ offline: true, javaScriptEnabled: false, viewport: { width: 1000, height: 900 } })
    const q = await far.newPage()
    const asked = []
    q.on('request', (r) => !r.url().startsWith('data:') && asked.push(r.url()))
    await q.goto(`file://${file}`)
    await q.waitForTimeout(400)
    assert.equal(asked.length, 1, asked.join())
    const look = (l) => l.first().evaluate((e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.borderTopColor, s.fontSize, s.color, Math.round(e.getBoundingClientRect().height)].join() })
    assert.equal(await look(q.locator('main .f-key')), await look(p.frameLocator('.out-page .part.figure iframe').first().locator('.f-key')))
    assert.ok(await q.locator('main img').evaluate((e) => e.naturalWidth > 100))
    assert.ok(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const font = (l) => l.evaluate((e) => getComputedStyle(e).fontFamily)
    assert.ok((await font(q.locator('body'))).split(',')[0].length > 0)
    if (process.env.SHOTS) { await q.screenshot({ path: join(process.env.SHOTS, 'html-file.png'), fullPage: true }); await q.emulateMedia({ media: 'print' }); await q.screenshot({ path: join(process.env.SHOTS, 'html-print.png'), fullPage: true }) }
    await far.close()
  })
  await step('点検が、表に残った前提の言葉、場所、連絡先、残りの確かめを挙げる', async () => {
    const text = await p.locator('.finds').innerText()
    for (const x of ['東の窓辺', '/Users/hanako', 'hanako@example.com', '10℃の根拠をもう1つ探す', '自分のメモが根拠の文']) assert.ok(text.includes(x), `${x}がない: ${text}`)
    await p.locator('.finds').scrollIntoViewIfNeeded()
    await shot('点検')
  })
  const row = (t) => p.locator('.find-group li').filter({ hasText: t }).first()
  await step('見つけた所へ飛び、書き出し用だけ言い換え、取り消せる', async () => {
    await dest('note')
    await row('東の窓辺').getByRole('button', { name: '見る' }).click()
    await settle()
    assert.ok(await p.locator('[data-out="q2"]').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0 }))
    await row('東の窓辺').getByRole('button', { name: '言い換える' }).click()
    await p.keyboard.type('窓の近く')
    await p.keyboard.press('Enter')
    await settle()
    assert.equal(await row('東の窓辺').count(), 0)
    assert.ok(read().outs.note.edits.q2)
    await undo()
    assert.equal(await row('東の窓辺').count(), 1)
    await p.keyboard.press('ControlOrMeta+Shift+z')
    await settle()
    assert.equal(await row('東の窓辺').count(), 0)
  })
  await step('「点検を見る」で、まだ見ていない所と、記事の中の場所が出る', async () => {
    await p.locator('.out-page').evaluate((e) => e.scrollTo(0, 0))
    await primary.click()
    await settle()
    assert.ok(await p.evaluate(() => !!document.activeElement.closest('.find-group li')))
    assert.ok((await p.locator('.out-page').evaluate((e) => e.scrollTop)) > 0)
  })
  await step('文を直し、場所と連絡先を消し、残りは「このままでよい」にする', async () => {
    const e = p.locator('[data-out="q4"] .rich')
    await e.click()
    await p.keyboard.press('ControlOrMeta+a')
    await p.keyboard.type('記録は表に付ける。')
    await p.keyboard.press('Escape')
    await settle()
    const text = await p.locator('.finds').innerText()
    assert.ok(!text.includes('/Users') && !text.includes('hanako@'))
    assert.ok((await p.locator('[data-out="q4"]').innerText()).includes('書き出し用に直した'))
    await shot('note')
  })
  await step('AIの点検は押した時だけ動き、記事にない引用は捨てる', async () => {
    await p.getByRole('button', { name: 'AIにも見てもらう' }).click()
    await p.getByText('AIは1件を挙げました').waitFor({ timeout: 8000 })
    assert.ok((await p.locator('.finds').innerText()).includes('生活の時間が分かります'))
  })
  await step('Cで点検を示し、見終わると、題名、本文、画像の順にコピーする', async () => {
    while (await p.locator('.find-group').count()) await p.locator('.find-group').first().getByRole('button', { name: /このままでよい/ }).last().click()
    await settle()
    assert.ok((await primary.innerText()).includes('題名をコピー'))
    await p.locator('.out-side h2').first().click()
    await p.keyboard.press('c')
    await settle()
    assert.equal((await clip())['text/plain'], 'アロカシアの冬越し')
    await p.keyboard.press('c')
    await settle()
    const c = await clip()
    assert.ok(!SECRET.test(c['text/html'] + c['text/plain']), c['text/plain'])
    const marks = c['text/plain'].match(/【ここに画像\d+】/g)
    const n = await p.locator('.out-page .shot').count()
    assert.equal(marks.length, n)
    assert.ok(/<h2>/.test(c['text/html']) && /<h3>/.test(c['text/html']) && /<blockquote>/.test(c['text/html']) && /<pre>/.test(c['text/html']))
    assert.ok(!/<table|<h1/.test(c['text/html']))
    for (const m of new Set(c['text/plain'].match(/\[\d+\]/g))) assert.ok(c['text/plain'].split('出典').at(-1).includes(m), m)
    await shot('note-画像へ')
    for (let i = 0; i < n; i++) {
      await p.keyboard.press('c')
      await settle()
      const img = (await clip())['image/png']
      assert.ok(img.w >= 480 && img.h >= 100 && img.colors > 3, JSON.stringify(img))
      assert.equal(img.w === 480 ? 0 : img.edge, 0, `画像${i + 1}の端に字がかかっています`)
    }
    await p.getByText('すべてコピーしました').waitFor()
  })
  await step('中身を直すと、直した所だけ、済んだ印が外れる', async () => {
    await p.getByRole('textbox', { name: '書き出す題名' }).fill('アロカシアを冬に枯らさない')
    await settle()
    assert.ok((await primary.innerText()).includes('題名をコピー'))
    assert.equal(await p.locator('.steps .done').count(), 3)
  })
  await step('一般的な編集欄に貼ると、見出し、太字、引用、リンクの形が残る', async () => {
    await p.locator('.steps').getByRole('button', { name: 'もう一度' }).last().click()
    await settle()
    const q = await ctx.newPage()
    await q.goto(url)
    await q.evaluate(() => { document.body.innerHTML = '<div id="e" contenteditable style="min-height:200px"></div>'; document.querySelector('#e').focus() })
    await q.keyboard.press('ControlOrMeta+v')
    await q.waitForTimeout(300)
    const got = await q.evaluate(() => Object.fromEntries(['h2', 'h3', 'blockquote', 'pre', 'ul li', 'a[href^="https"]', 'strong, b'].map((s) => [s, document.querySelectorAll(`#e ${s}`).length])))
    for (const [k, v] of Object.entries(got)) assert.ok(v > 0, `${k} ${JSON.stringify(got)}`)
    await q.close()
  })
  await step('画像をまとめて保存でき、位置情報が残らない', async () => {
    const f = await saved(() => p.getByRole('button', { name: /まとめて保存/ }).click())
    const files = unzip(f.data)
    assert.equal(Object.keys(files).length, await p.locator('.out-page .shot').count())
    assert.ok(!f.data.includes('GPSLatitude') && !f.data.includes('Exif'))
  })
  await step('MarkdownはZIPで保存し、記号を逃がし、画像の場所が合う', async () => {
    await dest('Markdown')
    await p.getByRole('radio', { name: 'ファイルの中身' }).click()
    await shot('Markdown')
    const f = await saved(() => primary.click())
    assert.equal(f.name, 'アロカシアの冬越し.zip')
    const files = unzip(f.data)
    const names = Object.keys(files)
    const md = files[names.find((x) => x.endsWith('.md'))].toString()
    assert.ok(md.startsWith('# アロカシアの冬越し\n'))
    assert.ok(md.includes('\\*記号\\*') && md.includes('```') && /\|.*\|/.test(md))
    for (const [, src] of md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) assert.ok(names.some((x) => x.endsWith(`/${src}`)), src)
    assert.ok(!f.data.includes('GPSLatitude'))
    // noteで直した文は、ほかの先には効かない。
    assert.ok(md.includes('東の窓辺'))
  })
  const card = (i) => p.locator('.post').nth(i)
  await step('Xは段落から分けられ、どれも長さに収まる', async () => {
    await dest('X')
    await shot('X-はじめ')
    await p.getByRole('button', { name: '段落から分ける' }).click()
    await settle()
    assert.ok((await p.locator('.post').count()) > 4)
    assert.equal(await p.locator('.post.over').count(), 0)
    await shot('X-段落から')
  })
  await step('AIの案に替えても、もとの分け方に取り消しで戻れる。記事にない数字は知らせる', async () => {
    const n = await p.locator('.post').count()
    await p.getByRole('button', { name: '分け直す' }).click()
    await p.getByRole('menuitem', { name: /AIに/ }).click()
    await p.getByText('AIの案で').waitFor({ timeout: 8000 })
    await settle()
    assert.equal(await p.locator('.post').count(), 4)
    assert.ok(!(await card(0).locator('textarea').inputValue()).includes('b1'))
    assert.ok((await card(2).innerText()).includes('99'))
    assert.ok((await p.locator('.thread .checks').first().innerText()).includes('かもしれない'))
    await shot('X-AIの案')
    await undo()
    assert.equal(await p.locator('.post').count(), n)
  })
  await step('ドラッグとキーで並べ替え、分け、つなぐ', async () => {
    const t = (i) => card(i).locator('textarea').inputValue()
    const [a, b] = [await t(0), await t(1)]
    await drag(card(0).locator('.grip, header button').first(), card(1).locator('header'), 30)
    assert.equal(await t(0), b)
    await undo()
    assert.equal(await t(0), a)
    await card(0).locator('textarea').click()
    await p.keyboard.press('Alt+ArrowDown')
    await settle()
    assert.equal(await t(1), a)
    await undo()
    const n = await p.locator('.post').count()
    await card(0).locator('textarea').evaluate((e) => { e.focus(); e.setSelectionRange(6, 6) })
    await p.keyboard.press('ControlOrMeta+Enter')
    await settle()
    assert.equal(await p.locator('.post').count(), n + 1)
    await p.keyboard.press('Backspace')
    await settle()
    assert.equal(await p.locator('.post').count(), n)
  })
  await step('長すぎる投稿はコピーできず、何字多いか分かる', async () => {
    const e = card(0).locator('textarea')
    const was = await e.inputValue()
    await e.fill('あ'.repeat(145))
    await settle()
    assert.ok((await card(0).innerText()).includes('5字多い'))
    assert.ok(await card(0).getByRole('button', { name: '文をコピー' }).isDisabled())
    await shot('X-長すぎ')
    await e.fill(was)
    await settle()
  })
  await step('文と画像を1つずつコピーし、どこまで写したか残る', async () => {
    await card(0).getByRole('button', { name: '文をコピー' }).click()
    await settle()
    assert.equal((await clip())['text/plain'], await card(0).locator('textarea').inputValue())
    await p.reload()
    await p.locator('.post').first().waitFor()
    await settle()
    assert.ok((await p.locator('.steps').innerText()).includes('1/'))
    const pic = p.locator('.post').filter({ has: p.locator('.post-pics img') }).first()
    await pic.getByRole('button', { name: /画像\d?をコピー/ }).first().click()
    await settle()
    assert.ok((await clip())['image/png'].colors > 3)
  })
  await step('長文の記事の形に替えても、分けた投稿は残る', async () => {
    const n = await p.locator('.post').count()
    await p.getByRole('radio', { name: '長文の記事' }).click()
    await p.getByText('有料プランだけで使えます').waitFor()
    await settle()
    await shot('X-長文')
    await p.getByRole('radio', { name: '続ける投稿' }).click()
    assert.equal(await p.locator('.post').count(), n)
  })
  await step('元の記事は変わらず、記事を直すと食い違いを知らせる', async () => {
    assert.equal(JSON.stringify(read().article), before)
    await p.keyboard.press('Escape')
    await p.keyboard.press('Escape')
    await p.locator('.article:not(.out-page)').waitFor()
    if (await p.locator('.article.read').count()) await p.getByRole('button', { name: '編集する' }).click()
    const e = p.locator('[data-part="q4"] .rich').first()
    await e.scrollIntoViewIfNeeded()
    await e.click()
    await p.keyboard.press('End')
    await p.keyboard.type('追記。')
    await settle()
    await p.getByRole('button', { name: '書き出す' }).click()
    await dest('note')
    const s = p.locator('[data-out="q4"] .out-stale')
    await s.scrollIntoViewIfNeeded()
    await shot('食い違い')
    assert.ok((await p.locator('[data-out="q4"] .rich').innerText()).includes('記録は表に付ける'))
    await s.getByRole('button', { name: '直した文のまま使う' }).click()
    assert.equal(await s.count(), 0)
  })
})
