import { useEffect, useState } from 'react'

/** 書きかけの頼み。画面やブロックを移っても消えず、読み直しても、このタブを閉じるまで残る。 */
const read = (k: string) => {
  try {
    return sessionStorage.getItem(k) ?? ''
  } catch {
    return ''
  }
}
const keep = (k: string, v: string) => {
  try {
    if (v) sessionStorage.setItem(k, v)
    else sessionStorage.removeItem(k)
  } catch {
    // 残せなくても、今の画面では書ける。
  }
}

/** 「止める」を押した時に呼ぶ。待っていた欄に、頼んだ文が戻る。 */
export const stopped = (stop: () => void) => () => {
  dispatchEvent(new Event('ai-stopped'))
  stop()
}

/** errorを渡すと、失敗した時に頼んだ文を欄へ戻す。打ち直さずに、直してもう一度頼める。 */
export function useDraft(id: string, error?: string, busy = false): [string, (v: string | ((was: string) => string)) => void, () => void] {
  const key = `draft:${id}`
  const sent = `sent:${id}`
  const [text, setText] = useState(() => read(key))
  const put = (v: string | ((was: string) => string)) => setText((was) => {
    const now = typeof v === 'string' ? v : v(was)
    keep(key, now)
    return now
  })
  useEffect(() => {
    if (error) put((was) => was || read(sent))
  }, [error])
  useEffect(() => {
    if (!busy) return
    const back = () => put((was) => was || read(sent))
    addEventListener('ai-stopped', back)
    return () => removeEventListener('ai-stopped', back)
  }, [busy])
  /** 送った文を控えて、欄を空にする。 */
  const done = () => {
    keep(sent, text)
    put('')
  }
  return [text, put, done]
}
