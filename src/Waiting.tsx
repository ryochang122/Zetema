import { useEffect, useState } from 'react'
import { stopped } from './draft'
import { stopPlanning } from './state'

/** 長くかかっている時だけ、待った秒数を添える。止まっていないことと、待つか止めるかの目安になる。読み上げはしない。 */
export function Elapsed() {
  const [s, setS] = useState(0)
  useEffect(() => {
    const from = Date.now()
    const t = setInterval(() => setS(Math.round((Date.now() - from) / 1000)), 1000)
    return () => clearInterval(t)
  }, [])
  return s < 8 ? null : <span aria-hidden="true">（{s < 60 ? `${s}秒` : `${Math.floor(s / 60)}分${s % 60}秒`}）</span>
}

export function Waiting({ id, text, stop }: { id: string; text: string; stop?: () => void }) {
  return (
    <div className="waiting" role="status">
      <div className="skeleton">{[92, 100, 64].map((w) => <span key={w} style={{ width: `${w}%` }} />)}</div>
      <div className="acts">
        <span className="meta">{text}<Elapsed /></span>
        <button type="button" className="btn small text" onClick={stopped(stop ?? (() => stopPlanning(id)))}>止める</button>
      </div>
    </div>
  )
}
