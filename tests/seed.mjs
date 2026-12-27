// 記事の一覧のテストに使う、性質の違う記事を保存データの形で作る。
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'

const bars = (rows, unit = '') => {
  const max = Math.max(...rows.map((r) => r[1]))
  return `<svg viewBox="0 0 660 ${rows.length * 56 + 10}">${rows.map(([name, v], i) => `<text x="0" y="${i * 56 + 34}" font-size="16" fill="var(--ink)">${name}</text><rect x="190" y="${i * 56 + 12}" width="${Math.round((v / max) * 380)}" height="34" rx="4" fill="${i ? 'var(--teal-2)' : 'var(--teal-8)'}"/><text x="${200 + Math.round((v / max) * 380)}" y="${i * 56 + 35}" font-size="16" fill="var(--ink)">${v}${unit}</text>`).join('')}</svg>`
}
const flow = (list) => `<div class="f-flow">${list.map(([a, b], i) => `<div class="f-box${i === list.length - 1 ? ' f-key' : ''}"><b>${a}</b><div class="f-sub">${b}</div></div>`).join('')}</div>`
const time = (list) => `<ol class="f-time">${list.map(([a, b], i) => `<li${i === list.length - 1 ? ' class="f-key"' : ''}><span>${a}</span><div>${b}</div></li>`).join('')}</ol>`
const row = (list) => `<div class="f-row">${list.map(([a, b, c], i) => `<div class="f-box${i ? '' : ' f-key'}"><div class="f-big">${b}</div><b>${a}</b><div class="f-sub">${c}</div></div>`).join('')}</div>`

// 題名、今の答え、見出しと本文、図、表、テーマ、残っていること
export const TOPICS = [
  { t: 'アロカシアの冬越し', theme: '植物の世話', a: '冬は土が乾いてから3日待って水をやり、10℃を下回らない部屋に置く。', b: [['水やり', '冬は土の中まで乾いてから、3日ほど待って水をやる。根が水を吸う力が落ちるため、夏と同じ間隔でやると根腐れする。鉢を持ち上げて、軽くなったかでも分かる。受け皿の水は、その日のうちに捨てる。'], ['置き場所', '夜の窓辺は8℃まで下がるので、部屋の中央へ移す。床より棚の上の方が暖かい。暖房の風は直接当てない。'], ['葉の世話', '乾燥で葉先が茶色くなる。朝に霧吹きで葉の裏まで湿らせる。'], ['春の戻し方', '4月に新芽が動いたら、水やりを春の間隔へ戻す。']], fig: flow([['土の表面が乾く', '指で触って確かめる'], ['3日待つ', '中まで乾かす'], ['水をやる', '鉢底から出るまで']]), table: [['季節', '水やり', '置き場所'], ['春から秋', '表面が乾いたら', '明るい日陰'], ['冬', '乾いて3日後', '部屋の中央']], todos: ['暖房を切った夜の、棚の上の温度'] },
  { t: '観葉植物の冬の水やり', theme: '植物の世話', a: '冬の水やりは、週に1回と決めて続ける。', b: [['間隔', '冬も週に1回、曜日を決めて水をやると忘れない。土の乾き具合は見なくてよい。'], ['量', 'コップ1杯を、鉢の縁に沿って回しかける。']] },
  { t: '注文一覧を開くのが遅い原因', theme: '性能の改善', a: '遅さのほとんどは、注文ごとに顧客を1件ずつ読むSQLが占めている。', b: [['測った結果', '一覧の表示に2.4秒かかり、そのうち1.9秒がデータベースの待ち時間だった。'], ['原因', '100件の注文に対して、顧客を読むSQLが100回出ていた。まとめて読む形にすると1回で済む。'], ['直した後', '同じ画面が0.4秒で開くようになった。']], fig: bars([['顧客を読むSQL', 1900], ['画面の描画', 320], ['注文を読むSQL', 180]], 'ミリ秒'), local: true },
  { t: '公益通報者保護法の対象になる人', theme: '法律と制度', a: '退職して1年以内の人と役員も、2022年の改正から保護の対象になった。', b: [['対象の広がり', '改正前は働いている人だけが対象だった。2022年6月からは、退職後1年以内の人と役員も入った。'], ['事業者の義務', '従業員が301人以上の事業者には、窓口を置く義務がある。']], fig: time([['2006年', '法律が始まる'], ['2020年', '改正が決まる'], ['2022年6月', '退職者と役員が対象に入る']]), table: [['人', '改正前', '改正後'], ['働いている人', '対象', '対象'], ['退職後1年以内', '対象外', '対象'], ['役員', '対象外', '対象']] },
  { t: 'コーヒーを家で淹れる時の湯の温度', theme: '台所', a: '深煎りは85℃、浅煎りは93℃を目安にする。', b: [['温度と味', '高い温度では苦みも酸味も強く出る。深煎りは低めにすると、苦みが抑えられる。']], fig: bars([['浅煎り', 93], ['中煎り', 88], ['深煎り', 85]], '℃') },
  { t: '確定申告で医療費控除を受ける手順', theme: '法律と制度', a: '家族の分を合わせて10万円を超えたら、明細書を作って申告する。', b: [['対象', '自分と生計を一にする家族の医療費を合わせられる。通院の電車代も入る。'], ['期限', '申告は2月16日から3月15日まで。還付だけなら5年さかのぼれる。']], fig: flow([['領収書を集める', '家族の分も'], ['明細書を作る', '病院ごとにまとめる'], ['申告する', '3月15日まで']]) },
  { t: '自転車のタイヤの空気圧', theme: '道具の手入れ', a: '月に1回、側面に書かれた範囲の上寄りまで入れる。', b: [['入れる量', '空気圧が低いと段差でパンクしやすい。側面に書かれた範囲の中で、上寄りに合わせる。']], photo: [38, 120, 128] },
  { t: 'PostgreSQLの索引が使われない時', theme: '性能の改善', a: '列に関数を掛けた条件では索引が効かないので、式の索引を作るか条件を書き換える。', b: [['よくある形', 'WHERE lower(email) = と書くと、emailの索引は使われない。'], ['確かめ方', 'EXPLAIN ANALYZEで、Seq Scanになっていないかを見る。']], table: [['条件の書き方', '索引'], ['email = ?', '使われる'], ['lower(email) = ?', '使われない'], ["email LIKE 'a%'", '設定による']] },
  { t: '引っ越しの見積もりを安くするには', theme: '暮らし', a: '3社から訪問見積もりを取り、日にちを業者に任せると下がりやすい。', b: [['時期', '3月と4月は料金が上がる。平日の午後便は安い。']], fig: row([['平日の午後便', '6万円', '一番安い'], ['土日の午前便', '9万円', '希望が多い'], ['3月の土日', '14万円', '早く埋まる']]) },
  { t: '睡眠と昼寝の長さ', theme: '体', a: '昼寝は15時までに、20分以内にする。', b: [['長さ', '30分を超えると深い眠りに入り、起きた後にだるくなる。']] },
  { t: 'メダカの屋外での越冬', theme: '生き物', a: '水深を20cm以上にして、餌をやめて春まで待つ。', b: [['餌', '水温が10℃を下回ると動かなくなる。餌は食べ残しになるので与えない。']], photo: [92, 128, 86] },
  { t: '包丁の研ぎ方', theme: '台所', a: '中砥石で、刃を15度に保って両面を同じ回数だけ研ぐ。', b: [['角度', '10円玉2枚を背の下に入れた高さが、およそ15度になる。']], fig: row([['荒砥石', '400番', '欠けた時'], ['中砥石', '1000番', 'ふだん'], ['仕上げ砥石', '6000番', '切れ味を伸ばす']]) },
]

