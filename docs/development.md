# 直す人へ

画面はReactとVite、サーバーはHonoで、どちらもTypeScript。AIは、ログイン済みのClaude Codeを `claude -p` で呼ぶ。保存は `data/` のJSONファイル。

## 動かす

`npm run dev` を実行する。画面のコードを直すと組み立て直し、サーバーのコードを直すと再起動する。画面はブラウザを再読み込みすると変わる。

自分の机と分けて試す時は、環境変数 `DATA_DIR` に別の保存先を指定する。

## 確かめる

| 命令 | すること |
|---|---|
| `npm run check` | 型を確かめる |
| `npm test` | 机の中身、保存、守りを確かめる |
| `npm run build` の後に `npm run test:ui` | 本物のブラウザで、問いを立ててから書き出す所まで通す。環境変数 `CHROME` に、ChromeかChromiumの実行ファイルの場所を入れておく |
| `node tests/demo.mjs 保存先` | 作り物の問い26件を入れる。既に問いがある保存先には何もしない |

- 画面のテストは、一時の保存先と偽のClaude Codeを使う。自分の机には触れず、AIの利用量も使わない。
- `tests/ui-many.mjs` と `tests/ui-board-many.mjs` は速さも測るので、ほかの通しと同時に動かさない。
- 使い方のページの画像は、画面を変えたら撮り直す。環境変数 `GUIDE_SHOTS` に保存先、`DPR` に `2` を入れて `node tests/ui-guide.mjs` を実行し、続けて `node tests/guide-shots.mjs 保存先` を実行する。

使うモデルは、頼みごとごとに `server/models.ts` の表で決めている。変えたい時は、この表だけを直す。

動きとキー操作の決まりは [interaction.md](interaction.md) にある。

## ファイルの役割

| 場所 | 中身 |
|---|---|
| `src/ChecksView.tsx`、`src/checks.ts` | 確かめること |
| `src/LeadsView.tsx`、`src/leads.ts` | 手がかりの棚 |
| `src/ReadAid.tsx`、`src/reading.ts` | 文字の読み取りと、英語と日本語の並び |
| `src/PicksView.tsx`、`src/passages.ts`、`server/quotes.ts` | 材料の候補 |
| `src/TableView.tsx`、`src/tabledesk.ts` | 表で整理する机と、行、列、マスの計算 |
| `src/SlotBar.tsx`、`src/slots.ts` | 1つの問いから作る、何本かの記事の行き来 |
| `src/BigView.tsx` | 大きな問いの見直し |
| `src/ScoutView.tsx` | 下見 |
| `src/StepBar.tsx`、`src/next.ts` | 次の一歩。机の様子だけから決め、AIは使わない |
| `src/GuideView.tsx`、`src/guide.ts`、`src/Coach.tsx`、`server/practice.ts` | 使い方のページ、練習中の案内、練習用の机 |
| `src/state.ts` | 画面の状態。机を変える操作は `commit` を通すと、取り消し、動き、保存がまとめて付く |
| `src/Home.tsx`、`src/desks.ts` | 問いの一覧、しまった問い、ゴミ箱と、その状態 |
| `src/bin.ts`、`src/BinView.tsx` | 机の中で消したものの控えと、この机のゴミ箱 |
| `src/merge.ts` | 二つのタブで直した時に、両方の文を残す計算 |
| `src/draft.ts` | AIへの書きかけの頼みを残す |
| `src/flip.ts` | 並びが変わる時の動き |
| `src/Board.tsx` | 材料と、その置き場のドラッグ。広げると組み立てるの両方で使う |
| `src/BoardView.tsx`、`src/board.css` | 小さな問いの板、ほかの問いの欄、章の流れ |
| `src/GistView.tsx`、`src/gist.ts` | 分かったことが見える列と、線から考察と根拠の階層を作る計算 |
| `src/canvas.ts`、`src/grab.ts` | 板の見え方と線の描画、マウス、トラックパッド、指の操作 |
| `src/boarddo.ts`、`src/links.ts` | 板の操作と、線、考察、並べ方の計算 |
| `src/Plan.tsx` | 組み立てる画面 |
| `src/ArticleView.tsx`、`src/Blocks.tsx`、`src/Table.tsx`、`src/Figure.tsx` | 記事の画面と、ブロックごとの中身 |
| `src/RecastView.tsx`、`src/recast.ts` | 記事全体を書き直した案、前後の比べ方、記事全体の版、出典の一覧 |
| `server/article.ts`、`server/standin.ts` | 記事の頼みごとの文と返事の確かめ、図の代わりに書かれた文の検出 |
| `src/Rich.tsx`、`src/richdom.ts` | 直接書ける欄。日本語の変換とカーソルを守る |
| `src/article.ts`、`src/writing.ts` | 記事の中身を変える計算と、AIへの頼みごと |
| `src/paste.ts` | 貼り付けた文と表の読み取り |
| `src/safehtml.ts` | AIが書いた図の掃除 |
| `src/figlook.ts` | 図に当てるアプリの色、字体、部品と、隔離の決まり |
| `src/Stage.tsx`、`src/layout.ts` | 左右の欄の幅 |
| `src/keys.ts` | キー操作 |
| `src/model.ts` | 机の中身を変える計算 |
| `src/Articles.tsx`、`src/ReadView.tsx`、`src/shelf.ts` | 記事の一覧と「聞く」、読む表示、その状態 |
| `src/search.ts`、`src/review.ts` | 手元の検索と、見直す理由、並び、つながる記事の計算 |
| `server/digest.ts`、`server/shelf.ts` | 一覧用の要約とファイルの変化、一覧からAIへの頼み方と返事の確かめ方 |
| `src/OutView.tsx`、`src/outdo.ts` | 書き出す画面と、コピー、保存、AIへの頼みごと |
| `src/out.ts`、`src/outform.ts` | 書き出し用の手直しと投稿の計算、先ごとの形（HTML、Markdown、貼り付け用） |
| `src/inspect.ts` | 公開前の点検 |
| `src/shoot.ts`、`src/zip.ts`、`src/xcount.ts` | 図と表と写真の画像、ZIP、Xの文字の数え方 |
| `server/out.ts` | 投稿の案と点検の頼み方と、返事の確かめ方 |
| `src/Chat.tsx`、`src/TalksView.tsx`、`src/talks.ts` | AIと話すペイン、会話の履歴、頼み方と「すぐ頼めること」 |
| `server/ai.ts` | Claude Codeの呼び出し |
| `server/models.ts` | 頼みごとごとの、使うモデルと考える深さ |
| `server/title.ts` | 会話の題名の頼み方 |
| `server/article.ts` | 清書、直し、図の頼み方と、返事の確かめ方 |
| `server/plan.ts` | 筋、結論の案、指摘の頼み方と、返事の確かめ方 |
| `server/assist.ts` | 下見、確かめること、訳などの頼み方と、返事の確かめ方 |
| `server/ocr.ts`、`tools/ocr.swift` | Macの文字認識。`tools/ocr` は初めて使う時に作られる |
| `server/local.ts`、`server/web.ts` | 手元のファイルとWebページの読み取り |
| `scripts/start.mjs`、`scripts/dev.mjs` | `npm start` と `npm run dev` の入口 |
