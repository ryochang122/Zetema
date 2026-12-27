# Zetema

問いを立て、材料を集め、記事にまとめるための、手元で動くWebアプリです。AIには、自分のパソコンに入っているClaude Codeを使います。

*Zetema is a local-first research desk: ask a question, collect sources, and turn them into an article with Claude Code. The interface is in Japanese only.*

![小さな問いごとに材料を並べた、机の画面](src/shots/next.webp)

## できること

- **集める**：Webページ、PDF、写真、文章、手元のファイルを取り込み、必要な所を出典つきで切り出します。AIの返事も、段落ごとに材料にできます。
- **考える**：小さな問いごとに材料を並べ、線でつなぎ、答えを書きます。次に何をすればよいかも、机の上に出ます。
- **比べる**：「表で整理」を選ぶと、比べるものを行、小さな問いを列にした表に材料を並べられます。表計算の表も貼り付けられます。
- **まとめる**：材料を章に並べ、結論を自分で書くと、AIが清書します。どの文も、元の材料をたどれます。同じ材料から、範囲を変えて何本も記事を作れます。
- **持ち出す**：HTML、Markdown、note、Xの形で書き出します。

## 必要なもの

- [Node.js](https://nodejs.org) 20.19以上の20、または22.12以上
- [Claude Code](https://code.claude.com/docs/en/setup)。ターミナルで `claude` を一度開き、ログインしておきます。なくても、AIを使わない機能は動きます
- 新しいブラウザ。動きはChromeで確かめています

| | Mac | Windows、Linux |
|---|---|---|
| 調べる、組み立てる、記事にする、書き出す | ○ | ○ |
| 画像のPDFや写真の文字を読み取る | ○（macOS 13以上） | × |
| iPhoneの写真（HEIC）を取り込む | ○ | × |
| フォルダを選ぶ画面 | ○ | ×（場所を書いて取り込みます） |

作者が日ごろ使っているのはMacです。WindowsとLinuxで動かない所があれば、Issueで教えてください。

## 入れる

```bash
git clone https://github.com/ryochang122/Zetema.git
cd Zetema
npm ci
npm start
```

ブラウザで http://localhost:4780 が開きます。はじめての方は、上の「使い方」から、練習用の机で試せます。

終える時は、ターミナルで control + C を押します。次からは `npm start` だけで開きます。

Macで文字の読み取りを初めて使う時は、読み取る部品をその場で作るので、少し時間がかかります。「xcode-select --install を実行して」と出たら、その通りに実行してからやり直してください。

### 新しくする

```bash
git pull
npm ci
npm start
```

### 設定

環境変数で変えられます。

| 名前 | 中身 | はじめの値 |
|---|---|---|
| `PORT` | 番号 | `4780` |
| `DATA_DIR` | 保存先 | このフォルダの `data` |
| `CLAUDE_BIN` | Claude Codeの場所。見つからない時だけ指定します | 自動で探す |
| `NO_OPEN` | `1` にすると、ブラウザを自動で開かない | なし |

## 書いたものの置き場所

すべて `data/` の中に、ファイルとして残ります。gitには入りません。控えを取る時は、このフォルダを写してください。フォルダごとアプリを消すと、書いたものも消えます。

消した問いは `data/trash/` に移り、一覧の「ゴミ箱」から戻せます。自動では消えません。

## 外に送られるもの

このアプリは、自分のパソコンからだけ開けます。外とつながるのは、次の時だけです。

- **AIに頼んだ時**：頼みに要る問い、前提、材料、開いている資料、会話、記事の文が、Claude Codeを通してAnthropicに送られます。Claude Codeの利用量も使います。
- **AIがWebを調べる時**：「読む資料を探す」「比べて調べる」「下見から始める」の時だけ、Claude Codeが検索し、ページを読みます。
- **URLを取り込む時**：そのページに直接つなぎます。PubMed Centralの論文は、NCBIの公開の窓口から本文を受け取ります。

会話の題名を付ける時は、最初の質問と返事の始めをもう一度送ります。画像の文字の読み取りは、Macの中で行います。

AIには、ファイルを読み書きする道具も、コマンドを実行する道具も渡していません。

## 直す、手伝う

作りと確かめ方は [docs/development.md](docs/development.md) にあります。不具合や提案は、[Issues](https://github.com/ryochang122/Zetema/issues) へどうぞ。

## ライセンス

[MIT](LICENSE)