const png = ([r, g, b]) => {
  const [w, h] = [320, 200]
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = 0.7 + 0.5 * (y / h) + 0.12 * Math.sin(x / 21 + y / 17)
    raw.set([r, g, b].map((c) => Math.min(255, c * k)), y * (w * 3 + 1) + 1 + x * 3)
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const [len, crc] = [Buffer.alloc(4), Buffer.alloc(4)]
    len.writeUInt32BE(data.length)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0)
  head.writeUInt32BE(h, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
export const idOf = (i) => `article-${String(i).padStart(4, '0')}`
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString()

/** n本の記事を作る。themesを渡した時だけ、テーマも付ける。 */
export function seed(data, n, { themes = false } = {}) {
  for (const d of ['inquiries', 'resources', 'trash', 'ai']) mkdirSync(join(data, d), { recursive: true })
  const shelf = {}
  for (let i = 0; i < n; i++) {
    const x = TOPICS[i % TOPICS.length]
    const again = Math.floor(i / TOPICS.length)
    const id = idOf(i)
    const at = ago(3 + i * 4)
    const part = (k, type, more) => ({ id: `${id}-p${k}`, type, ...more })
    const parts = []
    if (x.fig) parts.push(part('fig', 'figure', { html: x.fig, text: [{ t: `${x.t}の図` }] }))
    if (x.photo) {
      const img = `photo-${id}`
      writeFileSync(join(data, 'resources', `${img}.bin`), png(x.photo.map((c) => (c + again * 37) % 200)))
      writeFileSync(join(data, 'resources', `${img}.json`), JSON.stringify({ resource: { id: img, type: 'image', title: `${x.t}の写真`, addedAt: at }, mime: 'image/png' }))
      parts.push(part('img', 'image', { imageId: img, text: [{ t: `${x.t}の写真` }] }))
    }
    if (x.table) parts.push(part('table', 'table', { rows: x.table.map((r) => r.map((t) => [{ t }])) }))
    x.b.forEach(([h, t], k) => {
      parts.push(part(`h${k}`, 'h', { level: 2, text: [{ t: h }] }))
      t.split('。').filter(Boolean).forEach((s, m) => parts.push(part(`${k}-${m}`, 'p', { text: [{ t: `${s}。` }, ...(k + m ? [] : [{ t: '', c: [`${id}-c`] }])] })))
    })
    const res = { id: `res-${i % 5 ? i : 'shared'}`.padEnd(8, '0'), type: 'web', title: i % 5 ? `${x.t}の手引き` : '国立の研究所の資料集', url: `https://example.com/${i % 5 ? i : 'shared'}`, addedAt: at }
    const doc = {
      id, rev: 1, title: again ? `${x.t}（${again + 1}回目の調べ）` : x.t, premises: [], questions: [], columns: { inbox: [`${id}-c`] },
      cards: { [`${id}-c`]: { id: `${id}-c`, kind: 'fact', text: x.b[0][1], createdAt: at, source: { resourceId: res.id, title: res.title, url: res.url, quote: x.b[0][1].slice(0, 30) } } },
      resources: [res], chat: [],
      article: { title: again ? `${x.t}（${again + 1}回目の調べ）` : x.t, answer: x.a, checkedAt: at, parts, todos: (x.todos && !again ? x.todos : []).map((text, k) => ({ id: `todo-${k}`, text })), from: {} },
      createdAt: at, updatedAt: at,
    }
    writeFileSync(join(data, 'inquiries', `${id}.json`), JSON.stringify(doc))
    if (themes) shelf[id] = { theme: { name: x.theme, by: 'ai' }, reads: (i * 7) % 11 }
  }
  if (themes) writeFileSync(join(data, 'shelf.json'), JSON.stringify(shelf))
}
