import { INBOX, type Inquiry, type Part, type Removed } from '../shared/types'
import { citesOf, isEmpty, textOf } from './article'
import { moveCards, moveToChapter, uid } from './model'

/** 机の中で消したもの、外したものを、画面を開き直した後も戻せるように控えておく。 */

type Kept = Removed extends infer R ? (R extends Removed ? Omit<R, 'id' | 'at'> : never) : never

/** 前と後を比べ、なくなったものを控えに足す。どの操作で消しても漏れないよう、変更の入り口で一度だけ呼ぶ。 */
export function track(a: Inquiry, b: Inquiry): Inquiry {
  // 控えそのものが変わる時は、戻す操作なので足さない。
  if (a.removed !== b.removed) return b
  const out: Kept[] = []
  const chapters = b.plan?.chapters ?? []
  if (a.cards !== b.cards) {
    for (const [id, card] of Object.entries(a.cards)) {
      if (b.cards[id] || (!card.text.trim() && !card.imageId)) continue
      const col = Object.keys(a.columns).find((k) => a.columns[k].includes(id)) ?? INBOX
      const links = a.links?.filter((l) => l.a === id || l.b === id)
      out.push({ kind: 'card', card, col, ...(links?.length && { links }), ...(a.boards?.[col]?.pos[id] && { pos: a.boards[col].pos[id] }), chapter: a.plan?.chapters.find((c) => c.cards.includes(id))?.id })
    }
  }
  if (a.resources !== b.resources) for (const resource of a.resources) if (!b.resources.some((x) => x.id === resource.id)) out.push({ kind: 'resource', resource })
  if (a.questions !== b.questions) a.questions.forEach((question, index) => question.text.trim() && !b.questions.some((x) => x.id === question.id) && out.push({ kind: 'question', question, cards: a.columns[question.id] ?? [], index, ...(a.boards?.[question.id] && { board: a.boards[question.id] }) }))
  if (a.plan && a.plan.chapters !== chapters) {
    // 筋を選び直した時は章がすべて入れ替わる。引き継がれなかった結論だけを控える。
    const only = chapters.every((c) => a.plan!.chapters.some((x) => x.id === c.id))
    for (const chapter of a.plan.chapters) {
      if (chapters.some((c) => c.id === chapter.id)) continue
      const said = chapter.conclusion.trim()
      if (said ? !chapters.some((c) => c.conclusion.trim() === said) : only && chapter.title.trim()) out.push({ kind: 'chapter', chapter, index: a.plan.chapters.indexOf(chapter) })
    }
  }
  if (a.article && b.article && a.article.parts !== b.article.parts) {
    // 書き直しや、前の段落とつなげた時は数えない。消しただけの時に限る。
    const was = new Map(a.article.parts.map((p) => [p.id, p]))
    if (b.article.parts.length < was.size && b.article.parts.every((p) => was.get(p.id) === p)) {
      const now = new Set(b.article.parts.map((p) => p.id))
      a.article.parts.forEach((part, i) => {
        if (!now.has(part.id) && !part.draft && !isEmpty(part)) out.push({ kind: 'part', part, after: a.article!.parts[i - 1]?.id })
      })
    }
  }
  if (a.article && !b.article) out.push({ kind: 'article', article: a.article })
  if (!out.length) return b
  const at = new Date().toISOString()
  return { ...b, removed: [...(b.removed ?? []), ...out.map((x) => ({ ...x, id: uid(), at }) as Removed)] }
}

const put = <T,>(list: T[], x: T, at = list.length) => [...list.slice(0, at), x, ...list.slice(at)]

/** 元の場所がまだあればそこへ、なければ未整理や最後へ戻す。 */
export function putBack(d: Inquiry, id: string): Inquiry {
  const x = d.removed?.find((r) => r.id === id)
  if (!x) return d
  let n: Inquiry = { ...d, removed: d.removed!.filter((r) => r.id !== id) }
  if (x.kind === 'card') {
    if (n.cards[x.card.id]) return n
    n = moveCards({ ...n, cards: { ...n.cards, [x.card.id]: x.card } }, [x.card.id], n.columns[x.col] ? x.col : INBOX)
    // 相手も机にある線だけを戻す。相手が後から戻る時は、その控えに同じ線がある。
    const links = x.links?.filter((l) => n.cards[l.a] && n.cards[l.b] && !n.links?.some((y) => y.id === l.id))
    if (links?.length) n = { ...n, links: [...(n.links ?? []), ...links] }
    const board = n.boards?.[x.col]
    if (x.pos && board) n = { ...n, boards: { ...n.boards, [x.col]: { ...board, pos: { ...board.pos, [x.card.id]: x.pos } } } }
    return x.chapter && n.plan?.chapters.some((c) => c.id === x.chapter) ? moveToChapter(n, [x.card.id], x.chapter) : n
  }
  if (x.kind === 'resource') return n.resources.some((r) => r.id === x.resource.id) ? n : { ...n, resources: [...n.resources, x.resource] }
  if (x.kind === 'question') {
    if (n.questions.some((q) => q.id === x.question.id)) return n
    n = { ...n, questions: put(n.questions, x.question, x.index), columns: { ...n.columns, [x.question.id]: [] }, ...(x.board && { boards: { ...n.boards, [x.question.id]: x.board } }) }
    return moveCards(n, x.cards.filter((c) => n.columns[INBOX].includes(c)), x.question.id)
  }
  if (x.kind === 'chapter') {
    const used = new Set(n.plan?.chapters.flatMap((c) => c.cards))
    if (n.plan?.chapters.some((c) => c.id === x.chapter.id)) return n
    return { ...n, plan: { ...n.plan, chapters: put(n.plan?.chapters ?? [], { ...x.chapter, cards: x.chapter.cards.filter((c) => n.cards[c] && !used.has(c)) }, x.index) } }
  }
  if (x.kind === 'article') {
    // 今の記事がある時は、入れ替えて控えに残す。
    const now = n.article ? [{ kind: 'article' as const, article: n.article, id: uid(), at: new Date().toISOString() }] : []
    return { ...n, article: x.article, removed: [...n.removed!, ...now] }
  }
  if (!n.article || n.article.parts.some((p) => p.id === x.part.id)) return n
  const parts = [...n.article.parts]
  const i = x.after ? parts.findIndex((p) => p.id === x.after) + 1 : 0
  parts.splice(x.after && !i ? parts.length : i, 0, x.part)
  return { ...n, article: { ...n.article, parts } }
}

export const REMOVED: Record<Removed['kind'], string> = { card: '材料', resource: '資料', question: '小さな問い', chapter: '章', part: '記事のブロック', article: '記事' }
export function nameOf(x: Removed): string {
  switch (x.kind) {
    case 'card': return x.card.text.trim() || x.card.source?.title || '写真'
    case 'resource': return x.resource.title
    case 'question': return x.question.text
    case 'chapter': return [x.chapter.title || '名前のない章', x.chapter.conclusion].filter(Boolean).join('：')
    case 'article': return x.article.title.trim() || x.article.answer.trim() || '題名のない記事'
    case 'part': return textOf(x.part).trim() || { table: '表', image: '画像', figure: '図' }[x.part.type as 'table'] || 'ブロック'
  }
}

/** この材料を根拠にしている、記事のブロックの数 */
/** 開いていない記事の分も数える。 */
export const citedBy = (d: Inquiry, ids: string[]) => [d.article, ...(d.others ?? []).map((s) => s.article)].flatMap((a) => a?.parts ?? []).filter((p: Part) => !p.draft && citesOf(p).some((c) => ids.includes(c))).length
