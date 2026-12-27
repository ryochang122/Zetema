/** 図の代わりに書かれた文を見つける。本文に入れず、本物の図を作るために使う。 */

const NAME = '(?:図解|図表|図|グラフ|フロー図|イラスト|挿絵)'
const OPEN = '[【\\[［〔(（<＜「『]'
const CLOSE = '[】\\]］〕)）>＞」』]'
const MARKS = [
  // 【図】【図1：温度の比較】［ここに図］（図を挿入）
  new RegExp(`${OPEN}\\s*(?:ここに|以下に|下に|次に)?\\s*${NAME}\\s*[0-9０-９]*\\s*(?:を(?:入れる|挿入|置く|配置|表示)[^】\\]］〕)）>＞」』]*|が入る|挿入)?\\s*(?:[：:／/、\\s][^】\\]］〕)）>＞」』]*)?${CLOSE}`),
  // 図：〜　図1：〜　図1 〜　（文の頭だけ）
  new RegExp(`(?:^|(?<=[。\\n]))\\s*[*＊#]*${NAME}\\s*(?:[0-9０-９]*\\s*[：:]|[0-9０-９]+[\\s　]+(?=\\S))`),
  // ここに図を入れる
  new RegExp(`(?:^|(?<=[。\\n]))\\s*(?:ここに|以下に)${NAME}(?:を(?:入れ|挿入|置|配置)|が入)[^。]*`),
]
/** 記号で描いた棒や線 */
const DRAWN = /[█▇▆▅▄▃▂▓▒░■□●○]{4,}|[─━═―\-=]{4,}|ー{6,}|[┌┐└┘├┤┬┴┼│┃╔╗╚╝]/

/** 図の代わりの所から文の終わりまでを抜く。figureには、何の図のつもりだったかが入る。 */
export function standIn(text: string): { text: string; figure?: string } {
  let at = Infinity
  let len = 0
  for (const re of MARKS) {
    const m = re.exec(text)
    if (m && m.index < at) [at, len] = [m.index, m[0].length]
  }
  if (at === Infinity) {
    const m = DRAWN.exec(text)
    if (!m) return { text }
    // 絵だけの文は、文ごと図に回す。
    at = text.lastIndexOf('。', m.index) + 1
  }
  const end = text.indexOf('。', at + len)
  const stop = end < 0 ? text.length : end + 1
  const said = text.slice(at, stop)
  const figure = said.replace(new RegExp(`^[\\s*＊#【\\[［〔(（<＜「『]*(?:ここに|以下に|下に|次に)?${NAME}?\\s*[0-9０-９]*(?:を(?:入れる|挿入|置く|配置|表示)(?:する)?|が入る|挿入)?`), '')
    .replace(/[█▇▆▅▄▃▂▓▒░■□●○─━═┌┐└┘├┤┬┴┼│┃╔╗╚╝]+|[―ー\-=]{3,}/g, ' ').replace(/^[\s：:／/、】\]］〕)）>＞」』]+|[\s】\]］〕)）>＞」』。]+$/g, '').replace(/[】\]］〕]/g, ' ').replace(/\s+/g, ' ').trim()
  const rest = standIn(text.slice(stop))
  return { text: (text.slice(0, at) + rest.text).trim(), figure: [figure, rest.figure].filter(Boolean).join('、') }
}
