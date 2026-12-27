export type Kind = 'fact' | 'view' | 'ai' | 'memo'

export const KINDS: Record<Kind, string> = {
  fact: '事実',
  view: '見解',
  ai: 'AIの回答',
  memo: '自分のメモ',
}

/** 材料の出どころ。quoteは切り出した時の原文で、カードの文を直しても変えない。 */
export interface Source {
  resourceId: string
  title: string
  url?: string
  quote?: string
  page?: number
  block?: number
  file?: string
  line?: number
  /** 画像から読み取った文字。quoteは読み取ったままの文 */
  ocr?: true
}

export interface Card {
  id: string
  kind: Kind
  text: string
  who?: string
  source?: Source
  imageId?: string
  /** AIが根拠として挙げたページ。確かめるまでは出典として扱わない。 */
  refs?: { title: string; url: string }[]
  /** textはAIが訳した日本語。原文は source.quote に残す。 */
  ja?: true
  /** 問いの板で、本人が付けた色 */
  tint?: Tint
  /** 表で整理する時の、当てはまる行のid。2つ以上に当てはまることもある。 */
  rows?: string[]
  createdAt: string
}

/** 線と材料に付けられる色。色の値は画面の側で決める。 */
export const TINTS = { teal: 'ティール', blue: '青', purple: '紫', yellow: '黄土', red: '茶' } as const
export type Tint = keyof typeof TINTS

/** 材料から材料へ引いた線。見た目を決めていない所は、つながりの意味に合わせて画面が決める。 */
export interface Link {
  id: string
  a: string
  b: string
  label?: string
  color?: Tint
  dash?: boolean
  /** 矢印を付ける端。ないものは、行き先だけに付ける。 */
  heads?: 'both' | 'none'
}

/** 小さな問いの板。材料の置き場所と、ほかの問いから出している材料を持つ。 */
export interface Canvas {
  pos: Record<string, { x: number; y: number }>
  guests?: string[]
}

export type ResourceType = 'web' | 'pdf' | 'text' | 'image' | 'file' | 'folder'

export interface Resource {
  id: string
  type: ResourceType
  title: string
  site?: string
  url?: string
  path?: string
  /** 本を撮った写真。題名は本の題名になる。 */
  book?: { page?: number }
  /** ページの中にあった、PDFへのリンク */
  pdfs?: { title: string; url: string }[]
  addedAt: string
}

/** 画像から読み取った一行。位置は、ページの幅と高さを1とした割合。cは確からしさ */
export interface OcrLine { t: string; x: number; y: number; w: number; h: number; c: number }

export interface Question {
  id: string
  text: string
  /** 今の時点での答え。章にする時は、その結論になる。 */
  answer?: string
  /** 調べる前の予想。書くかどうかは自由 */
  guess?: string
  checks?: Check[]
}

/** 確かめること。何が分かれば、この問いに答えられるか */
export interface Check {
  id: string
  text: string
  /** 当てた材料。別の問いへ移した材料は、数えない。 */
  cards: string[]
  /** 探したが、見つからなかった */
  none?: true
}

/** 手がかりの扱い。次に読む、後で読む、見送る */
export type LeadState = 'next' | 'later' | 'skip'
export interface LeadMark { state?: LeadState; q?: string; /** 開けなかった訳 */ fail?: string }

/** 下見。AIが出した論点と資料の地図 */
export interface Point { id: string; text: string; why: string; links: { title: string; url: string }[]; picked?: true }
export interface Scout { on: boolean; points?: Point[]; note?: string }

/** 大きな問いの今の答えと、見直した時の小さな答え */
export interface Big { answer?: string; seen?: Record<string, string> }

export interface Gap { fit: 'ok' | 'shift' | 'short'; why: string; titles: string[]; next: string[] }

