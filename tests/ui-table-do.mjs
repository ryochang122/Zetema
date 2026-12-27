// 表の操作を、表のアプリの作法（docs/table-review-prompt.md のT1からT9）で通す。
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { data, drag, p, PORT, run, settle, shot, step } from './harness.mjs'

const narrow = Number(process.env.W ?? 1440) < 760
const [BIRDS, BIG] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
const at = '2026-12-01T00:00:00.000Z'
const long = 'さえずりは高く澄んでいて、二つの音を交互にくり返す。朝の早い時間によく聞こえ、同じ場所で何分も続くことがある。ほかの鳥の声と重なる時は、くり返しの速さと高さを手がかりにすると聞き分けやすい。冬は短い地鳴きだけになるので、さえずりだけを覚えていると見落としてしまう。'
/** 行と列の数を決めて、机を1つ置く。fillは、そのマスに材料があるか */
const desk = (id, title, rows, qs, fill) => {
  const d = { id, title, createdAt: at, updatedAt: at, premises: '', questions: qs.map((text, i) => ({ id: `${id}-q${i}`, text })), rows: rows.map((text, i) => ({ id: `${id}-r${i}`, text })), layout: 'table', cards: {}, columns: { inbox: [] }, resources: [], chat: [] }
  qs.forEach((_, x) => {
    d.columns[`${id}-q${x}`] = []
    rows.forEach((r, y) => {
      const text = fill(x, y, r)
      if (!text) return
      const c = `${id}-c${x}-${y}`
      d.cards[c] = { id: c, kind: 'memo', text, createdAt: at, rows: [`${id}-r${y}`] }
      d.columns[`${id}-q${x}`].push(c)
    })
  })
  mkdirSync(join(data, 'inquiries'), { recursive: true })
  writeFileSync(join(data, 'inquiries', `${id}.json`), JSON.stringify(d))
}
const read = async (id) => { await p.waitForTimeout(900); return JSON.parse(readFileSync(join(data, 'inquiries', `${id}.json`), 'utf8')) }
const now = () => p.evaluate(() => { const e = document.activeElement; const c = e?.closest('[data-cell]'); return c ? `${c.getAttribute('aria-label')}${e.matches('.card') ? '材料' : e.closest('.editor') ? '書く' : '空き'}` : e?.tagName })
const cell = (row, q) => p.locator(`td[aria-label="「${row}」の「${q}」"]`)
const key = async (k) => { await p.keyboard.press(k); await p.waitForTimeout(60) }
const undo = () => p.locator('.top').getByRole('button', { name: '取り消す', exact: true }).click()
const open = async (id) => { await p.goto(`http://localhost:${PORT}/#/`); await p.goto(`http://localhost:${PORT}/#${id}`); await p.locator('.tb, .start').first().waitFor(); await settle() }
const paste = (text, sel) => p.evaluate(([t, s]) => { const dt = new DataTransfer(); dt.setData('text/plain', t); (s ? document.querySelector(s) : document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })) }, [text, sel])
/** 固定した見出しに隠れず、画面の中に全部見えているか */
const clear = () => p.evaluate(() => {
  const r = document.activeElement.getBoundingClientRect()
  const w = document.querySelector('.tb-wrap').getBoundingClientRect()
  const h = document.querySelector('.tb-corner').getBoundingClientRect()
  return r.left >= h.right - 1 && r.top >= h.bottom - 1 && r.right <= w.right + 1 && r.bottom <= w.bottom + 1
})

desk(BIRDS, '身近な野鳥の見分け方', ['シジュウカラ', 'メジロ', 'ウグイス'], ['見た目', '鳴き声', '場所'], (x, y) => (x === 0 && y === 0 ? '胸に黒い線がある' : x === 1 && y === 1 ? long : x === 2 && y === 2 ? '笹やぶの中' : ''))
desk(BIG, '30行の表', [...Array(30)].map((_, i) => `品${i + 1}`), [...Array(8)].map((_, i) => `項目${i + 1}`), (x, y, r) => `${r}の項目${x + 1}について分かったこと`)

