import type { Feature, Inquiry } from '../shared/types'
import { cardsFor } from './checks'
import { api } from './api'
import { closeInquiry, fail, set, talkNow, toast, type State } from './state'
import { NEW } from './talks'

/** 「使い方」の中身。案内のページと練習中の案内が、同じ文を使う。 */

export interface Step {
  /** 案内のページに書く、使い方 */
  text: string
  /** 練習用の机で、囲んで示す場所。なければ囲まない。 */
  at?: string
  /** つかんで動かす時の、つかむ所 */
  from?: string
  /** 練習用の机でだけ使う言い方 */
  here?: string
  /** できたかどうか。始めた時の机と比べる。 */
  done?: (s: State, start: Inquiry) => boolean
}
export interface Guide {
  id: Feature
  name: string
  /** 流れのどこで使うか */
  scene: string
  /** できること */
  after: string
  /** こんな時に */
  when: string
  steps: Step[]
  /** できた時に、何が起きたかを言う */
  won: string
  /** 本物の机で使う時に、先に知っておくとよいこと */
  note: string
  shot: string
  desk: 'practice-desk' | 'practice-scout' | 'practice-table'
  /** 案内の置き場。操作する所と重ならない側に置く。 */
  side: 'left' | 'right'
}

const checks = (d?: Inquiry | null) => d?.questions.flatMap((q) => (q.checks ?? []).map((c) => cardsFor(d, q.id, c).length)) ?? []
const marks = (d?: Inquiry | null) => Object.values(d?.leads ?? {}).filter((x) => x.state)
const translated = (d?: Inquiry | null) => Object.values(d?.cards ?? {}).filter((c) => c.ja).length