/** 資料から選んだ、材料の候補。quoteは資料の文そのもの。 */
export interface Quote { id: string; text: string; quote: string; ja?: true; why: string; kind: 'fact' | 'view'; check?: string; page?: number; block?: number }
/** nextは、長い資料で次に読む所。rangeは、見たページの範囲 */
export interface Picks { list: Quote[]; note?: string; next?: number; range?: [number, number] }

export type AssistAsk = { inquiryId: string; kind: 'checks' | 'gap' | 'map' | 'quotes'; questionId?: string; resourceId?: string; order?: string; from?: number }
export interface AssistAnswer { checks?: string[]; gap?: Gap; points?: Point[]; note?: string; picks?: Picks }

export type Feature = 'checks' | 'leads' | 'read' | 'back' | 'scout' | 'chat' | 'pick' | 'next' | 'table'
/** 使ったことのある機能と、その回数 */
export interface Used { used: Partial<Record<Feature, number>> }

/** AIへの頼み方。答え方、Webを見るか、使うモデルが変わる。 */
export type Mode = 'ask' | 'deep' | 'find' | 'survey' | 'pick'

/** 会話の一つ分。発言はInquiry.chatに一列で持つ。 */
export interface Talk {
  id: string
  /** 本人が付けた名前か、AIが付けた短い題名 */
  title?: string
  q?: string
  at?: string
  /** 消した会話。手がかりはここからも集めるので、発言は残す。 */
  gone?: boolean
}

export interface Message {
  id: string
  role: 'user' | 'ai'
  text: string
  cards?: number
  resource?: string
  error?: boolean
  /** 自分で止めた。失敗ではない */
  stopped?: boolean
  /** 採否を決めた「次に調べる観点」 */
  decided?: Record<string, 'added' | 'skipped' | 'check'>
  /** どの問いと、どの確かめることについての会話か */
  q?: string
  check?: string
  /** 会話のid。ないものは、会話を分ける前の発言 */
  talk?: string
  at?: string
  mode?: Mode
  /** 材料の候補を出した資料 */
  pick?: string
  /** 答えたモデルと、かかった秒数 */
  model?: string
  sec?: number
}

export const INBOX = 'inbox'

export interface Chapter {
  id: string
  title: string
  /** 材料のid。1つの材料は1つの章だけに入る。 */
  cards: string[]
  conclusion: string
  /** この章のもとになった、小さな問い */
  from?: string
}

export interface Plan {
  chapters: Chapter[]
  /** 選んだ筋の候補のid */
  outline?: string
  /** 表から作る時の、記事に使う範囲。ないものは、机の全体から作る。 */
  scope?: Scope
}
/** 記事に使う行か、小さな問い。allは、範囲の外の材料も並べている時 */
export interface Scope { rows?: string[]; qs?: string[]; all?: true }
/** 表で整理する時に比べるもの */
export interface Row { id: string; text: string }
/** 1つの問いから作る記事のうち、いま開いていないもの。最初の記事のidは空の文字 */
export type Piece = { id: string } & Pick<Inquiry, 'plan' | 'article' | 'outs' | 'sent' | 'advice'>

/** 筋の候補 */
export interface Outline {
  id: string
  title: string
  why: string
  chapters: { title: string; cards: string[] }[]
}

/** 結論の案と、根拠にした材料 */
export interface Draft {
  text: string
  cards: string[]
}

export type NoteKind = 'missing' | 'conflict' | 'overreach'

export interface Note {
  id: string
  kind: NoteKind
  chapterId?: string
  text: string
  /** 「調べに戻る」で机に足す小さな問い */
  question: string
  skipped?: boolean
}

