import type { Inquiry } from '../shared/types'
import { nameOf, putBack, REMOVED } from './bin'
import { commit, get, set, toast, undo } from './state'
import { Dialog } from './ui'

const at = (iso: string) => new Date(iso).toLocaleString('ja-JP', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** この机で消した材料、章、問い、記事のブロックと、外した資料。 */
export function BinView({ doc }: { doc: Inquiry }) {
  const close = () => set({ panel: null })
  const list = [...(doc.removed ?? [])].reverse()
  return (
    <Dialog label="この机のゴミ箱" close={close} className="bin">
      <header>
        <div><h2>この机のゴミ箱</h2><p className="meta">消した材料や章と、外した資料です。自動では消えません。</p></div>
        <button type="button" className="btn" autoFocus onClick={close}>閉じる</button>
      </header>
      {list.length ? (
        <ul>
          {list.map((x) => (
            <li key={x.id}>
              <span className="tag">{REMOVED[x.kind]}</span>
              <span className="what"><span title={nameOf(x)}>{nameOf(x)}</span><span className="meta">{at(x.at)}</span></span>
              <button type="button" className="btn small" aria-label={`「${nameOf(x).slice(0, 30)}」を戻す`} onClick={() => { commit(putBack(get().doc!, x.id)); toast(`${REMOVED[x.kind]}を戻しました`, { undo }) }}>戻す</button>
            </li>
          ))}
        </ul>
      ) : <p className="empty">まだ何も消していません。</p>}
    </Dialog>
  )
}