export const GUIDES: Guide[] = [
  {
    id: 'scout', name: '下見', scene: '調べ始める', desk: 'practice-scout', side: 'right', shot: '論点の地図から、気になるものを選ぶ画面',
    after: 'テーマだけで始め、論点の地図を見てから問いを決める',
    when: '気になるテーマはあるけれど、何を問えばよいか決まらない時',
    steps: [
      { text: '最初の画面にテーマを書き、「下見から始める」を押す' },
      { text: '出てきた論点から、「気になる」ものを選ぶ', at: '.k-care', done: (s) => !!s.doc?.scout?.points?.some((p) => p.picked) },
      { text: 'いちばん知りたいことを書き、「この問いで始める」を押す', at: '.k-form', done: (s) => s.doc?.scout?.on === false },
    ],
    won: '選んだ論点が、小さな問いになりました。',
    note: 'AIがWebを調べるので、1〜3分かかります',
  },
  {
    id: 'checks', name: '確かめること', scene: '答えに近づく', desk: 'practice-desk', side: 'right', shot: '小さな問いの下に、確かめることが並ぶ画面',
    after: '「何が分かれば答えられるか」を先に書き、材料で埋めていく',
    when: '材料は増えたのに、あと何を調べれば答えられるか分からない時',
    steps: [
      { text: '小さな問いの下の「足す」で、何が分かれば答えられるかを書く', here: '「足す」を押して、何が分かれば答えられるかを1つ書き、Enterを押す（例：寝る何時間前なら平気か）', at: '[data-col="practice-q1"] .k-more .btn:not(.k-answer), [data-col="practice-q1"] .k-add', done: (s, d) => checks(s.doc).length > checks(d).length },
      { text: '材料をつかんで、当てはまる行に重ねる', here: '「友人の話」をつかんで、2番の「夕方に飲んでも平気な人はいるか」に重ねる', at: '[data-check="practice-k2"]', from: '[data-card="practice-c2"]', done: (s, d) => checks(s.doc).filter(Boolean).length > checks(d).filter(Boolean).length },
      { text: '「まだ」の行は「資料を探す」で探し、全部済んだら答えを書く' },
    ],
    won: '行に印が付き、残りが見えるようになりました。',
    note: '「AIの案を見る」で、候補を出してもらえます',
  },
  {
    id: 'leads', name: '手がかりの棚', scene: '資料を選ぶ', desk: 'practice-desk', side: 'right', shot: '左の棚で、次に読む1本を選んだ画面',
    after: '挙がったページが左の棚に集まり、次に読む1本を選べる',
    when: 'AIが資料をいくつも挙げて、どれから読むか迷う時',
    steps: [
      { text: '左の「手がかり」を開く', at: '.k-tabs [role=tab]:nth-child(2)', done: (s) => s.rail === 'leads' },
      { text: '1本だけ「次に読む」にする', at: '.k-lead .k-acts', done: (s) => marks(s.doc).some((x) => x.state === 'next') },
      { text: '残りを「後で」か「見送る」に分ける', here: '残りの1本を「後で」か「見送る」にする', at: '.k-group .k-lead .k-acts', done: (s) => marks(s.doc).length > 1 },
    ],
    won: '次に読む1本が、棚の一番上に決まりました。',
    note: '「読む」を押すと、ページを取り込んで開きます',
  },
  {
    id: 'read', name: '読めて写せる材料', scene: '読んで写す', desk: 'practice-desk', side: 'right', shot: '英語の段落と日本語が並び、選んだ段落を切り出す画面',
    after: '画像や写真の文字を選んで写せる。英語は、日本語と並べて切り出せる',
    when: '紙の本やスキャンしたPDFから写したい時、英語の資料を引用したい時',
    steps: [
      { text: '資料を開く。画像の文字は、自動で読み取られる' },
      { text: '英語の時は「日本語を並べる」を押す', at: '.k-pair', done: () => !!document.querySelector('.k-pair[aria-pressed=true]') },
      { text: '写したい段落を押し、置く問いを選ぶ', at: '.k-two:nth-of-type(3), .clipbar', done: (s, d) => translated(s.doc) > translated(d) },
    ],
    won: '日本語と原文が、一緒に材料になりました。',
    note: '画像の文字の読み取りは、Macでだけ動きます。Macの中で行い、外に送りません',
  },
  {
    id: 'pick', name: '材料の候補', scene: '材料を抜き出す', desk: 'practice-desk', side: 'right', shot: '問いに使えそうな所が、原文と訳とページの付いた候補で並ぶ画面',
    after: '今の問いに使えそうな所が、原文のまま1件ずつ並ぶ。選んだものだけが材料になる',
    when: '長い論文や記事のどこを引用すればよいか分からない時',
    steps: [
      { text: '資料を開き、「材料の候補」を押す', at: '.k-pick-btn', done: () => !!document.querySelector('.k-picks') },
      { text: '使うものだけ「材料に置く」を押す', at: '.k-picks li:not(.did) .k-acts .btn', done: (s, d) => translated(s.doc) > translated(d) },
      { text: '「原文で見る」で、前後の文を確かめる', at: '.k-picks .k-acts .btn.text', done: (s) => !!s.reader?.at?.quote },
    ],
    won: '原文に戻れる材料ができました。',
    note: '本物の資料では、AIが読むので30秒から2分ほどかかります。原文は資料の文をそのまま使い、AIには書かせません',
  },
  {
    id: 'next', name: '次の一歩', scene: '止まった時、再開する時', desk: 'practice-desk', side: 'right', shot: '机の上の帯に、次にすることが一つだけ出ている画面',
    after: '机の上に、次にすることがいつも1つ出る。押すとその場所へ進む',
    when: '次に何をすればよいか、手が止まった時',
    steps: [
      { text: '机の上の「次の一歩」のボタンを押す', at: '.k-step .btn.primary', done: (s) => s.rail === 'leads' },
      { text: '進めると、次の一歩も変わる', here: '1本を「次に読む」にする。上の「次の一歩」も変わる', at: '.k-lead .k-acts', done: (s) => marks(s.doc).some((x) => x.state === 'next') },
    ],
    won: '選んだ1本を読むことが、次の一歩になりました。',
    note: '次の一歩は、机の様子だけから決まります。AIは使いません。違うことをしても大丈夫です',
  },
  {
    id: 'back', name: '大きな問いへ返す', scene: '答えをまとめる', desk: 'practice-desk', side: 'left', shot: '小さな答えを見ながら、大きな問いの答えを書く画面',
    after: '小さな答えが変わると知らせが出て、大きな答えと次の問いを見直せる',
    when: '小さな答えは出たのに、最初の問いに答えられた気がしない時',
    steps: [
      { text: '小さな答えを書くと、上の帯が知らせる。「見直す」を押す', here: '上の帯の「見直す」を押す', at: '.k-big .btn.primary', done: (s) => s.panel === 'review' },
      { text: '小さな答えを見ながら、大きな問いの今の答えを書く', at: '.k-review textarea[placeholder^="ここまで"]', done: (s, d) => (s.doc?.big?.answer ?? '') !== (d.big?.answer ?? '') },
      { text: '次に立てる問いがあれば足し、「見直しを終える」を押す', at: '.k-review footer .btn', done: (s) => !!s.doc?.big?.seen },
    ],
    won: '大きな問いの今の答えが、机の上にいつも見えるようになりました。',
    note: '「問いと答えのずれを、AIに見てもらう」を押すと、答えになっているかを確かめられます',
  },
  {
    id: 'chat', name: '会話と頼み方', scene: 'AIと話す', desk: 'practice-desk', side: 'left', shot: '左は会話の履歴、右は頼み方を選ぶ画面',
    after: '話題ごとに会話を分けて、後から探せる。頼み方は、書いた文に合わせて決まる',
    when: '話題が変わった時、前に聞いたことを見返したい時',
    steps: [
      { text: '「履歴」から、前の会話を探して開く', here: '「履歴」を押して、「カフェインの働き」を開く', at: '.t-head .btn, .t-list', done: (s) => talkNow(s) === 'practice-t1' },
      { text: '話題が変わったら「新規」で始める', at: '.t-head .btn:last-child', done: (s) => talkNow(s) === NEW },
      { text: '頼み方は「おまかせ」のままでよい。違う時だけ選び直す', here: '「頼み方」を押して、「弱い所を聞く」に変える。送らなくて大丈夫です', at: '.t-way .btn, .menu', done: (s) => s.mode === 'deep' },
    ],
    won: '話題ごとに会話を分け、頼み方を変えられました。',
    note: 'Webを見るのは「読む資料を探す」と「比べて調べる」だけです。答えるモデルは、頼み方に合わせて変わります',
  },
  {
    id: 'table', name: '表で整理', scene: 'いくつかを比べる', desk: 'practice-table', side: 'right', shot: '鳥を行、小さな問いを列にして、材料を並べた表',
    after: '比べる時は、始める時に「表で整理」を選ぶ。同じ表から、1つずつの記事も、横に比べる記事も作れる',
    when: '野鳥の見分け方や道具選びのように、いくつかを同じ項目で調べる時',
    steps: [
      { text: '最初の画面で「表で整理」を選んで、問いを書く' },
      { text: '材料を、当てはまるマスに置く', here: '未整理の「ツツピー」の材料をつかんで、「シジュウカラ」の「鳴き声」に置く', at: '[data-cell="practice-b2 practice-r1"]', from: '[data-card="practice-e8"]', done: (s) => !s.doc?.columns.inbox.includes('practice-e8') },
      { text: '「組み立てる」で記事の範囲を選び、「章にする」を押す', here: '「組み立てる」へ移り、「メジロ」を選んで「章にする」を押す', at: '.top .tabs button:nth-child(2), .pick', done: (s) => !!s.doc?.plan?.chapters.length || !!s.doc?.slot },
      { text: '「別の記事を作る」で、同じ材料からもう1本作る', here: '「別の記事を作る」を押す。次は「小さな問いを選ぶ」で、鳴き声だけの記事も作れます', at: '.slots > .btn', done: (s) => !!s.doc?.slot },
    ],
    won: '同じ表の材料から、2本目の記事を作り始めました。',
    note: '始めた後でも、題名の横の「…」から、列と表を行き来できます。材料は減りません。表計算の表は、机に貼るだけで入ります',
  },
]
export const guideOf = (id: Feature | null) => GUIDES.find((g) => g.id === id)

/** 練習用の机をはじめの状態に戻して開き、操作の案内を出す。 */
export async function tryOut(id: Feature) {
  const g = guideOf(id)!
  try {
    if (location.hash !== '#guide') history.replaceState(null, '', '#guide')
    await closeInquiry('guide')
    await api.practice()
    set({ coach: id, ...(id === 'chat' && { mode: 'auto' as const }) })
    location.hash = g.desk
  } catch (e) {
    fail(e)
  }
}

/** 練習用の机を、一覧からなくす。次に試す時は、また新しく置かれる。 */
export async function tidyPractice() {
  for (const id of new Set(GUIDES.map((g) => g.desk))) await api.trash(id).catch(() => {})
  toast('練習用の机を片付けました')
}