export interface Advice {
  outlines?: Outline[]
  /** 頼んだ結果、指摘がなかった時は空 */
  notes?: Note[]
  /** 章のidごとの結論の案 */
  drafts?: Record<string, Draft[]>
  /** 「今の答え」の案 */
  answers?: Draft[]
  /** 章のidごとの、清書し直した案 */
  rewrites?: Record<string, { bodies: Body[]; stamp: Stamp }>
  /** ブロックのidごとの、AIが直した案。図と表を作る途中の案もここに置く。 */
  fixes?: Record<string, Fix>
  /** 作りかけの図のブロックごとの、選んだ材料と形の候補 */
  studio?: Record<string, Studio>
  /** 記事全体を書き直した案。使うまで、記事には触れない。 */
  recast?: Recast
  /** 頼み直す前の、記事全体の案。新しいものが前 */
  recasts?: Recast[]
  /** 書き出す先ごとの、AIに見てもらった点検 */
  looked?: Partial<Record<Dest, Looked>>
}

// 記事 -------------------------------------------------------------------

/** 文の一続き。cだけを持つものは、根拠にした材料の番号を出す所。 */
export interface Run {
  t?: string
  b?: true
  /** リンク先。httpとhttpsとmailtoだけ */
  a?: string
  /** 材料にない、一般的な説明 */
  g?: true
  c?: string[]
}

export type PartType = 'p' | 'h' | 'table' | 'image' | 'figure' | 'code' | 'quote' | 'sources'

/** ブロックの中身。版として残す時も、AIの案を置く時も同じ形を使う。 */
/** 図の見た目。appはアプリに揃える。ownは本人が見た目を指定した図。ないものは、揃える仕組みより前に作った図。 */
export type Look = 'app' | 'own'

export interface Body {
  type: PartType
  /** 見出しの大きさ。2が大、3が小 */
  level?: 2 | 3
  /** 文章、見出し、引用の文。画像と図では説明。出典の一覧では、その題名だけを持ち、中身は使っている材料からいつも作る。 */
  text?: Run[]
  /** 表。1行目が見出し */
  rows?: Run[][][]
  code?: string
  imageId?: string
  /** 図のHTML。AIが書いたものなので、出すたびに掃除してから隔離して見せる。 */
  html?: string
  look?: Look
  /** 文中に番号を置けないブロック（図、コード、画像）の根拠 */
  cards?: string[]
}

export interface Version {
  at: string
  why: string
  body: Body
  /** 直した案が複数のブロックだった時の、2つ目から */
  more?: Body[]
}

export interface Part extends Body {
  id: string
  /** 清書した章。章を清書し直す時に、どこを差し替えるかを決める。 */
  chapterId?: string
  /** AIが清書したままのもの。本人が触ると外れ、清書し直しても黙って差し替えない。 */
  raw?: true
  /** 作りかけの図。記事に入れるまでは、番号にも数えない。 */
  draft?: true
  versions?: Version[]
}

/** 清書した時の章の中身。後から組み立てる側が変わったことに気づくために持つ。 */
export interface Stamp {
  title: string
  conclusion: string
  premises: string
  cards: string
}

export interface Todo {
  id: string
  text: string
  done?: boolean
}

export interface Article {
  title: string
  answer: string
  /** 今の答えを最後に書いた日時 */
  answerAt?: string
  /** 前の答え。新しいものが前 */
  past?: { at: string; text: string }[]
  /** 確かめた日。本人が押した時だけ変える。 */
  checkedAt: string
  /** 確かめた時に出ていた、ファイルの変化の知らせ。同じ変化を二度知らせない。 */
  seen?: string[]
  parts: Part[]
  todos: Todo[]
  from: Record<string, Stamp>
  /** 文中の番号を出さない。根拠のデータはそのまま持っている。 */
  hideCites?: boolean
  /** 記事全体の書き直しを使う前の、記事。新しいものが前 */
  olds?: Edition[]
  /** 使った案のid。取り消した時に、案をもう一度出せるようにする。 */
  applied?: string
  /** 使った案への頼み。後から清書する章の口調をそろえるために使う。 */
  asked?: string[]
}

export interface Edition extends Pick<Article, 'title' | 'answer' | 'parts' | 'hideCites' | 'asked'> {
  at: string
  why: string
}

