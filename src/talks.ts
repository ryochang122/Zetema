import type { Inquiry, Message, Mode, Talk } from '../shared/types'
import { questionOf, stateOf } from './checks'

/** 会話の分け方。発言は一列のまま持ち、どの会話のものかを印で分ける。手がかりは、分けた後も全体から集まる。 */

/** 分ける前からある発言。まとめて一つの会話として見せる。 */
export const OLD = 'old'
/** まだ何も聞いていない会話 */
export const NEW = ''
const idOf = (m: Message) => m.talk ?? OLD

export interface TalkInfo extends Talk {
  name: string
  /** 質問の数 */
  asks: number
  last?: string
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)
export const messagesOf = (d: Inquiry, talk: string) => (talk === NEW ? [] : d.chat.filter((m) => idOf(m) === talk))

/** 新しく話したものから並べる。 */
export function talksOf(d: Inquiry, gone = false): TalkInfo[] {
  const by = new Map<string, Message[]>()
  for (const m of d.chat) {
    const k = idOf(m)
    const had = by.get(k)
    // 順番を、最後に話した順にするために入れ直す。
    by.delete(k)
    by.set(k, [...(had ?? []), m])
  }
  const known = new Map((d.talks ?? []).map((t) => [t.id, t]))
  return [...by].reverse().flatMap(([id, all]) => {
    const t = known.get(id) ?? { id }
    if (!!t.gone !== gone) return []
    const first = all.find((m) => m.role === 'user')
    const q = t.q ?? all.findLast((m) => m.q)?.q
    return [{
      ...t, ...(q && questionOf(d, q) ? { q } : { q: undefined }),
      name: t.title?.trim() || cut((first?.text ?? '会話').replace(/\s+/g, ' '), 60),
      asks: all.filter((m) => m.role === 'user').length, last: all.at(-1)?.at,
    }]
  })
}

/** 今見せる会話。板では、その板の問いの会話だけを引き継ぐ。 */
export function currentTalk(d: Inquiry, open: Record<string, string>, board: string | null): string {
  const all = talksOf(d)
  const chosen = open[board ?? 'desk']
  if (chosen !== undefined && (chosen === NEW || all.some((t) => t.id === chosen))) return chosen
  return (board ? all.find((t) => t.q === board) : all[0])?.id ?? NEW
}

export const patchTalk = (d: Inquiry, id: string, p: Partial<Talk>): Inquiry => ({
  ...d, talks: d.talks?.some((t) => t.id === id) ? d.talks.map((t) => (t.id === id ? { ...t, ...p } : t)) : [...(d.talks ?? []), { id, ...p }],
})

/** 題名と中身から探す。 */
export function findTalks(d: Inquiry, all: TalkInfo[], words: string): TalkInfo[] {
  const fold = (s: string) => s.normalize('NFKC').toLowerCase()
  const w = fold(words).split(/\s+/).filter(Boolean)
  if (!w.length) return all
  return all.filter((t) => {
    const text = fold([t.name, t.q ? questionOf(d, t.q)?.text ?? '' : '', ...messagesOf(d, t.id).map((m) => m.text)].join('\n'))
    return w.every((x) => text.includes(x))
  })
}

// 頼み方 ----------------------------------------------------------------

/** 名前は「何をしたいか」で付ける。whenは使う時、sayは返ってくるもの。 */
export const MODES: { id: Mode; name: string; when: string; say: string; hint: string; web?: true }[] = [
  { id: 'ask', name: '質問する', when: '言葉の意味や、今ある材料から言えることを知りたい時', say: '材料をもとに、短く答えます', hint: '知りたいことを書く' },
  { id: 'pick', name: '資料から抜き出す', when: '開いている資料から、問いに使える所を引用したい時', say: '原文とページの付いた候補を並べます', hint: 'どんな所を抜き出したいか書く' },
  { id: 'find', name: '読む資料を探す', when: '次に読む論文やページがほしい時', say: 'Webで読む先だけを3つまで挙げます', hint: '何を確かめる資料か書く', web: true },
  { id: 'survey', name: '比べて調べる', when: '一つの資料では決められず、違いを知りたい時', say: 'Webの複数の資料を比べて、数分で答えます', hint: '調べたいことを書く', web: true },
  { id: 'deep', name: '弱い所を聞く', when: '自分の考えが合っているか、確かめたい時', say: '答えは出さず、考えの穴を示して問い返します', hint: '今の考えを書く' },
]
/** 書いた文に合わせて、頼み方を選ぶ。迷う時は、一番軽い「質問する」にする。AIには聞かず、手元で決める。 */
export type Way = Mode | 'auto'
export function modeFor(way: Way, text: string, reading: boolean): Mode {
  if (way !== 'auto') return way
  const t = text.normalize('NFKC')
  if (reading && /抜き出|抜粋|抽出|引用|切り出|書き抜|材料(?:に|を|の候補)|(?:該当|関連|関係|使え)[^。]{0,8}(?:箇所|部分|所|記述|文)/.test(t)) return 'pick'
  if (/(?:資料|論文|文献|出典|ソース|統計|本|ページ|サイト)[^。]{0,14}(?:探|見つけ|教えて|挙げ|ありますか|あるかな|ない\?|ある\?|ほしい|欲しい)/.test(t)) return 'find'
  if (/反論|弱い所|弱点|考えの穴|抜けている|見落とし|矛盾|問い返|壁打ち|突っ込|批判|合ってる|合っている|正しいかな/.test(t)) return 'deep'
  if (/調べて|調査して|最新|検索|ウェブ|web|複数の(?:資料|研究|論文)/i.test(t)) return 'survey'
  return 'ask'
}
export const modeOf = (id?: Mode) => MODES.find((x) => x.id === id)

