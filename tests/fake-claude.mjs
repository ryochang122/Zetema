#!/usr/bin/env node
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
// 画面のテスト用。本物のClaude Codeと同じ形で、決まった返事を少しずつ返す。
const a = process.argv.slice(2)
if (a[0] === '--version') { console.log('0.0.0 (fake)'); process.exit() }
if (a[0] === '--help') { console.log('--tools --strict-mcp-config --no-session-persistence --safe-mode --json-schema --model --effort --fallback-model'); process.exit() }
if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, '頼まれた\n')
let input = ''
for await (const c of process.stdin) input += c
const say = (o) => console.log(JSON.stringify(o))
// 組み立てる画面からの頼みごとには、渡された材料の番号を使って、決まった形で返す。
const job = /# 頼みごと：(筋|結論|指摘)/.exec(input)?.[1]
if (job) {
  const ids = [...new Set([...input.matchAll(/^- (m\d+) \[/gm)].map((m) => m[1]))]
  await new Promise((r) => setTimeout(r, 900))
  const out = {
    筋: { outlines: [
      { title: '季節の順に答える', why: '一年の手入れを、時期ごとに見直せる。', chapters: [{ title: '春から秋の育て方', cards: ids.slice(0, 2) }, { title: '冬の越し方', cards: ids.slice(2).concat('m999') }] },
      { title: '枯らす原因から答える', why: '失敗を避けたい時に向く。', chapters: [{ title: '水のやりすぎ', cards: ids.slice(0, 1) }, { title: '寒さ', cards: ids.slice(1, 2) }, { title: '日差し', cards: [] }] },
    ] },
    結論: { drafts: [{ text: '冬は土が乾いてから数日待って水をやる。', cards: ids.slice(0, 1) }, { text: '冬の水やりは、少なくとも夏より減らす。', cards: ['m999'] }] },
    指摘: { notes: [
      { kind: 'missing', chapter: 1, text: '夏の水やりの頻度を示す材料がありません。', question: '夏は何日おきに水をやるか' },
      { kind: 'overreach', chapter: 2, text: '「必ず枯れる」と言えるだけの材料がありません。', question: '何度で枯れるのか' },
    ] },
  }[job]
  say({ type: 'system', subtype: 'init' })
  if (input.includes('こわれた返事')) say({ type: 'result', subtype: 'success', is_error: false, result: '{"outlines": "ちがう形"' })
  else say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: out })
  process.exit()
}
const model = a[a.indexOf('--model') + 1]
if (input.startsWith('# 質問\n')) { say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { title: '冬の水やりの減らし方' } }); process.exit() }
// 下見、確かめることなどの頼みごと
const assist = /# 頼みごと：(下見の地図|確かめること|問いと答えのずれ|材料の候補)/.exec(input)?.[1] ?? (input.includes('# 訳す段落') ? '訳' : undefined)
if (assist) {
  await new Promise((r) => setTimeout(r, 700))
  const out = {
    下見の地図: { note: '家庭以外の大量栽培は見ていません。', points: [
      { text: '冬の休眠は、待つべきか避けるべきか', why: '最低温度を保てる部屋かどうかで、育て方が分かれている。', links: [{ title: 'Alocasia: Care guide（RHS）', url: 'https://example.com/rhs' }] },
      { text: '水やりは、土の乾きと日数のどちらで決めるか', why: '乾きを見る方法と、間隔を決める方法がある。', links: [{ title: '観葉植物の水やり', url: 'https://example.com/water' }, { title: '悪いURL', url: 'javascript:alert(1)' }] },
      { text: '葉が落ちるのは、病気か季節の変化か', why: '落ちる順番と時期で、見分け方が変わる。', links: [{ title: 'NC State Extension Plant Toolbox: Alocasia', url: 'https://example.com/ncstate' }] },
      { text: '毒性は、どこまで気をつければよいか', why: '触れるだけの場合と、口に入る場合で違う。', links: [] },
    ] },
    確かめること: { checks: ['夜に何℃まで下がると傷むか', '日差しは何時間あれば足りるか', '暖房の風が当たっても育った例があるか'] },
    問いと答えのずれ: { fit: 'shift', why: '題名は「最適な育成方法」を聞いていますが、小さな答えは「枯らさない置き場所」に答えています。', titles: ['アロカシアを冬に枯らさない置き場所はどこか'], next: ['葉が落ちた後に、また芽が出るのはなぜか'] },
    材料の候補: { note: '', items: [...input.matchAll(/^\[(\d+)\] (.*)$/gm)].filter((m) => m[2].length > 30).slice(0, 3).map((m, i) => ({ from: Number(m[1]), to: Number(m[1]), ja: /[ぁ-ん]/.test(m[2]) ? '' : `（訳）${m[2].slice(0, 30)}…`, why: ['比べた結果', '当てはまる条件', '反対の結果'][i], kind: i ? 'view' : 'fact', check: i ? 0 : 1 })).concat({ from: 9999, to: 9999, ja: 'ない文', why: '', kind: 'fact', check: 0 }) },
    訳: { items: [...input.matchAll(/^\[(\d+)\] (.*)$/gm)].map((m) => ({ n: Number(m[1]), ja: `（訳）${m[2].slice(0, 20)}…という内容です。` })) },
  }[assist]
  say({ type: 'system', subtype: 'init' })
  say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: out })
  process.exit()
}
// 書き出しの頼みごと
const outJob = /# 頼みごと：(公開前の確認|Xの投稿に分ける)/.exec(input)?.[1]
if (outJob) {
  const blocks = [...input.matchAll(/^- (b\d+) \[([^\]]*)\] (.*)$/gm)].map((m) => ({ no: m[1], kind: m[2], text: m[3] }))
  await new Promise((r) => setTimeout(r, 700))
  const home = blocks.find((b) => b.text.includes('暖房を切る'))
  say({ type: 'system', subtype: 'init' })
  say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: outJob === '公開前の確認'
    ? { finds: [...(home ? [{ block: home.no, quote: '暖房を切る', kind: 'private', why: '生活の時間が分かります。' }] : []), { block: 'b1', quote: '記事にない言葉', kind: 'claim', why: '' }, { block: 'b999', quote: 'x', kind: 'claim', why: '' }] }
    : { posts: [{ text: `${blocks[0].text}。今の答えは次の投稿に書きます（b1）`, blocks: ['b1'], images: ['i1', 'i999'] }, { text: `${blocks[1].text}（b2）`, blocks: ['b2', 'b999'], images: ['i1'] }, { text: '必ず99%うまくいきます。', blocks: ['b2'], images: [] }] } })
  process.exit()
}
// 記事の一覧からの頼みごと
const shelf = /# 頼みごと：(記事に聞く|テーマ|見直す時期)/.exec(input)?.[1]
if (shelf) {
  const q = /# 本人の質問\n(.*)/.exec(input)?.[1] ?? ''
  const spots = [...input.matchAll(/^- (p\d+) \[([^\]]*)\] (.*)$/gm)].map((m) => ({ no: m[1], kind: m[2], text: m[3] }))
  const at = (word) => spots.find((s) => s.text.includes(word))
  const say3 = (s) => ({ text: `${s?.text.split('。')[0]}。`, places: [s?.no ?? 'p999'] })
  await new Promise((r) => setTimeout(r, q.includes('ゆっくり') ? 6000 : 600))
  const none = { answer: [{ text: '渡していない箇所の文。', places: ['p999'] }, { text: '箇所のない文。', places: [] }], conflicts: [], missing: '夏の日差しの強さは、どの記事にも書かれていません。', question: '夏の日差しはどのくらいがよいか' }
  const out = {
    記事に聞く: q.includes('夏') ? none
      : q.includes('冬の水やり') ? { answer: [say3(at('根が水を吸う力'))], conflicts: [{ point: '水やりの間隔', sides: [say3(at('3日待って水を')), say3(at('週に1回と決めて'))] }], missing: '', question: '' }
      : { answer: [say3(at('10円玉') ?? spots[0]), { text: '渡していない箇所の文。', places: ['p999'] }], conflicts: [], missing: '', question: '' },
    テーマ: { articles: [...input.matchAll(/^- (a\d+)「(.*?)」/gm)].map((m) => ({ article: m[1], theme: /アロカシア|植物|メダカ/.test(m[2]) ? '植物と生き物' : /SQL|注文/.test(m[2]) ? '性能の改善' : '暮らしの知恵' })) },
    見直す時期: { dues: [{ month: 4, date: '', text: '水やりを春の間隔へ戻す', place: at('4月に新芽')?.no ?? 'p999' }, { month: 6, date: '', text: '根拠のない案', place: 'p999' }] },
  }[shelf]
  say({ type: 'system', subtype: 'init' })
  if (q.includes('こわれた返事')) say({ type: 'result', subtype: 'success', is_error: false, result: '{"answer": 3' })
  else say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: out })
  process.exit()
}
// 記事の画面からの頼みごと
const art = /# 頼みごと：(清書|今の答え|図の形|図を作る|直す|記事全体の方針|まとまりを書く)/.exec(input)?.[1]
if (art) {
  const ids = [...new Set([...input.matchAll(/^- (m\d+) \[/gm)].map((m) => m[1]))]
  const said = /^- m1 \[[^\]]*\] (.*)$/m.exec(input)?.[1] ?? ''
  const title = /# この章の題名\n(.*)/.exec(input)?.[1] ?? ''
  await new Promise((r) => setTimeout(r, title.includes('ゆっくり') ? 6000 : 700))
  const fig = (bar) => `<style>.b{fill:#00827a}@import url(https://evil.example/a.css);</style><svg viewBox="0 0 700 220" onload="top.hit=1"><rect class="b" x="60" y="20" width="${bar}" height="50"/><text x="60" y="110" font-size="16" fill="#233237">最低温度 10℃</text></svg><script>top.hit=1</script><img src="https://evil.example/x.png" onerror="top.hit=1">`
  const say2 = (text, cards = ids.slice(0, 1), basis = 'material') => ({ text, basis, cards })
  const kind = /種類：(\S+)/.exec(input)?.[1]
  const wish = /本人の頼み：(.*)/.exec(input)?.[1] ?? ''
  const cut = [...input.matchAll(/^## まとまり(\d+)\n(?:（.*\n)?\[b1\] (?:大見出し：(.*))?/gm)]
  const hold = [...input.matchAll(/^\[(b\d+)\] (画像|図|コード|引用)/gm)].map((m) => ({ type: 'keep', block: m[1] }))
  const last = /本人の結論：(.*)）/.exec(input)?.[1]
  const calm = wish.includes('落ち着いた')
  const draws = /図解|図も/.test(wish)
  if (art === '図を作る' && input.includes('失敗する図') && !existsSync(`${process.env.DATA_DIR ?? '.'}/drawn`)) { writeFileSync(`${process.env.DATA_DIR ?? '.'}/drawn`, ''); say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: { html: '', note: '', cards: [] } }); process.exit() }
  if (wish.includes('ゆっくり')) await new Promise((r) => setTimeout(r, art === 'まとまりを書く' ? 5000 : 0))
  const out = {
    清書: { blocks: [
      { type: 'text', sentences: [say2(`${title}について、材料はこう述べている。`), say2('一般に、植物は季節で育ち方が変わる。', [], 'general'), say2('実在しない番号の文である。', ['m999'])] },
      { type: 'table', rows: [{ cells: ['季節', '水やり'], cards: [] }, { cells: ['冬', '控える'], cards: ids.slice(0, 1) }] },
      { type: 'quote', text: said.slice(0, 10), card: 'm1' },
      { type: 'quote', text: '材料にない引用', card: 'm1' },
    ] },
    今の答え: { drafts: [{ text: '冬は水を控え、暖かい所に置く。', cards: ids.slice(0, 1) }] },
    図の形: { shapes: [{ kind: 'chart', title: '温度の比較', why: '下限の温度が一目で分かる。' }, { kind: 'table', title: '季節ごとの手入れ', why: '季節ごとに比べられる。' }, { kind: 'pie', title: '知らない形', why: '' }] },
    図を作る: input.includes('比較表') ? { rows: [{ cells: ['項目', '値'], cards: [] }, { cells: ['温度', '10℃'], cards: ids.slice(0, 1) }] } : { html: fig(200), note: '最低温度は10℃と示されている。', cards: ids.slice(0, 1) },
    記事全体の方針: {
      rewrite: !wish.startsWith('文は変えず'), tone: calm ? '落ち着いた説明' : '話しかける口調', title: calm ? 'アロカシアの冬越し' : 'アロカシアの冬、どう越す？', answer: calm ? '冬は水を控え、暖かい所に置く。' : '冬は水を控えて、暖かい所に置こう！', note: '体験談は、記事にないので足していません。',
      sources: wish.includes('出典'), sourcesTitle: wish.includes('出典') ? '参考にした資料' : '', numbers: wish.includes('出典') ? 'hide' : 'same',
      sections: [{ of: 0, heading: '', brief: '導入' }, ...cut.map((m) => ({ of: Number(m[1]), heading: m[2] ? `${m[2]}${calm ? 'について' : '、どうする？'}` : '', brief: '中身', figure: draws && m[2] ? `${m[2]}の図` : '' })), { of: 99, heading: 'ない所', brief: 'x' }],
    },
    まとまりを書く: { conclusion: last ? `${last}んです` : '', blocks: [
      { type: 'text', sentences: [...(last ? [{ text: `**${last}んです**`, basis: 'conclusion', cards: [] }] : []), { text: calm ? '落ち着いて書いた文。' : 'わくわくしながら書いた文！', basis: 'voice', cards: [] }, ...(last?.includes('控える') ? [] : [say2('材料は、こう言っています。')])] },
      ...(input.includes('図を1つ足します') ? [{ type: 'figure', kind: 'flow', title: '新しい図', why: '流れ', cards: ids.slice(0, 1) }] : []),
      ...hold.filter((_, i) => i > 0), { type: 'keep', block: 'b99' },
    ] },
    直す: input.includes('blocksに上から順に') ? several(wish, input, ids, said) : kind === '図' ? { html: /手書き/.test(wish) ? '<div class="f-hand"><p style="color:#c62828">手書きの図</p><svg viewBox="0 0 1400 60"><text x="10" y="30" font-size="14" fill="#ddd">薄く小さい字</text></svg></div>' : fig(400), look: /手書き/.test(wish) ? 'own' : 'app', note: '最低温度は10℃。棒を長くした。', cards: ids.slice(0, 1) }
      : kind === '表' ? { rows: [{ cells: ['季節', '水やり'], cards: [] }, { cells: ['冬', 'とても控える'], cards: ids.slice(0, 1) }] }
      : { sentences: [say2('短く直した文。')] },
  }[art]
  say({ type: 'system', subtype: 'init' })
  if (input.includes('こわれた返事')) say({ type: 'result', subtype: 'success', is_error: false, result: '{"blocks": 3' })
  else say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: out })
  process.exit()
}
const long = Array.from({ length: 6 }, (_, i) => `${i + 1}つ目の段落。${'冬の水やりは、土の乾き方と部屋の温度で変わります。'.repeat(8)}`).join('\n\n')
const text = input.includes('長い返事') ? long : input.includes('Webで3つまで探して')
  ? '[Alocasia winter care](https://example.com/winter-care) は、室温を15℃以上に保つよう書いています。下限の温度を確かめられます。\n\n[国立植物園の栽培記録](https://example.com/garden.pdf) には、冬の室温と葉の変化の記録があります。実際の例として使えます。\n\n[熱帯植物の低温障害](https://example.com/chill) は、低温で葉が傷む仕組みを測った論文です。'
  : input.includes('4つ提案')
  ? 'まず育てる場所と水から分けると進めやすいです。\n\n? どこに置くか\n? 水をいつやるか\n? 冬をどう越すか'
  : 'どちらも冬は水を控える点で同じです。違いは控え方です。\n\n夜に12℃まで下がる部屋なら、乾き方を見ながら少なめにするのが無難です。[英国王立園芸協会](https://example.com/rhs)も同じ考えです。\n\n? 下の葉が黄色くなる原因は何か'
