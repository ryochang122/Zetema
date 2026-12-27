/** 公開前の点検。決まった形で見つけられるものだけを示す。見つからないことは、安全の証しにはならない。 */
import type { Card, Inquiry, Run } from '../shared/types'
import { citesOf, plain, textOf } from './article'
import { ANSWER, liveRows, outgoing, outOf, TITLE, type View } from './out'
import { base, compare, sourcesOf, stamp } from './recast'

export type Kind = 'premise' | 'home' | 'contact' | 'path' | 'file' | 'photo' | 'memo' | 'ai' | 'nosource' | 'general' | 'quote' | 'todo' | 'unread' | 'recast' | 'aiprivate' | 'aiclaim'
export const KIND_NAME: Record<Kind, [string, string]> = {
  premise: ['前提と重なる言葉', '前提は自分だけの条件です。暮らしや仕事が分かる言葉が混じっていないか確かめてください。'],
  home: ['身の回りが分かる言葉', '住まい、家族、職場が分かる書き方かもしれません。'],
  contact: ['連絡先や番号', 'メール、電話、郵便番号、住所の形をしたものです。'],
  path: ['このパソコンの中の場所', 'フォルダの場所には、名前や仕事の内容が入っていることがあります。'],
  file: ['ファイルの名前', '手元のファイルの名前です。公開してよい名前か確かめてください。'],
  photo: ['写真', '写っているものと、写真の中の文字は点検できません。自分の目で確かめてください。'],
  memo: ['自分のメモが根拠の文', '読む人は、もとのメモを確かめられません。'],
  ai: ['出典のないAIの回答が根拠の文', '本当かどうかを、まだ確かめていません。'],
  nosource: ['出典を示せない文', '根拠の材料に出典がないか、材料が消えています。'],
  general: ['材料にない説明', 'AIが一般的な知識で足した文です。アプリでは点線が付いていますが、書き出すと印は消えます。'],
  quote: ['引用の確かめ', '引用は必要な長さにとどめ、どこからの引用かを示します。'],
  todo: ['まだ済んでいない「あとで確かめること」', '確かめる前に出してよいか、決めてください。'],
  unread: ['AIが挙げただけのページ', '中身を確かめていないので、出典の一覧には入れていません。'],
  recast: ['書き直しの前と違う所', '記事全体を書き直した時に変わった所です。'],
  aiprivate: ['AIが見つけた、私的な情報かもしれない所', 'AIの見立てです。違うこともあります。'],
  aiclaim: ['AIが見つけた、強い断定かもしれない所', '人や組織の評判に関わる言い切りです。根拠と言い方を確かめてください。'],
}
/** 先に見てほしい順 */
export const ORDER = Object.keys(KIND_NAME) as Kind[]

export interface Find {
  id: string
  kind: Kind
  /** 見つけた言葉か、文 */
  text: string
  why?: string
  /** その言葉がある所 */
  keys: string[]
  /** 言い換える時に置き換える、文の中での書かれ方 */
  forms?: string[]
}

// 前提との重なり ---------------------------------------------------------------

