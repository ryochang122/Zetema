import type { Inquiry, LeadState } from '../shared/types'
import { refsOf } from './model'

/** 手がかり。AIの返事と下見に出たページを集める。会話から毎回集めるので、残し忘れがない。 */
export interface Lead {
  key: string
  url: string
  title: string
  /** AIがどう紹介したか */
  note: string
  q?: string
  check?: string
  state: 'new' | LeadState
  /** 開けなかった訳 */
  fail?: string
  resourceId?: string
}

/** 同じページを二つに数えないための、URLの形 */
export function keyOf(url: string): string {
  try {
    const u = new URL(url)
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/.test(k)) u.searchParams.delete(k)
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`
  } catch {
    return url
  }
}

const plain = (s: string) => s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '$1').replace(/\*\*|`/g, '').replace(/^\s*(?:[-*・]|\d+\.)\s+/, '').replace(/\s+/g, ' ').trim()

/** リンクのある一文。リンクの中の「。」では切らない。 */
function around(text: string, url: string): string {
  const line = text.split('\n').find((l) => l.includes(`(${url})`)) ?? ''
  const cut = line.replace(/\]\([^)]*\)/g, (x) => x.replace(/[。]/g, '%E3%80%82')).split(/(?<=。)/)
  return plain(cut.find((s) => s.includes(url)) ?? line)
}

/** 題名はすぐ上に出るので、紹介の文の先頭からは外す。 */
const short = (note: string, title: string) => (note.startsWith(title) ? note.slice(title.length).replace(/^\s*(?:には、?|では、?|は、?|が、?|も、?|[：:、])\s*/, '') : note)

export function leadsOf(d: Inquiry): Lead[] {
  const got = new Map<string, Lead>()
  const have = new Map(d.resources.filter((r) => r.url && !isWall(r.title)).map((r) => [keyOf(r.url!), r.id]))
  const turn = new Map<string, number>()
  const live = new Set(d.questions.map((q) => q.id))
  const put = (url: string, title: string, note: string, q?: string, check?: string) => {
    const key = keyOf(url)
    const old = got.get(key)
    const mark = d.leads?.[key]
    const own = mark?.q ?? q ?? old?.q
    got.delete(key)
    got.set(key, {
      key, url, title: /^https?:/.test(title) && old ? old.title : title, note: short(note, title) || old?.note || '',
      ...(own && live.has(own) && { q: own }), check: check ?? old?.check, state: mark?.state ?? 'new', ...(mark?.fail && { fail: mark.fail }),
      ...((have.get(key) ?? have.get(keyOf(url))) && { resourceId: have.get(key) }),
    })
  }
  // 下見の論点から作った問いには、その論点の資料をつなぐ。
  for (const p of d.scout?.points ?? []) for (const l of p.links) put(l.url, l.title, p.text, d.questions.find((q) => q.text === p.text)?.id)
  d.chat.forEach((m, i) => {
    if (m.role !== 'ai' || m.error) return
    // 前の版の会話には問いの記録がない。質問に問いの文がそのまま入っている時だけ、その問いのものにする。
    const asked = d.chat[i - 1]?.role === 'user' ? d.chat[i - 1].text : ''
    const q = m.q ?? d.questions.find((x) => x.text && asked.includes(x.text))?.id
    for (const r of refsOf(m.text) ?? []) put(r.url, r.title, around(m.text, r.url), q, m.check), turn.set(keyOf(r.url), i)
  })
  // 新しい返事のものを上に、同じ返事の中では挙げた順に並べる。
  return [...got.values()].map((l, i) => [l, turn.get(l.key) ?? -1, i] as const).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(([l]) => l)
}

/** まだ扱いを決めていない手がかりの数。qを渡すと、その問いの分だけ数える。 */
export const waitingLeads = (all: Lead[], q?: string) => all.filter((l) => !l.resourceId && l.state !== 'skip' && (!q || l.q === q))

/** 本文の代わりに「機械ではないか確かめています」の画面を取り込んでいた資料。前の版で入ったものも、読めた資料には数えない。 */
export const isWall = (title: string) => /recaptcha|captcha|just a moment|ブラウザを?(?:確認|チェック)して/i.test(title)

/** 手で保存したPDFが、どの手がかりの本文かを、1ページ目に題名があるかで見分ける。題名がそのままない時は、つながない。 */
export function leadFor(d: Inquiry, first: string): Lead | undefined {
  const flat = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const page = flat(first)
  return leadsOf(d)
    .filter((l) => !l.resourceId)
    .map((l) => [l, flat(l.title.replace(/\s*[（(][^（()）]*[)）]\s*$/, ''))] as const)
    .filter(([, t]) => t.length >= (/[a-z]/.test(t) ? 16 : 8) && page.includes(t))
    .sort((a, b) => b[1].length - a[1].length)[0]?.[0]
}