await run(async () => {
  await p.goto(`http://localhost:${PORT}`)
  await step('T1 矢印で、空いたマスも含めて1マスずつ動く。端では止まる', async () => {
    await open(BIRDS)
    await shot('始め')
    await key('ArrowRight')
    assert.equal(await now(), '「シジュウカラ」の「見た目」材料')
    const seen = []
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown', 'End', 'Home']) { await key(k); seen.push(await now()) }
    assert.deepEqual(seen, ['「シジュウカラ」の「鳴き声」空き', '「シジュウカラ」の「場所」空き', '「シジュウカラ」の「場所」空き', '「メジロ」の「場所」空き', '「メジロ」の「鳴き声」材料', '「ウグイス」の「鳴き声」空き', '「ウグイス」の「場所」材料', '「ウグイス」の「見た目」空き'])
    await settle()
    await shot('空いたマスにいる')
    await key('Control+Home')
    assert.equal(await now(), '「シジュウカラ」の「見た目」材料')
  })
  await step('T9 空いたマスで、消すキー、移すキー、数字を押しても、材料は変わらない', async () => {
    const was = JSON.stringify((await read(BIRDS)).columns)
    await key('ArrowRight')
    for (const k of ['Delete', 'Alt+ArrowDown', '2', 'Backspace']) await key(k)
    assert.equal(JSON.stringify((await read(BIRDS)).columns), was)
  })
  await step('T7 今いる材料は、長くても全文が見える', async () => {
    await key('ArrowDown')
    const [a, b] = await cell('メジロ', '鳴き声').locator('.card-text').evaluate((e) => [e.clientHeight, e.scrollHeight])
    assert.ok(a >= b - 1, `${a} ${b}`)
    await shot('全文')
    // 背の高い行の途中まで送っても、行の名前は見出しのすぐ下に残る。
    const gap = await p.evaluate(() => {
      const w = document.querySelector('.tb-wrap')
      const th = document.querySelectorAll('.tb th[data-row]')[1]
      w.scrollTop = th.offsetTop + 20
      return [w.scrollTop, th.querySelector('b').getBoundingClientRect().top - document.querySelector('.tb-corner').getBoundingClientRect().bottom]
    })
    assert.ok(gap[1] >= -1, `${gap}`)
  })
  await step('T2 書いてTabで隣へ進み、行の終わりでは次の行へ。空の材料は残らない', async () => {
    await key('Control+Home')
    await key('ArrowRight')
    await key('Enter')
    for (const t of ['ツツピーとくり返す', '公園の木']) {
      await p.getByLabel('材料の文').fill(t)
      if (t.startsWith('公園')) await shot('続けて書く')
      await key('Tab')
    }
    assert.equal(await now(), '「メジロ」の「見た目」書く')
    await key('Tab')
    assert.equal(await now(), '「メジロ」の「鳴き声」材料')
    const d = await read(BIRDS)
    assert.equal(Object.keys(d.cards).length, 5)
    assert.ok(Object.values(d.cards).every((c) => c.text))
  })
  await step('T8 運んでいる間、行き先の行と列に印が付く', async () => {
    if (narrow) return
    await drag(cell('ウグイス', '場所').locator('.card'), cell('シジュウカラ', '見た目'), 0, async () => {
      assert.deepEqual(await p.locator('.tb th.hot').evaluateAll((l) => l.map((e) => e.querySelector('h2, b').textContent)), ['見た目', 'シジュウカラ'])
      assert.equal(await p.locator('.tb th[data-row]', { hasText: 'ウグイス' }).evaluate((e) => (e.getAnimations().forEach((a) => a.finish()), getComputedStyle(e).backgroundColor)), 'rgb(255, 255, 255)')
      await shot('運ぶ')
    })
    await undo()
    await settle()
  })
  await step('T4 見出しをつかんで、列と行を入れ替え、取り消す', async () => {
    const heads = () => p.locator('.tb th[data-col] h2').allInnerTexts()
    const names = () => p.locator('.tb th[data-row] b').allInnerTexts()
    if (!narrow) {
      const c = (t) => p.locator('.tb th[data-col]', { hasText: t })
      const r = (t) => p.locator('.tb th[data-row]', { hasText: t })
      await drag(c('見た目').locator('h2'), c('場所').locator('.icon-btn'), 0, () => shot('列をつかむ'))
      assert.deepEqual(await heads(), ['鳴き声', '場所', '見た目'])
      await undo()
      await settle()
      await drag(r('ウグイス').locator('b'), r('シジュウカラ').locator('b'), -12, () => shot('行をつかむ'))
      assert.deepEqual(await names(), ['ウグイス', 'シジュウカラ', 'メジロ'])
      await undo()
      await settle()
    }
    await p.getByRole('button', { name: '「シジュウカラ」の操作' }).click()
    await p.locator('.menu button', { hasText: '下へ動かす' }).click()
    assert.deepEqual(await names(), ['メジロ', 'シジュウカラ', 'ウグイス'])
    await undo()
    await settle()
    assert.deepEqual([await heads(), await names()], [['見た目', '鳴き声', '場所'], ['シジュウカラ', 'メジロ', 'ウグイス']])
  })
  await step('T5 列は右端で、行は下で足す', async () => {
    await p.getByRole('button', { name: '小さな問い（列）を足す' }).click()
    await p.getByLabel('問い', { exact: true }).fill('大きさ')
    await key('Enter')
    await p.getByLabel('比べるものを足す').fill('スズメ')
    await key('Enter')
    await settle()
    await shot('足した')
    assert.equal(await p.locator('.tb-none').count(), 16 - 5)
  })
  await step('T6 表計算から貼ると、行、列、マスに分かれる。1回で取り消せる', async () => {
    const before = await read(BIRDS)
    await p.locator('body').click({ position: { x: 5, y: 500 } })
    await p.evaluate(() => document.activeElement?.blur())
    await paste('\t見た目\t食べ物\nメジロ\t白い輪\t"花の蜜\nと果物"\nカワラヒワ\t黄色い翼\t\n')
    await settle()
    await shot('貼った')
    const d = await read(BIRDS)
    assert.equal(d.rows.length, before.rows.length + 1)
    assert.equal(d.questions.length, before.questions.length + 1)
    assert.equal(Object.keys(d.cards).length, Object.keys(before.cards).length + 3)
    await undo()
    assert.deepEqual((await read(BIRDS)).rows, before.rows)
    await paste('朝の公園で見た。\nよく鳴いていた。')
    const e = await read(BIRDS)
    assert.equal(e.columns.inbox.length, 1)
    assert.equal(e.rows.length, before.rows.length)
  })
  await step('T6 始める画面にも貼れる。写した1列は、行の名前になる', async () => {
    const made = async (t) => {
      await p.goto(`http://localhost:${PORT}/#`)
      await p.getByLabel('調べたい問い').fill(t)
      await p.getByRole('radio', { name: /表で整理/ }).check()
      await p.getByRole('button', { name: '机を開く' }).click()
      await p.getByLabel('比べるもの（行）').waitFor()
    }
    await made('どの自転車がよいか')
    await paste('A車\nB車\nC車', '.tb-start input')
    assert.equal(await p.getByLabel('比べるもの（行）').inputValue(), 'A車、B車、C車')
    await made('どの机がよいか')
    await paste('机\t値段\t広さ\n木の机\t3万円\t120cm\n鉄の机\t2万円\t100cm', '.tb-start input')
    await p.locator('.tb').waitFor()
    await settle()
    assert.deepEqual(await p.locator('.tb .card-text').allInnerTexts(), ['3万円', '120cm', '2万円', '100cm'])
    assert.deepEqual(await p.locator('.tb th[data-row] b').allInnerTexts(), ['木の机', '鉄の机'])
    await shot('貼って始めた')
  })
  await step('T3 長い表でも、移ったマスが見出しに隠れない。矢印の反応が速い', async () => {
    await open(BIG)
    await key('ArrowRight')
    await key('Control+End')
    await p.waitForTimeout(900)
    await shot('長い表の右下')
    assert.ok(await clear(), '右下')
    for (const k of ['ArrowUp', 'ArrowLeft']) for (let i = 0; i < 7; i++) {
      await key(k)
      await p.waitForTimeout(450)
      assert.ok(await clear(), `${k} ${i} ${await now()}`)
    }
    assert.equal(await p.locator('.tb th[data-at]').count(), 1)
    const ms = []
    for (let i = 0; i < 20; i++) ms.push(await p.evaluate((k) => new Promise((r) => { const t = performance.now(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); requestAnimationFrame(() => setTimeout(() => r(performance.now() - t))) }), i % 2 ? 'ArrowUp' : 'ArrowDown'))
    const mid = ms.sort((a, b) => a - b)[10]
    console.log(`矢印1回の反応の中央値 ${mid.toFixed(0)}ミリ秒`)
    assert.ok(mid <= 100, `${mid}`)
  })
})
