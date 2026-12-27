// 本物のブラウザで、分かったことが見える列を通す。使い方は ui.mjs と同じ。
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { data, p, PORT, run, settle, shot, step } from './harness.mjs'

const url = `http://localhost:${PORT}`
const press = (k) => p.keyboard.press(k)
const at = '2026-12-01T00:00:00.000Z'
const src = (page) => ({ resourceId: 'r', title: '学習科学の本', page })
const C = {
  a: ['view', '知識は、事実、概念、手続き、メタ認知の4つに分けられる。', src(4)],
  b: ['ai', '誤りは4つに分かれる。文の単位の誤った信念、欠陥のある考えの型、分類の取り違え、枠組みの欠落である。それぞれ直し方が違い、前の2つは正しい情報を示せば直りやすいが、後の2つは分類そのものを作り直す必要がある。'],
  e: ['ai', '心臓が血液に酸素を与える、という思い込み'],
  t: ['fact', '覚えているかを見るテストと、別の場面で使えるかを見るテストは分けて考える。', src(12)],
  o: ['view', '要約を読むだけで十分に理解できた、と答えた人もいた。', src(20)],
  i: ['ai', '著者は二人で、初版は1998年に出た。'],
  k: ['memo', '知識にも種類があり、それを正しく見分けることも理解の一つ'],
  n: ['memo', '「理解とは何か」ではなく、何ができていなければ理解できていないのかで輪郭を出す考え方'],
  s: ['memo', '浅さは、次のどれかに当てはまる状態と言えそう。\n1. 事柄だけを知っていて、背景を知らないので別の場面で使えない\n2. 覚えただけの段階で止まっている\n3. 4つの誤りのどれかが残っている'],
  u: ['memo', '覚える、使うの二つのテストが、理解と応用を分けて確かめる手がかりになる'],
  m1: ['memo', '人に教えるつもりで読むと、要点を整理しやすい'],
  m2: ['view', '間を空けて繰り返すと長く残る。', src(30)],
  z: ['memo', 'あとで確かめる：読む順番の比較'],
}
const doc = {
  id: 'gist-desk', rev: 1, title: 'AIに要約させると理解は浅くなるのか', premises: [],
  questions: [{ id: 'q1', text: '理解が浅いとはどういうこと？' }, { id: 'q2', text: '自分で読むと何が変わる？' }, { id: 'q3', text: '要約以外ではどうか？' }],
  columns: { q1: ['a', 'b', 'e', 't', 'o', 'i', 'u', 'k', 'n', 's'], q2: ['m1', 'm2'], q3: [], inbox: ['z'] },
  cards: Object.fromEntries(Object.entries(C).map(([id, [kind, text, source]]) => [id, { id, kind, text, ...(source && { source }), createdAt: at }])),
  links: [['b', 'e', '例'], ['b', 'n'], ['a', 'k'], ['k', 's'], ['n', 's'], ['o', 's', '食い違う'], ['t', 'u'], ['a', 'u']].map(([a, b, label], i) => ({ id: `l${i}`, a, b, ...(label && { label }) })),
  resources: [{ id: 'r', type: 'web', title: '学習科学の本', site: 'example.com', url: 'https://example.com/a', addedAt: at }], chat: [], createdAt: at, updatedAt: at,
}
mkdirSync(join(data, 'inquiries'), { recursive: true })
writeFileSync(join(data, 'inquiries', 'gist-desk.json'), JSON.stringify(doc))
const saved = async () => { await p.waitForTimeout(500); return JSON.parse(readFileSync(join(data, 'inquiries', 'gist-desk.json'), 'utf8')) }
const col = (q) => p.locator(`[data-col="${q}"]`)
const card = (id) => p.locator(`[data-card="${id}"]`)
const fold = (q, name) => col(q).locator('.g-fold', { hasText: name })
const menu = async (q, name) => { await col(q).getByRole('button', { name: /の操作$/ }).first().click(); await p.getByRole('menuitem', { name }).click(); await settle() }
const drag = async (el, to, mid) => {
  await el.scrollIntoViewIfNeeded()
  const b = await el.boundingBox()
  await p.mouse.move(b.x + 30, b.y + Math.min(30, b.height / 2))
  await p.mouse.down()
  await p.mouse.move(b.x + 44, b.y + 40, { steps: 3 })
  const t = await to.boundingBox()
  await p.mouse.move(t.x + t.width / 2, t.y + Math.min(150, t.height / 2), { steps: 12 })
  await p.waitForTimeout(120)
  if (mid) await mid()
  await p.mouse.up()
  await settle()
}

