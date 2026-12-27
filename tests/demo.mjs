// 作り物の問い24件と、前の版で片付けた2件を作る。総合レビューと、試しに触る時に使う。
// 使い方：node tests/demo.mjs 保存先。保存先に問いがある時は、何もしない。
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { idOf, seed } from './seed.mjs'

const ago = (days, hour = 10) => { const d = new Date(Date.now() - days * 86400_000); if (days) d.setHours(hour, 20, 0, 0); return d.toISOString() }
const deskId = (i) => `demo-desk-${String(i).padStart(2, '0')}`
export const NOW = ['引っ越し先の部屋を決める条件は何か', '社内の会議が長くなるのはなぜか、どう短くするか', '自宅の無線がときどき切れるのはなぜか']
export const LONG = '共働きの家で、平日の夕食を30分以内に用意しながら、野菜を1日350グラム食べ、食費を月5万円に収める続け方はあるか、続かないなら何を諦めればよいか'
const OLD = ['中古の自転車を買う時に見る所', '図書館の本の予約を早く受け取る方法', '梅干しを家で漬ける時の塩の割合', '英語の聞き取りを毎日10分で続ける方法', '冷蔵庫の電気代はどれくらい違うか', '古いノートパソコンを使い続けられるか', '町内会の役割は何か', '植木鉢の素材で育ち方は変わるか']

const desk = (i, title, days, n = 4) => {
  const id = deskId(i)
  const at = ago(days, 9 + (i % 8))
  const qs = ['今どうなっているか', '何が原因か、何が効くか', '何を選ぶか'].map((text, k) => ({ id: `${id}-q${k}`, text }))
  const res = { id: `${id}-res`, type: 'web', title: `${title.slice(0, 14)}の解説`, site: 'example.com', url: `https://example.com/desk/${i}`, addedAt: at }
  const cards = Object.fromEntries(Array.from({ length: n }, (_, k) => [`${id}-c${k}`, { id: `${id}-c${k}`, kind: ['fact', 'view', 'memo', 'ai'][k % 4], text: `${title.slice(0, 16)}について、${['測った結果', '調べた記事の見方', '自分で気づいたこと', 'AIの答え'][k % 4]}の${k + 1}つ目`, createdAt: at, ...(k % 4 < 2 && { source: { resourceId: res.id, title: res.title, url: res.url, quote: `${k + 1}つ目の文` } }) }]))
  const ids = Object.keys(cards)
  const part = (k) => ids.filter((_, m) => m % 4 === k)
  return {
    id, rev: 1, title, premises: i % 3 ? [] : ['平日は夜だけ使える'], questions: qs, columns: { [qs[0].id]: part(0), [qs[1].id]: part(1), [qs[2].id]: part(2), inbox: part(3) }, cards, resources: [res], chat: [],
    ...(days < 3 && { plan: { chapters: [{ id: `${id}-k0`, title: qs[0].text, conclusion: `${title.slice(0, 12)}は、まず測って確かめる`, cards: part(0) }, { id: `${id}-k1`, title: qs[1].text, conclusion: '', cards: part(1) }] } }),
    createdAt: ago(days + 5), updatedAt: at,
  }
}

export function demo(data) {
  seed(data, 14, { themes: true })
  const dir = join(data, 'inquiries')
  const put = (d, to = dir) => writeFileSync(join(to, `${d.id}.json`), JSON.stringify(d))
  // 記事のある問い。14本のうち2本は、前の版で片付けたものにする。
  for (let i = 0; i < 14; i++) {
    const d = JSON.parse(readFileSync(join(dir, `${idOf(i)}.json`), 'utf8'))
    const at = ago(i < 8 ? 12 + i * 5 : 80 + i * 14)
    const c = d.columns.inbox[0]
    const q = { id: `${d.id}-q`, text: `${d.title}で、大事なことは何か` }
    Object.assign(d, { updatedAt: at, createdAt: at, questions: [q], columns: { [q.id]: [c], inbox: [] }, plan: { chapters: [{ id: `${d.id}-k`, title: q.text, conclusion: d.article.answer, cards: [c] }] } })
    d.article.checkedAt = at
    if (i === 0) d.outs = { note: { edits: { title: { text: 'アロカシアを冬に枯らさない', was: '' } } } }
    put(d)
    if (i === 12) renameSync(join(dir, `${d.id}.json`), join(data, 'trash', `${d.id}.json`))
    if (i === 13) { delete d.article; delete d.plan; put({ ...d, title: 'ベランダで使う照明の選び方' }, join(data, 'trash')); renameSync(join(dir, `${d.id}.json`), join(data, 'ai', 'unused.json')) }
  }
  NOW.forEach((t, i) => put(desk(i, t, i, i === 1 ? 60 : 6)))
  put(desk(3, LONG, 30))
  OLD.forEach((t, i) => put(desk(4 + i, t, 64 + i * 23)))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('保存先を書いてください。例：node tests/demo.mjs /tmp/desk-demo')
  const to = resolve(process.argv[2])
  mkdirSync(to, { recursive: true })
  if (existsSync(join(to, 'inquiries')) && readdirSync(join(to, 'inquiries')).length) console.log(`${to} には、もう問いがあります。何も変えていません`)
  else demo(to), console.log(`${to} に、作り物の問いを24件作りました`)
}
