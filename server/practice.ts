import type { Inquiry, Picks, Point, Resource } from '../shared/types'

/**
 * 「使い方」から開く、練習用の机。どの機能もAIを待たずに試せるよう、地図、手がかり、訳を先に入れておく。
 * 文はすべて練習用に作ったもので、本当の研究や本人の机の中身は使わない。
 */
export const PRACTICE = { desk: 'practice-desk', scout: 'practice-scout', paper: 'practice-paper' } as const

const wiki = (t: string) => `https://ja.wikipedia.org/wiki/${encodeURIComponent(t)}`
const base = (id: string, title: string, now: string): Inquiry => ({ id, rev: 1, title, premises: [], questions: [], columns: { inbox: [] }, cards: {}, resources: [], chat: [], createdAt: now, updatedAt: now })

const PAPER: [string, string][] = [
  ['This is a sample text written for practice. It does not describe a real study.', 'これは練習用に書いた文章です。本当の研究の話ではありません。'],
  ['Twenty volunteers kept a sleep diary for two weeks. In one week they drank coffee after three in the afternoon, and in the other week they did not.', '20人の参加者が、2週間の睡眠日記をつけた。1週間は午後3時より後にコーヒーを飲み、もう1週間は飲まなかった。'],
  ['On coffee days, most of them wrote that it took longer to fall asleep. A few noticed no difference at all.', 'コーヒーを飲んだ日は、ほとんどの人が、寝つくまでの時間が長くなったと書いた。まったく違いを感じない人も、数人いた。'],
  ['The diary cannot tell us why people differ. It only shows that asking one person is not enough.', '人によって違う理由は、日記からは分からない。1人に聞くだけでは足りないことが分かるだけである。'],
]

const POINTS: Point[] = [
  { id: 'practice-p1', text: '何時までのコーヒーなら、眠りに響かないか', why: '体から抜ける速さと、寝る時刻の組み合わせで見方が分かれる。', links: [{ title: 'カフェイン（Wikipedia）', url: wiki('カフェイン') }] },
  { id: 'practice-p2', text: '眠りの浅さは、何で測ればよいか', why: '寝つくまでの時間で見るか、夜中に起きた回数で見るかで答えが変わる。', links: [{ title: '睡眠（Wikipedia）', url: wiki('睡眠') }] },
  { id: 'practice-p3', text: '毎日飲む人は、慣れて平気になるのか', why: '慣れで目が覚めにくくなることと、眠りが守られることは、別の話になる。', links: [{ title: 'コーヒー（Wikipedia）', url: wiki('コーヒー') }] },
  { id: 'practice-p4', text: 'カフェインを抜いたものに替えれば済むか', why: '飲む習慣そのものが大事な人と、目を覚ましたい人とで分かれる。', links: [{ title: 'デカフェ（Wikipedia）', url: wiki('デカフェ') }] },
]

export function practice(now = new Date().toISOString()): { desks: Inquiry[]; paper: { resource: Resource; blocks: { type: 'p'; text: string }[]; ja: Record<string, string>; picks: Record<string, Picks> } } {
  const paper: Resource = { id: PRACTICE.paper, type: 'text', title: '練習用の英語の資料', addedAt: now }
  const [q1, q2] = ['practice-q1', 'practice-q2']
  const card = (id: string, text: string) => ({ id, kind: 'memo' as const, text, createdAt: now })
  const desk: Inquiry = {
    ...base(PRACTICE.desk, '練習：午後のコーヒーは、夜の眠りを浅くするか', now),
    questions: [
      { id: q1, text: '何時までのコーヒーなら、眠りに響かないか', checks: [
        { id: 'practice-k1', text: '飲んだ日と飲まない日で、寝つきは変わるか', cards: ['practice-c1'] },
        { id: 'practice-k2', text: '夕方に飲んでも平気な人はいるか', cards: [] },
      ] },
      { id: q2, text: '眠りの浅さを、どう測るか', answer: '寝つくまでの時間と、夜中に目が覚めた回数で測る。' },
    ],
    columns: { [q1]: ['practice-c1', 'practice-c2'], [q2]: ['practice-c3'], inbox: [] },
    cards: Object.fromEntries([
      card('practice-c1', '自分の日記：午後4時に飲んだ日は、寝つくまで1時間かかった'),
      card('practice-c2', '友人の話：夜9時に飲んでも、すぐ眠れるという'),
      card('practice-c3', '枕元のメモに、目が覚めた回数を書いておく'),
    ].map((c) => [c.id, c])),
    resources: [paper],
    talks: [{ id: 'practice-t1', title: 'カフェインの働き', at: now }, { id: 'practice-t2', title: '寝つきを確かめる資料', q: q1, at: now }],
    chat: [
      { id: 'practice-m1', role: 'user', text: 'カフェインって、そもそも何をする物質？', talk: 'practice-t1', mode: 'ask', at: now },
      { id: 'practice-m2', role: 'ai', text: '眠気を伝える物質の代わりに受け皿へ入り、眠気を感じにくくする物質です。眠気そのものをなくすのではなく、伝わりにくくします。\n\n（練習用に、先に入れてある返事です）', talk: 'practice-t1', at: now },
      { id: 'practice-m3', role: 'user', text: '寝つきを確かめられる資料を探して', talk: 'practice-t2', q: q1, mode: 'find', at: now },
      { id: 'practice-m4', role: 'ai', text: `[カフェイン（Wikipedia）](${wiki('カフェイン')}) は、体の中での働きと、抜けるまでの時間の説明があります。\n\n[睡眠（Wikipedia）](${wiki('睡眠')}) は、眠りの深さの段階を説明しています。\n\n[コーヒー（Wikipedia）](${wiki('コーヒー')}) は、いれ方によるカフェインの量の違いに触れています。`, talk: 'practice-t2', q: q1, at: now },
    ],
  }
  return {
    desks: [desk, { ...base(PRACTICE.scout, '練習：コーヒーと眠り', now), scout: { on: true, points: POINTS, note: '練習用の地図です。本物は、テーマを書くとAIがWebを調べて作ります。' } }],
    paper: { resource: paper, blocks: PAPER.map(([text]) => ({ type: 'p', text })), ja: Object.fromEntries(PAPER), picks: { [q1]: { list: [
      { id: 'practice-n1', text: PAPER[2][1], quote: PAPER[2][0], ja: true, why: '飲んだ日と飲まない日の、寝つきの違い', kind: 'fact', check: 'practice-k1', block: 2 },
      { id: 'practice-n2', text: PAPER[3][1], quote: PAPER[3][0], ja: true, why: '人によって違う時の、読み取り方の注意', kind: 'view', check: 'practice-k2', block: 3 },
    ] } } },
  }
}