say({ type: 'system', subtype: 'init' })
say({ type: 'stream_event', event: { type: 'message_start' } })
// 答えが出る前に止める通しでは、混み合っていても先に答えが届かないようにする。
if (input.includes('途中で止める質問')) await new Promise((r) => setTimeout(r, 3000))
for (const c of text.match(/[\s\S]{1,6}/g)) {
  say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: c } } })
  await new Promise((r) => setTimeout(r, 15))
}
say({ type: 'assistant', message: { model: `claude-${model}-9-9`, content: [] } })
say({ type: 'result', subtype: 'success', is_error: false, result: text })

/** ブロックを直す頼みの返事。図は、AIがよく返す「図：〜」の形でも返す。 */
function several(wish, input, ids, said) {
  const s = (text) => ({ text, basis: 'material', cards: ids.slice(0, 1) })
  if (wish.includes('材料が足りない')) return { blocks: [{ type: 'keep', block: 'b1' }], note: '比べられる数字が材料にないので、グラフは作れません。' }
  if (wish.includes('表に')) return { blocks: [{ type: 'table', rows: [{ cells: ['季節', '水やり'], cards: [] }, { cells: ['冬', '控える'], cards: ids.slice(0, 1) }] }], note: '' }
  if (wish.includes('失敗')) return { blocks: [{ type: 'text', sentences: [s('文章は残る。')] }, { type: 'figure', kind: 'flow', title: '失敗する図', why: '流れ', cards: ids.slice(0, 1) }], note: '' }
  if (/図解/.test(wish)) return { blocks: [{ type: 'text', sentences: [s('図解に合わせた文。'), s('図：冬の置き場所の温度')] }], note: '' }
  if (input.includes('[b1] 表') || /\[b1\] .*\|/.test(input)) return { blocks: [{ type: 'table', rows: [{ cells: ['季節', '水やり'], cards: [] }, { cells: ['冬', 'とても控える'], cards: ids.slice(0, 1) }] }], note: '' }
  return { blocks: [{ type: 'text', sentences: [s('短く直した文。')] }], note: '' }
}