export const usesWeb = (id: Mode) => !!modeOf(id)?.web

export interface Starter { label: string; text: string; mode: Mode; check?: string }

/** 今の机で役に立つ頼みごとを、多くて4つ出す。材料が要るものは、材料がある時だけ出す。 */
export function starters(d: Inquiry, q: string | null, see: { picked: number; reading?: string }): Starter[] {
  const here = questionOf(d, q)
  const cards = here ? d.columns[here.id] ?? [] : Object.values(d.columns).flat()
  const out: Starter[] = []
  if (see.picked > 1) out.push({ label: '選んだ材料の食い違いを挙げて', text: '選んだ材料どうしで、言っていることが食い違う所と、食い違って見えるだけの所を分けて挙げて。どちらが正しいかは決めないで。', mode: 'deep' })
  if (see.picked === 1) out.push({ label: '選んだ材料を、やさしい言葉で説明して', text: '選んだ材料が何を言っているかを、専門の言葉を言い換えて説明して。この材料からは言えないことも一つ挙げて。', mode: 'ask' })
  if (see.reading && !see.picked) out.push(
    ...(here ? [{ label: 'この資料から、今の問いの材料を抜き出して', text: 'この資料から、今の問いに使える所を抜き出して', mode: 'pick' as const }] : []),
    { label: 'この資料の要点と、書かれている場所', text: '開いている資料の要点を3つ、それぞれページか見出しを添えて挙げて。自分で原文を読む時に、どこから読むとよいかも一言で。', mode: 'ask' },
    { label: 'この資料の弱い所はどこ？', text: '開いている資料の主張のうち、根拠が弱い所や、当てはまる条件が限られる所を挙げて。', mode: 'deep' },
  )
  if (here) {
    const open = here.checks?.find((c) => stateOf(d, here.id, c) === 'open')
    if (open) out.push({ label: `「${open.text}」を確かめられる資料を探して`, text: '', mode: 'find', check: open.id })
    if (here.answer?.trim()) out.push({ label: '今の答えに反論して', text: `「${here.text}」への今の答えに、一番強い反論をして。答えが崩れるとしたら、どんな材料が見つかった時かも挙げて。`, mode: 'deep' })
    if (cards.length > 1) out.push({ label: '材料から言えることと、足りないこと', text: `「${here.text}」について、今ある材料から言えることと、まだ足りないことを分けて挙げて。`, mode: 'ask' })
    if (!open) out.push({ label: 'この問いに答える資料を探して', text: '', mode: 'find' })
    if (!cards.length) out.push({ label: 'この問いの言葉をはっきりさせたい', text: `「${here.text}」という問いの中で、人によって意味が変わる言葉を挙げて、私がどの意味で使っているかを聞いて。`, mode: 'deep' })
  } else {
    if (cards.length > 1) out.push({ label: '机の材料の食い違いを挙げて', text: '机にある材料どうしで、言っていることが食い違う所を挙げて。どちらが正しいかは決めないで。', mode: 'deep' })
    if (d.questions.some((x) => x.answer?.trim())) out.push({ label: '小さな答えで、大きな問いに答えられる？', text: '小さな問いの今の答えを合わせると、大きな問いにどこまで答えられるか。足りない所を挙げて。', mode: 'deep' })
    out.push(
      { label: '次に調べるとよい小さな問いは？', text: '大きな問いに答えるために、まだ立てていない小さな問いを挙げて。', mode: 'ask' },
      { label: '意見が分かれている点を調べて', text: `「${d.title}」について、専門家や調査の間で意見が分かれている点を、Webで調べて。それぞれの立場の根拠を並べて。`, mode: 'survey' },
    )
  }
  return out.slice(0, 4)
}