/** 案の中の一つのブロック。keepは、記事にあるブロックをそのまま置く印。 */
export interface Slot {
  id: string
  keep?: string
  body?: Body
  want?: Want
  off?: true
}

export interface RecastSection {
  key: string
  /** 元にした、記事のまとまり。導入と締めにはない。 */
  from?: string
  heading: string
  brief: string
  /** 結論を書いた一文。元の結論と見比べるために持つ。 */
  conclusion?: string
  /** 頼まれた図を足せなかった時の理由 */
  note?: string
  /** 足す図のねらい */
  figure?: string
  /** まだ書けていない間はない。 */
  slots?: Slot[]
}

export interface Recast {
  id: string
  asked: string[]
  tone: string
  title: string
  answer: string
  note?: string
  /** 末尾に足す、出典の一覧の題名 */
  sources?: string
  hideCites: boolean
  sections: RecastSection[]
  /** 頼んだ時の中身の控え。待つ間に本人が変えたことに気づくために持つ。 */
  base: Record<string, string>
  pick: Record<string, 'new' | 'now'>
  /** 重ねて頼んだ時の、元にした案 */
  was?: string
}

// 書き出し ----------------------------------------------------------------

export type Dest = 'html' | 'md' | 'note' | 'x'

/** 書き出し用だけの手直し。元の記事には触れない。wasは、直した時の元の中身の控え。 */
export interface OutEdit {
  body?: Body
  /** 題名、今の答え、出典の題名 */
  text?: string
  off?: true
  was: string
}
/** Xに続けて投稿する時の、1件 */
export interface Post {
  id: string
  text: string
  /** 付ける画像。「ブロックのid#何枚目か」 */
  images: string[]
  /** もとにしたブロックと、その時の中身の控え */
  from: Record<string, string>
}
export interface Out {
  edits: Record<string, OutEdit>
  /** 点検で「このままでよい」とした所 */
  ok?: string[]
  /** Xの形。ないのは、続ける投稿 */
  form?: 'long'
  posts?: Post[]
}
export type Outs = Partial<Record<Dest, Out>>

/** AIに見てもらった点検の結果 */
export interface Looked {
  at: string
  /** 見てもらった中身の控え */
  sign: string
  finds: { key: string; quote: string; kind: 'private' | 'claim'; why: string }[]
}
export interface OutAsk {
  kind: 'posts' | 'look'
  blocks: { key: string; type: string; text: string }[]
  images?: { key: string; alt: string }[]
}
export interface OutAnswer {
  posts?: { text: string; blocks: string[]; images: string[] }[]
  finds?: Looked['finds']
}

/** AIに見せる記事。案を重ねて直す時は、案の方を見せる。 */
export interface Page {
  title: string
  answer: string
  hideCites?: boolean
  sources?: boolean
  sections: { chapterId?: string; parts: (Body & { id: string })[] }[]
}

export interface RecastPlan {
  title: string
  answer: string
  tone: string
  note: string
  /** 文は変えず、題名、順番、出典の見せ方だけを変える頼み */
  rewrite: boolean
  sources?: string
  hideCites?: boolean
  /** ofは、元のまとまりの番号（0から）。導入と締めにはない。 */
  sections: { of?: number; heading: string; brief: string; figure?: string }[]
}

/** これから作る図の、ねらい。文章とは別に頼む。 */
export interface Want {
  /** autoは、AIに形を選ばせる時 */
  kind: Shape['kind'] | 'auto'
  title: string
  why: string
  cards: string[]
  /** 今ある図を直す時の、元の図 */
  base?: Body
}

export interface FixItem {
  id: string
  body?: Body
  want?: Want
  /** 使わないと決めたもの */
  off?: true
}

export interface Fix {
  /** 一つのブロックのままの案。itemsがある時は使わない。 */
  body: Body
  /** 複数のブロックに分かれる案 */
  items?: FixItem[]
  /** 頼みのうち、できなかったこと */
  note?: string
  /** これまでに頼んだ言葉 */
  asked: string[]
  versions: Version[]
  /** 記事に入れた。取り消した時に、案をもう一度出せるように残しておく。 */
  done?: true
}

