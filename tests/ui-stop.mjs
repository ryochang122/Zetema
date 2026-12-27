// 調査が止まりやすい所を、問いを立ててから答えるまで続けて通す。使い方は ui.mjs と同じ。
import assert from 'node:assert/strict'
import { col, ctx, errors, p, PORT, run, settle, shot, step } from './harness.mjs'

const [Q1, Q2] = ['冬は何℃まで耐えるか', '水はどれだけ減らすか']
const bar = p.locator('.k-step')
const next = async (text) => { await p.waitForFunction((t) => document.querySelector('.k-step > p')?.textContent.includes(t), text) }
await run(async () => {
  const page = await ctx.newPage()
  const foot = '<footer style="position:absolute;bottom:20px;font-size:12px">submit your manuscript | www.example.com</footer>'
  const sheet = (n, body) => `<section style="position:relative;height:1040px;break-after:page"><header style="font-size:12px">Journal of House Plants ${n}</header>${body}${foot}</section>`
  await page.setContent(`<style>@page{size:A4;margin:0}body{margin:0;font:17px/1.6 serif}section{padding:20px 60px;box-sizing:border-box}</style>${[
    '<h1>Alocasia winter care</h1><p>Plants kept at 15 degrees held all of their leaves through the winter. Plants kept at 8 degrees lost most of their leaves within three weeks, and the damage continued even after the pots were moved</p>',
    '<p>to a warmer room in the spring. Growers who waited for the soil to dry reported fewer cases of root rot than those who watered on a fixed day.</p>',
    '<p>The study followed only forty pots in one building, so the results may not hold for other homes.</p>',
  ].map((x, i) => sheet(i + 1, x)).join('')}`)
  const paper = await page.pdf({ preferCSSPageSize: true })
  await page.close()

  await step('問いを足すと、それが今の問いになり、次の一歩が出る', async () => {
    await p.goto(`http://localhost:${PORT}`)
    await p.getByLabel('調べたい問い').fill('アロカシアは冬をどう越すか')
    await p.getByRole('button', { name: '机を開く' }).click()
    await p.getByRole('textbox', { name: '小さな問い' }).fill(Q1)
    await p.keyboard.press('Enter')
    await p.locator('body').press('q')
    await p.keyboard.type(Q2)
    await p.keyboard.press('Enter')
    await settle()
    assert.match(await p.locator('.k-about').innerText(), new RegExp(Q1))
    await next('読む資料を探す')
    await shot('次の一歩')
  })
  await step('次の一歩から資料を探すと、手がかりが今の問いにつながる', async () => {
    await bar.getByRole('button', { name: '資料を探す' }).click()
    await p.locator('.k-kept').waitFor()
    await next('手がかり3件から')
    await bar.getByRole('button', { name: '手がかりを見る' }).click()
    await p.locator('.k-lead').first().getByRole('button', { name: '次に読む' }).click()
    await next('「Alocasia winter care」を読む')
  })
  await step('開けないページは、資料に入れず、PDFでつなぐ手順を出す', async () => {
    await bar.getByRole('button', { name: '読む', exact: true }).click()
    await p.locator('.k-fail').waitFor({ timeout: 30000 })
    assert.equal(await p.locator('.reader').count(), 0)
    await settle()
    await shot('開けなかった')
    errors.length = 0
  })
  await step('手で入れたPDFは、題名から手がかりにつながる', async () => {
    await p.locator('.k-fail input[type=file]').evaluate((el) => el.closest('.work') && true)
    const drop = await p.evaluateHandle((b) => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(b)], 'nss-11-155.pdf', { type: 'application/pdf' })); return d }, [...paper])
    // 手がかりの行ではなく、机のほかの所に落としても、つながる。
    await p.locator('.desk').dispatchEvent('drop', { dataTransfer: drop })
    await p.locator('.reader-title', { hasText: 'Alocasia winter care' }).waitFor()
    await p.locator('.textLayer span').first().waitFor()
    await settle()
    await shot('つながった')
  })
  await step('材料の候補を頼むと、原文とページの付いた候補が並ぶ', async () => {
    await p.locator('.k-pick-btn').click()
    await p.getByRole('button', { name: '候補を出す' }).last().click()
    await p.getByText('使えそうな所を探しています').first().waitFor()
    await p.locator('.k-picks li').nth(2).waitFor()
    assert.equal(await p.locator('.k-picks li').count(), 3)
    const src = await p.locator('.k-picks .k-src').allInnerTexts()
    // ページをまたぐ文も、柱と欄外の文を挟まずに一文になる。
    assert.ok(src.some((t) => t === 'Plants kept at 8 degrees lost most of their leaves within three weeks, and the damage continued even after the pots were moved to a warmer room in the spring.'), src.join('\n'))
    await settle()
    await shot('候補')
  })
  await step('置くと、今の問いの材料になる。原文の場所にも移れる', async () => {
    await p.getByRole('button', { name: '材料に置く' }).first().click()
    await settle()
    assert.equal(await col(Q1).locator('.card').count(), 1)
    await p.locator('.k-picks li').first().getByText('置きました').waitFor()
    await p.getByRole('button', { name: '原文で見る' }).nth(1).click()
    await p.locator('.textLayer .mark').first().waitFor()
    await settle()
    await shot('原文')
    await p.locator('.k-pick-btn').click()
    assert.equal(await p.locator('.k-picks li').count(), 3)
  })
  await step('日本語を並べても、柱や切れた文が混ざらない', async () => {
    await p.locator('.k-pair').click()
    await p.locator('.k-two').first().waitFor()
    await settle()
    const src = (await p.locator('.k-two .k-src').allInnerTexts()).join('\n')
    assert.doesNotMatch(src, /submit your|Journal of House/)
    assert.match(src, /were moved to a warmer room in the spring\./)
    await shot('日本語')
  })
  await step('読み終えたら、机へ戻らずに次の一歩へ進める', async () => {
    await p.locator('.k-after').waitFor()
    assert.match(await p.locator('.k-after').innerText(), /手がかり2件から/)
    await p.locator('.k-after').getByRole('button', { name: '手がかりを見る' }).click()
    await p.locator('.k-shelf').waitFor()
  })
  await step('「この資料から抜き出して」と書くだけで、候補になる', async () => {
    await p.getByRole('tab', { name: /^資料/ }).click()
    await p.locator('.rail .res').first().click()
    await p.locator('.reader').waitFor()
    await p.locator('.k-about button').click()
    await p.getByRole('menuitemradio', { name: Q2 }).click()
    const box = p.getByRole('textbox', { name: 'AIに聞く' })
    await box.fill('この資料で今の小さい問いに関連する記述を抽出して')
    assert.match(await p.locator('.t-way').innerText(), /資料から抜き出す/)
    await settle()
    await shot('抜き出しを頼む')
    await p.keyboard.press('Enter')
    await p.locator('.answer .k-kept', { hasText: '候補を見る' }).waitFor()
    await p.locator('.k-picks li').first().waitFor()
    assert.match(await p.locator('.answer').last().innerText(), new RegExp(Q2))
    await settle()
    await shot('抜き出した')
  })
  await step('材料がそろうと答えを書く所へ進み、答えたら次の問いへ', async () => {
    await p.getByRole('button', { name: '材料に置く' }).first().click()
    await p.getByRole('button', { name: '材料に置く' }).first().click()
    await p.getByRole('button', { name: '材料に置く' }).first().click()
    await settle()
    await p.locator('.k-after').getByRole('button', { name: '答えを書く' }).click()
    await p.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.id !== 'ask')
    await p.keyboard.type('土が乾くまで待つ')
    await p.locator('.top h1').click({ position: { x: 2, y: 2 } })
    await p.keyboard.press('Escape')
    assert.match(await col(Q2).innerText(), /土が乾くまで待つ/)
    await p.locator('.k-new').waitFor()
    await shot('答えた')
  })
  await step('一覧に、次の一歩が出る。開き直しても今の問いを覚えている', async () => {
    await p.getByText('このパソコンに保存済み').waitFor()
    await p.locator('.top a.icon-btn').click()
    await p.locator('.k-row-next').waitFor()
    await settle()
    await shot('一覧')
    await p.locator('.inquiries .row').first().click()
    await p.locator('.column').first().waitFor()
    assert.match(await p.locator('.k-about').innerText(), new RegExp(Q2))
    // 候補は資料と一緒に残るので、頼み直さずに見られる。
    await p.locator('.rail .res').first().click()
    await p.locator('.k-pick-btn').click()
    assert.equal(await p.locator('.k-picks li').count(), 3)
  })
})