await run(async () => {
  await step('答え、考察、根拠の件数が見え、考察のない問いは材料がそのまま並ぶ', async () => {
    await p.goto(`${url}/#gist-desk`)
    await p.locator('.g-idea').first().waitFor()
    await settle()
    assert.deepEqual(await col('q1').locator('.g-idea > .g-leaf').evaluateAll((l) => l.map((e) => e.dataset.card)), ['s', 'u'])
    assert.match(await fold('q1', '考察2件、材料3件から').innerText(), /食い違い1件/)
    assert.equal(await col('q1').locator('.g-peek span').count(), 2)
    await fold('q1', 'まだ使っていない材料1件').waitFor()
    assert.equal(await col('q2').locator('.col-cards .card').count(), 2)
    await shot('列')
  })
  await step('押すと元の材料まで開き、閉じると中も閉じる。開き直しても残る', async () => {
    await col('q1').locator('.g-peek').click()
    await settle()
    await col('q1').locator('.g-tree .g-fold').nth(1).click()
    await settle()
    await fold('q1', 'つながる材料1件').click()
    await settle()
    assert.match(await col('q1').innerText(), /例[\s\S]*心臓が血液/)
    await shot('開いた列')
    await p.reload()
    await card('e').waitFor()
    await fold('q1', '考察2件').click()
    await settle()
    assert.equal(await col('q1').locator('.g-tree').count(), 0)
    await fold('q1', '考察2件').click()
    await settle()
    assert.equal(await card('e').count(), 0)
  })
  await step('長い文は続きを読める。材料の選択とメニューは今までどおり', async () => {
    await col('q1').locator('.g-tree .g-fold').nth(1).click()
    await settle()
    const more = card('b').getByRole('button', { name: '続きを読む' })
    await more.click()
    await card('b').getByRole('button', { name: '短くする' }).waitFor()
    assert.equal(await p.locator('.card.sel').count(), 0)
    await card('b').locator('.card-text').click()
    assert.equal(await p.locator('.card.sel').count(), 1)
    await shot('考察の中で選ぶ')
    await press('Escape')
  })
  await step('考察の中の材料を、別の問いへつかんで運び、取り消せる', async () => {
    await drag(card('b'), col('q2'), async () => {
      assert.ok(await col('q2').locator('.card.hole').count(), '入る場所が見える')
      assert.equal(await col('q1').locator('.g-leaf.hole').count(), 1)
      await shot('考察の中から運ぶ')
    })
    assert.ok((await saved()).columns.q2.includes('b'))
    await p.locator('.toast', { hasText: '考察1つの根拠が減りました' }).waitFor()
    await press('ControlOrMeta+z')
    await settle()
    const d = await saved()
    assert.deepEqual(d.columns, doc.columns)
  })
  await step('空の問いへも運べる。元の列で離すと、何も変わらない', async () => {
    await drag(card('u'), col('q3'))
    assert.deepEqual((await saved()).columns.q3, ['u'])
    await press('ControlOrMeta+z')
    await settle()
    await card('u').scrollIntoViewIfNeeded()
    const u = await card('u').boundingBox()
    await p.mouse.move(u.x + 30, u.y + 20)
    await p.mouse.down()
    await p.mouse.move(u.x + 60, u.y - 60, { steps: 8 })
    await p.waitForTimeout(100)
    await p.mouse.up()
    await settle()
    assert.deepEqual((await saved()).columns, doc.columns)
  })
  await step('ほかの問いから運ぶと「まだ使っていない材料」に入り、開いて見える', async () => {
    await fold('q1', '考察2件').click()
    await settle()
    await drag(card('m1'), col('q1'), async () => {
      await p.locator('.g-coming').waitFor()
      await shot('考察のある列へ運ぶ')
    })
    assert.equal((await saved()).columns.q1.at(-1), 'm1')
    assert.ok(await card('m1').isVisible())
    await shot('使っていない材料に入った')
    await press('ControlOrMeta+z')
    await settle()
    await drag(card('z'), col('q1'))
    assert.ok((await saved()).columns.q1.includes('z'))
    await press('ControlOrMeta+z')
    await settle()
  })
  await step('複数を選んで、考察の列からまとめて運べる', async () => {
    await card('u').locator('.card-text').click()
    await card('i').locator('.card-text').click({ modifiers: ['Shift'] })
    await drag(card('i'), col('q2'))
    const d = await saved()
    assert.ok(d.columns.q2.includes('u') && d.columns.q2.includes('i'))
    await press('ControlOrMeta+z')
    await settle()
    assert.deepEqual((await saved()).columns, doc.columns)
  })
  await step('キーだけで、移り、開き、書き直し、別の問いへ送れる', async () => {
    await press('Escape')
    await card('s').focus()
    await press('w')
    await settle()
    await press('ArrowDown')
    assert.equal(await p.evaluate(() => document.activeElement.dataset.card), 'k')
    await press('ArrowRight')
    assert.match(await p.evaluate(() => document.activeElement.dataset.card), /^m/)
    await press('ArrowLeft')
    await card('k').focus()
    await press('Enter')
    await p.keyboard.type('。')
    await press('Enter')
    await settle()
    assert.match((await saved()).cards.k.text, /一つ。$/)
    await press('2')
    await settle()
    assert.ok((await saved()).columns.q2.includes('k'))
    await press('ControlOrMeta+z')
    await press('ControlOrMeta+z')
    await settle()
    await card('s').focus()
    await press('w')
    await settle()
    assert.equal(await col('q1').locator('.g-tree .g-leaf.g-is-idea').count(), 0)
  })
  await step('答えをその場で書き、直し、やめ、取り消せる', async () => {
    await col('q1').getByRole('button', { name: /答えはまだ/ }).click()
    await p.keyboard.type('覚えただけで、別の場面で使えない状態')
    await shot('答えを書く')
    await press('Enter')
    await settle()
    assert.equal((await saved()).questions[0].answer, '覚えただけで、別の場面で使えない状態')
    await shot('答えがある列')
    await col('q1').locator('.col-answer').click()
    await p.keyboard.type('。仮')
    await press('Escape')
    await settle()
    assert.equal((await saved()).questions[0].answer, '覚えただけで、別の場面で使えない状態')
    await p.getByRole('button', { name: 'やめた文を使う' }).click()
    await settle()
    assert.match((await saved()).questions[0].answer, /仮$/)
    await press('ControlOrMeta+z')
    await settle()
  })
  await step('すべて開く、閉じる、材料をすべて並べる、を切り替えられる', async () => {
    await menu('q1', 'すべて開く')
    for (const id of ['a', 'b', 'e', 'o', 't', 'i']) assert.equal(await card(id).count(), 1, id)
    await menu('q1', 'すべて閉じる')
    assert.equal(await col('q1').locator('.g-tree').count(), 0)
    await menu('q1', '材料をすべて並べて見る')
    assert.equal(await col('q1').locator('.col-cards .card').count(), 10)
    await shot('材料をすべて並べる')
    await menu('q1', '考察でまとめて見る')
    assert.equal(await col('q1').locator('.g-idea').count(), 2)
  })
  await step('探すと、畳んだ中の材料まで開いて見せる', async () => {
    await press('ControlOrMeta+k')
    await p.keyboard.type('心臓が')
    await press('Enter')
    await settle()
    assert.ok(await card('e').isVisible())
    await menu('q1', 'すべて閉じる')
  })
  await step('板へ行って戻ると、列は畳んだまま。考察から板へも行ける', async () => {
    await card('s').hover()
    await card('s').getByRole('button', { name: /の操作$/ }).click()
    await p.getByRole('menuitem', { name: '板で根拠をたどる' }).click()
    await p.locator('.canvas').waitFor()
    await settle()
    await shot('板で根拠をたどる')
    await p.getByRole('button', { name: 'すべての問い' }).click()
    await settle()
    assert.equal(await col('q1').locator('.g-idea').count(), 2)
  })
  await step('資料の文やほかのアプリの文を落としても、入る場所が見える', async () => {
    await p.evaluate(() => {
      const el = document.querySelector('[data-col="q1"]')
      const r = el.getBoundingClientRect()
      const dt = new DataTransfer()
      dt.setData('text/plain', '落とした文')
      window.fire = (type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.x + 80, clientY: r.y + 200 }))
      window.fire('dragover')
    })
    await p.locator('.g-coming').waitFor()
    await p.evaluate(() => window.fire('drop'))
    await settle()
    assert.ok(await p.locator('.g-rest .card', { hasText: '落とした文' }).isVisible())
    await press('ControlOrMeta+z')
    await settle()
  })
  await step('低い窓と狭い窓でも使える', async () => {
    await p.setViewportSize({ width: 1280, height: 720 })
    await settle()
    await shot('低い窓')
    await p.setViewportSize({ width: 760, height: 900 })
    await settle()
    await shot('狭い窓')
  })
})
