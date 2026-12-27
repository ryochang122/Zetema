/**
 * Xの1件に入る長さ。twitter-textの設定（version 3）に合わせる。
 * 280までで、日本語と絵文字は2、英数字は1、URLは長さによらず23と数える。
 */
export const X_MAX = 280
const URL_WEIGHT = 23
/** 1と数える文字の範囲。ほかは2と数える。 */
const LIGHT: [number, number][] = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]]

const EMOJI = new RegExp('\\p{RGI_Emoji}', 'gv')
/** httpのないアドレスも、Xはリンクにする。よく使う終わりだけを見る。 */
const WORLD = 'com|net|org|info|biz|edu|gov|int|dev|app|blog|shop|site|online|tech|cloud|page|link|news|media|design|tokyo|osaka|xyz|tv|co'
const LAND = 'jp|us|uk|de|fr|cn|kr|tw|io|ai|me|to|ly|gg|eu|ca|au|in|nl|es|it|ch|se|no|fi|br|ru|be|at|dk|pl|md|sh|cc|fm|so|gl|la'
const HOST = `(?:[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?\\.)+`
const PATH = `(?::\\d+)?(?:/(?:[a-z0-9!*';:=+,.$%\\[\\]\\-\\u2013_~@|&()/#]*[a-z0-9=_#/+\\-])?)?(?:\\?[a-z0-9!?*'();:&=+$/%#\\[\\]\\-_.,~|@]*[a-z0-9_&=#/\\-])?`
const LINK = new RegExp(`(?<![a-z0-9@＠$#＃])(?:https?://${HOST}[a-z]{2,}${PATH}|(${HOST})(${WORLD}|${LAND})(?![a-z0-9])(${PATH}))`, 'gi')

export interface Piece { text: string; url: boolean }
/** 文を、リンクになる所とならない所に分ける。 */
export function links(text: string): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const m of text.matchAll(LINK)) {
    // 「example.jp」のような短い国別のアドレスは、後ろに道筋がなければリンクにならない。
    if (m[1] && !m[3] && new RegExp(`^(${LAND})$`, 'i').test(m[2]) && m[1].split('.').length < 3) continue
    if (m.index > at) out.push({ text: text.slice(at, m.index), url: false })
    out.push({ text: m[0], url: true })
    at = m.index + m[0].length
  }
  if (at < text.length) out.push({ text: text.slice(at), url: false })
  return out
}

const weigh = (t: string) => {
  let n = 0
  const rest = t.replace(EMOJI, () => ((n += 2), ''))
  for (const c of rest) n += LIGHT.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b) ? 1 : 2
  return n
}
export const xWeight = (text: string) => links(text.normalize('NFC')).reduce((n, p) => n + (p.url ? URL_WEIGHT : weigh(p.text)), 0)
export const fits = (text: string) => xWeight(text) <= X_MAX