export interface Shape {
  kind: 'timeline' | 'table' | 'flow' | 'relation' | 'decision' | 'chart'
  title: string
  why: string
}

export interface Studio {
  cards: string[]
  shapes?: Shape[]
}

export interface ArticleAsk {
  inquiryId: string
  kind: 'chapter' | 'answer' | 'shapes' | 'make' | 'fix' | 'recast' | 'section'
  chapterId?: string
  /** 図の材料 */
  cards?: string[]
  shape?: Omit<Shape, 'kind'> & { kind: Want['kind'] }
  /** 直す相手と、頼みごと。複数に分かれた案を続けて直す時はbodiesに入れる。 */
  body?: Body
  bodies?: Body[]
  order?: string
  /** 記事全体の書き直し */
  page?: Page
  asked?: string[]
  /** 書くまとまり。planの何番目か */
  at?: number
  plan?: RecastPlan
}

export type ArticleAnswer = { bodies?: Body[]; drafts?: Draft[]; shapes?: Shape[]; body?: Body; plan?: RecastPlan; slots?: Omit<Slot, 'id'>[]; items?: Omit<FixItem, 'id'>[]; note?: string; conclusion?: string }

export interface PlanAsk {
  inquiryId: string
  kind: 'outlines' | 'conclusion' | 'notes'
  chapterId?: string
}

export type PlanAnswer = { outlines?: Outline[]; notes?: Note[]; drafts?: Draft[] }

export interface Inquiry {
  id: string
  rev: number
  title: string
  premises: string[]
  questions: Question[]
  /** 問いのid、または未整理(inbox)ごとの、材料の並び順 */
  columns: Record<string, string[]>
  cards: Record<string, Card>
  links?: Link[]
  /** 小さな問いのidごとの板 */
  boards?: Record<string, Canvas>
  resources: Resource[]
  chat: Message[]
  talks?: Talk[]
  /** 組み立てる画面の章立て。まだ組み立てていない問いと、前の版で作った問いにはない。 */
  plan?: Plan
  /** AIが出した案。採否は本人が決めるので、章立てとは分けて持つ。 */
  advice?: Advice
  /** 清書した記事。ブロックのまま持つ。 */
  article?: Article
  /** 書き出す先ごとの手直し。記事とは分けて持つ。 */
  outs?: Outs
  /** コピーや保存を済ませたものの控え。中身が変わると、済んでいないことになる。 */
  sent?: Partial<Record<Dest, string[]>>
  /** 机の中で消したもの、外したもの。後から戻すために残す。新しいものが後。 */
  removed?: Removed[]
  /** 手がかりごとの扱い。手がかりそのものは会話と下見から毎回集める。 */
  leads?: Record<string, LeadMark>
  big?: Big
  scout?: Scout
  /** 材料の並べ方。ないものは、小さな問いごとの列 */
  layout?: 'table'
  /** 表の行。列に戻しても残す。 */
  rows?: Row[]
  /** いま開いている記事のid。最初の記事にはない。plan、article、outs、sent、adviceは、この記事のもの */
  slot?: string
  others?: Piece[]
  createdAt: string
  updatedAt: string
}

/** 保存する画面の版。前の版の画面は付けてこないので、開いたままのタブが新しい中身を上書きするのを断れる。 */
export const CLIENT = 'x-desk'

export type Removed = { id: string; at: string } & (
  | { kind: 'card'; card: Card; col: string; chapter?: string; links?: Link[]; pos?: { x: number; y: number } }
  | { kind: 'resource'; resource: Resource }
  | { kind: 'question'; question: Question; cards: string[]; index?: number; board?: Canvas }
  | { kind: 'chapter'; chapter: Chapter; index?: number }
  | { kind: 'part'; part: Part; after?: string }
  | { kind: 'article'; article: Article }
)

