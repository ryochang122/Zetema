import { useLayoutEffect, useRef } from 'react'
import type { Inquiry } from '../shared/types'
import { Icon } from './icons'
import { slotName, slotsOf } from './slots'
import { dropArticleSlot, newArticleSlot, openArticle } from './state'
import { isTable } from './tabledesk'
import { MenuButton } from './ui'

/** 同じ材料から作った記事の行き来。2本目を作れる所まで来た時だけ出す。 */
export function SlotBar({ doc }: { doc: Inquiry }) {
  const ref = useRef<HTMLDivElement>(null)
  const all = slotsOf(doc)
  const now = doc.slot ?? ''
  const begun = !!doc.article || !!doc.plan?.chapters.length
  useLayoutEffect(() => { ref.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [now])
  if (all.length < 2 && !(isTable(doc) && begun)) return null
  return (
    <nav className="slots" aria-label="この問いの記事">
      <b>この問いの記事</b>
      <div ref={ref} className="slots-in">
        {all.map((s) => <button key={s.id} type="button" className="chip" aria-current={s.id === now ? 'true' : undefined} title={slotName(doc, s)} onClick={() => openArticle(s.id)}><span>{slotName(doc, s)}</span></button>)}
      </div>
      {begun && <button type="button" className="btn small text" onClick={newArticleSlot}><Icon name="plus" />別の記事を作る</button>}
      {all.length > 1 && <MenuButton label="開いている記事の操作" items={() => [{ label: 'この記事を、章ごと消す', danger: true, run: dropArticleSlot }]} />}
    </nav>
  )
}