/** 一文字ずつ揃えて、元の位置に戻れるようにする。 */
function fold(t: string): { s: string; at: number[] } {
  let s = ''
  const at: number[] = []
  let i = 0
  for (const c of t) {
    const f = c.normalize('NFKC').toLowerCase()
    for (let k = 0; k < f.length; k++) at.push(i)
    s += f
    i += c.length
  }
  at.push(i)
  return { s, at }
}
const WORDS = /[一-鿿々〆ヶ]{2,}|[ァ-ヺー]{2,}|[a-z][a-z0-9.+#-]{2,}|\d+(?:\.\d+)?\s*(?:[a-z%℃°]+|[一-鿿]{1,2})/g
const KANA = /^[ぁ-んー、。・\s]+|[ぁ-んー、。・\s]+$/g
/** 「窓辺に」「鉢を」の、言葉の切れ目 */
const CASE = /(?<=[一-鿿ァ-ヺー0-9a-z])[をにでがはへとも](?=.)|[、。]/
const DIRECTION = /[東西南北]{1,2}(?=向き|側|の窓|窓|の部屋|の角)/g
/** どの記事にも出る言葉は、手がかりにしない。 */
const COMMON = new Set('自分 場合 必要 今回 記事 調査 確認 情報 方法 理由 結果 時間 対象 問題 利用 使用 以上 以下 以内 可能 毎日 毎週 一番 部分 内容 目的 前提 予定 最初 最後'.split(' '))

/** 前提の言葉のうち、外に出る文に現れたもの。まとまった言い回しと、言葉の単位の両方で見る。 */
export function overlaps(premises: string[], topic: string, texts: { key: string; text: string }[]): { term: string; keys: string[]; forms: string[] }[] {
  const about = fold(topic).s
  const found = new Map<string, { keys: Set<string>; forms: Set<string> }>()
  const list = texts.map((t) => ({ ...t, ...fold(t.text) }))
  const hit = (term: string, whole = term) => {
    let any = false
    for (const t of list) {
      for (let i = t.s.indexOf(whole); i >= 0; i = t.s.indexOf(whole, i + 1)) {
        any = true
        const got = found.get(term) ?? { keys: new Set<string>(), forms: new Set<string>() }
        got.keys.add(t.key)
        got.forms.add(t.text.slice(t.at[i], t.at[i + whole.length]))
        found.set(term, got)
      }
    }
    return any
  }
  for (const p of premises) {
    const s = fold(p).s
    // 言い回し。4文字以上続けて同じで、中に漢字、カタカナ、数字のどれかがあるもの
    for (const c of s.split(CASE)) for (let i = 0; i < c.length;) {
      let n = 0
      while (i + n < c.length && list.some((t) => t.s.includes(c.slice(i, i + n + 1)))) n++
      const term = c.slice(i, i + n).replace(KANA, '')
      if (term.length >= 4 && /[一-鿿ァ-ヺa-z0-9]/.test(term) && /[ぁ-ん]/.test(term)) hit(term)
      i += Math.max(1, n)
    }
    for (const [w] of s.matchAll(WORDS)) if (!COMMON.has(w) && !about.includes(w)) hit(w.trim())
    for (const [d] of s.matchAll(DIRECTION)) for (const w of ['向き', '側', 'の窓', '窓', 'の部屋', 'の角']) hit(d + w)
  }
  // 長い言い回しに含まれる短い言葉は、同じ所だけに出るなら省く。
  const all = [...found].map(([term, x]) => ({ term, keys: [...x.keys], forms: [...x.forms] })).sort((a, b) => b.term.length - a.term.length)
  return all.filter((x, i) => !all.slice(0, i).some((y) => y.term.includes(x.term) && x.keys.every((k) => y.keys.includes(k))))
}

// 形で見つけるもの --------------------------------------------------------------

const URLS = /https?:\/\/\S+/g
const HOME = /自宅|わが家|我が家|うちの(?!ち)(?=[一-鿿ァ-ヺ])|実家|勤務先|勤め先|弊社|当社|(?:私|僕|俺|自分|わたし)の(?:家|部屋|会社|職場|妻|夫|子|息子|娘|母|父|上司|同僚)|(?:妻|息子|娘|上司|同僚|(?<![分酵字航空])母|(?<!神)父)(?=[がはのとに])(?!の日)|最寄り(?:駅)?|手取り|年収|月給|持病|入院|通院|最寄り駅?|駅から(?:歩|徒歩)|徒歩\s*[\d０-９]+\s*分|留守/g
const CONTACT = [
  /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi,
  /(?<![\d.])(?:\+81[-\s]?\d{1,4}|0\d{1,4})[-\s(（.‐－ー]\d{1,4}[-\s)）.‐－ー]\d{3,4}(?!\d)/g,
  /(?<!\d)0[5789]0\d{8}(?!\d)/g,
  /〒\s*\d{3}[-‐－]?\d{4}/g,
  /(?:東京都|北海道|(?:京都|大阪)府|[一-鿿]{2,3}県)?[一-鿿ぁ-んァ-ヺ]{1,6}[市区町村][一-鿿ぁ-んァ-ヺ0-9０-９]{0,10}?[0-9０-９]+(?:丁目|番地?|[-‐－][0-9０-９]+)[0-9０-９\-‐－丁目番地号]*/g,
]
const PATHS = /file:\/\/\S+|(?<![\w.])(?:~|\/(?:Users|home|Volumes|private|var|tmp|etc|opt|Applications|Library))\/[^\s、。「」（）]+?(?:\.[A-Za-z0-9]{1,5}(?=[ぁ-ん])|(?=[\s、。「」（）]|$))|[A-Za-z]:\\[^\s、。「」（）]+/g
const EXT = 'tsx?|jsx?|mjs|cjs|py|rb|go|rs|java|kt|swift|c|cpp|h|cs|php|sql|sh|ya?ml|toml|json|csv|tsv|xlsx?|docx?|pptx?|pdf|txt|log|md|html?|css|key|numbers|pages|png|jpe?g|gif|heic|webp|mov|mp4|zip|env|ipynb'
const FILES = new RegExp(`(?<![\\w/.])[\\w\\u3040-\\u30fa\\u30fc-\\u30ff\\u4e00-\\u9fff][\\w\\-.\\u3040-\\u30fa\\u30fc-\\u30ff\\u4e00-\\u9fff]*\\.(?:${EXT})(?![\\w])`, 'gi')
/** ファイルの名前と同じ形の、よく知られた道具の名前 */
const TOOLS = /^(node|next|vue|nuxt|three|express|react|chart|d3|pdf|day|moment|ember|backbone|p5|deno|bun|solid|alpine|socket)\.js$/i

/** 点検で「このままでよい」とした印。文が変わると別の印になり、もう一度出る。 */
const idOf = (kind: Kind, text: string, keys: string[]) => `${kind}:${stamp(`${text}|${[...keys].sort().join()}`)}`

/** 根拠の番号の手前にある一文 */
function before(runs: Run[], ids: Set<string>): string[] {
  const out: string[] = []
  let text = ''
  for (const r of runs) {
    if (r.c?.some((x) => ids.has(x))) {
      const s = text.split(/(?<=[。！？])/).filter((x) => x.trim()).at(-1)?.trim()
      if (s) out.push(s)
    }
    text += r.t ?? ''
  }
  return out
}
const short = (t: string, n = 80) => { const s = t.replace(/\s+/g, ' ').trim(); return [...s].length > n ? `${[...s].slice(0, n).join('')}…` : s }

export function inspect(d: Inquiry, v: View): Find[] {
  const out: Find[] = []
  const texts = outgoing(d, v)
  const thread = texts.some((t) => t.type === 'post')
  const add = (kind: Kind, text: string, keys: string[], more: Partial<Find> = {}) => {
    const k = [...new Set(keys)]
    const id = idOf(kind, more.forms?.join('|') ?? text, k)
    if (!out.some((f) => f.id === id)) out.push({ id, kind, text: short(text), keys: k, ...more })
  }
  for (const o of overlaps(d.premises, `${d.title} ${v.title.was}`, texts)) add('premise', o.forms[0], o.keys, { forms: o.forms })
  /** 同じ言葉は、まとめて一つにする。 */
  const scan = (kind: Kind, res: RegExp[], skip: (m: string) => boolean = () => false, clean = (t: string) => t.replace(URLS, (u) => ' '.repeat(u.length))) => {
    const got = new Map<string, string[]>()
    for (const t of texts) for (const re of res) for (const [m] of clean(t.text).matchAll(re)) if (!skip(m)) got.set(m, [...(got.get(m) ?? []), t.key])
    for (const [m, keys] of got) add(kind, m, keys, { forms: [m] })
    return got
  }
  scan('home', [HOME])
  scan('contact', CONTACT)
  const paths = scan('path', [PATHS], undefined, (t) => t)
  const inPath = (m: string) => [...paths.keys()].some((p) => p.includes(m))
  scan('file', [FILES], (m) => TOOLS.test(m) || inPath(m))
  // 拡張子のない名前も、手元の資料の名前と同じなら知らせる。
  const local = new Set([...d.resources.filter((r) => r.path || (!r.url && r.type !== 'web' && r.type !== 'text')).flatMap((r) => [r.title, r.path && base(r.path)]), ...Object.values(d.cards).map((c) => c.source?.file && base(c.source.file))].filter((x): x is string => !!x && [...x].length >= 3))
  for (const name of local) {
    const keys = texts.filter((t) => t.text.includes(name)).map((t) => t.key)
    if (keys.length && !out.some((f) => f.kind === 'file' && f.forms?.includes(name))) add('file', name, keys, { forms: [name] })
  }
  const used = new Set(texts.map((t) => t.key))
  const blocks = v.live
  // 続ける投稿では、投稿がもとにしたブロックだけを見て、投稿の方へ案内する。
  const posts = outOf(d, v.dest).posts ?? []
  const where = (key: string) => (thread && !used.has(key) ? posts.filter((p) => key in p.from).map((p) => `post:${p.id}`) : [key])
  const photos = blocks.filter((b) => b.body.type === 'image').flatMap((b) => where(b.key))
  if (photos.length) add('photo', `写真${photos.length}枚。書き出す時に描き直すので、撮影した場所や機種の情報は残りません`, photos)

  const kinds: [Kind, (c: Card | undefined) => boolean][] = [
    ['memo', (c) => c?.kind === 'memo'],
    ['ai', (c) => c?.kind === 'ai' && !c.source],
    ['nosource', (c) => !c || (c.kind !== 'memo' && c.kind !== 'ai' && !c.source)],
  ]
  for (const b of blocks) {
    const keys = where(b.key)
    if (!keys.length) continue
    for (const [kind, is] of kinds) {
      const ids = new Set(citesOf(b.body).filter((id) => is(d.cards[id])))
      if (!ids.size) continue
      const lines = [...before(b.body.text ?? [], ids), ...(b.body.rows ?? []).flatMap((r) => r.flatMap((c) => before(c, ids)))]
      for (const s of lines.length ? lines : [b.body.type === 'figure' ? `図：${plain(b.body.text) || '説明のない図'}` : textOf(b.body)]) add(kind, s, keys)
    }
    const general = b.was.type === 'p' || b.was.text ? (b.was.text ?? []).filter((r) => r.g && r.t && plain(b.body.text).includes(r.t.trim())).map((r) => r.t!).join('') : ''
    const cells = (b.was.rows ?? []).flat(2).filter((r) => r.g && r.t?.trim() && textOf(b.body).includes(r.t.trim())).map((r) => r.t!)
    if (general.trim()) add('general', general, keys)
    if (cells.length) add('general', cells.join('、'), keys)
    if (b.body.type === 'quote') {
      const n = [...plain(b.body.text)].length
      const shown = citesOf(b.body).some((id) => v.no.has(id))
      if (!shown) add('quote', `出典が付いていない引用：${plain(b.body.text)}`, keys)
      else if (n > 200) add('quote', `${n}字の長い引用：${plain(b.body.text)}`, keys)
    }
  }
  for (const t of d.article!.todos) if (!t.done) add('todo', t.text, [])
  for (const u of sourcesOf(d).unread) if (!liveRows(v).some((r) => r.url === u.url)) add('unread', u.title, [])
  const old = d.article!.applied && d.article!.olds?.[0]
  if (old) for (const t of compare(d, old.parts, d.article!.parts, { asked: d.article!.asked })) add('recast', t, [])

  // AIの点検。言葉が消えたものは出さない。
  for (const f of d.advice?.looked?.[v.dest]?.finds ?? []) {
    const t = texts.find((x) => x.key === f.key)
    if (t?.text.includes(f.quote)) add(f.kind === 'private' ? 'aiprivate' : 'aiclaim', f.quote, [f.key], { why: f.why, forms: [f.quote] })
  }
  return out.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
}
export const unseen = (d: Inquiry, v: View, finds: Find[]) => {
  const ok = new Set(outOf(d, v.dest).ok ?? [])
  return finds.filter((f) => !ok.has(f.id))
}
export const isLine = (key: string) => key === TITLE || key === ANSWER