export interface Summary {
  id: string
  title: string
  questions: string[]
  cards: number
  resources: number
  chapters: number
  /** 記事があれば、その題名 */
  article?: string
  updatedAt: string
  /** 次の一歩 */
  next?: string
  /** しまった日時。問いの一覧からは外れるが、記事はそのまま使える。 */
  archivedAt?: string
  /** ゴミ箱に移した日時 */
  trashedAt?: string
}

export interface Block {
  type: 'h' | 'p' | 'li' | 'quote' | 'pre'
  text: string
}

export interface AskBody {
  inquiryId: string
  message: string
  cardIds: string[]
  /** 開いている板の小さな問い */
  questionId?: string
  resourceId?: string
  file?: string
  mode: Mode
  /** どの会話の続きか。新しい会話では、まだ発言がない。 */
  talk?: string
  /** 一番力のあるモデルで、時間をかけて答える */
  strong?: boolean
}

export type AskEvent =
  | { t: 'delta'; text: string }
  | { t: 'status'; text: string }
  | { t: 'done'; text: string; model?: string }
  | { t: 'error'; text: string }

// 記事の一覧と見直し ----------------------------------------------------------

/** 見直す時期。毎年の月か、一度だけの日のどちらかを持つ。 */
export interface Due {
  id: string
  month?: number
  /** 2027-04-01 の形。このパソコンの暦で読む。 */
  date?: string
  text: string
  createdAt: string
}

/** 記事の中身ではないので、記事とは別に持つもの。変えても、記事の更新日と取り消しには影響しない。 */
export interface ShelfEntry {
  /** 本人が「テーマなし」にした時は、空の文字とby:'me' */
  theme?: { name: string; by: 'ai' | 'me' }
  reads?: number
  readAt?: string
  dues?: Due[]
  /** 知らせを止めた理由。日時まで止めるか、neverなら出さない。 */
  snooze?: Record<string, string>
  archivedAt?: string
  trashedAt?: string
}
export type ShelfPatch = Pick<ShelfEntry, 'dues'> & { theme?: ShelfEntry['theme'] | null; snooze?: Record<string, string | null>; archivedAt?: string | null }

export type Thumb = { type: 'image'; part: string; imageId: string } | { type: 'figure'; part: string }

/** 一覧に要る分だけの、記事の要約 */
export interface ShelfItem extends ShelfEntry {
  id: string
  title: string
  answer: string
  checkedAt: string
  updatedAt: string
  /** 今の答えがない記事で、代わりに見せる見出し */
  lead?: string
  thumb?: Thumb
  todos: string[]
  /** 根拠に使った資料。つながる記事を探すために使う。 */
  sources: { key: string; title: string }[]
  /** ローカルのファイルを根拠にしている */
  local?: true
  /** 今もこの通りと確かめた時に、見ていた知らせ */
  seen?: string[]
}

export type SegKind = 'title' | 'answer' | 'h' | 'p' | 'quote' | 'table' | 'code' | 'caption'
/** 検索と「聞く」で扱う、記事の一か所。partは、題名と答えではtitleとanswer。 */
export interface Seg {
  id: string
  part: string
  kind: SegKind
  text: string
  /** 入っている見出し */
  under?: string
}

/** 根拠にしたファイルの、切り出した箇所の変化 */
export interface FileChange {
  key: string
  state: 'changed' | 'gone' | 'unreadable'
  file: string
  card: string
  was: string
  /** 今の、一番近い箇所 */
  now?: string
}

export interface Place { id: string; part: string }
export interface Said { text: string; places: Place[] }
export interface Reply {
  answer: Said[]
  /** 記事どうしで食い違う所 */
  conflicts: { point: string; sides: Said[] }[]
  /** 記事に書かれていなかったこと */
  missing?: string
  /** 新しく調べる時の問い */
  question?: string
}
