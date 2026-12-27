import { useEffect, useMemo, useRef, useState } from 'react'
import type { Inquiry, Summary } from '../shared/types'
import { unwritten } from './article'
import { DEST_NAME, DESTS } from './out'
import { hasSources } from './recast'
import { askWhole } from './RecastView'
import { addAt } from './Blocks'
import { tidy } from './boarddo'
import { look } from './canvas'
import { cardsOn } from './links'
import { api } from './api'
import { useDraft } from './draft'
import { archive, askDelete } from './desks'
import { conclusionKey, isUrl } from './model'
import { talksOf } from './talks'
import {
  askPlan, boarding, get, openBoard, holdToast, importBook, importFiles, importLocal, newChapter, newTalk, setView, showTalk, importText, importUrl, newMemo, newQuestion, openOut, openResource, pickLocal, redo, reveal, set, undo, useS, VIEW_NAME, VIEWS,
} from './state'
import { writeChapters, putSources, showCites } from './writing'
import { composing, Dialog, mac, mod } from './ui'
import { swapRead } from './ReadView'
import { fold } from './search'
import { loadShelf, shelf, useShelf } from './shelf'

const close = () => set({ panel: null })

interface Cmd {
  group: string
  label: string
  hint?: string
  run: () => void
}

export const Palette = ({ doc }: { doc: Inquiry | null }) => (doc ? <DeskPalette doc={doc} /> : <Finder label="問い、記事を探す" all={useOthers()} />)

/** ほかの記事と、ほかの机 */
function useOthers(now?: string): Cmd[] {
  const [others, setOthers] = useState<Summary[]>([])
  const items = useShelf((s) => s.items)
  useEffect(() => {
    void api.list().then(setOthers, () => {})
    if (!shelf().items) void loadShelf(false)
  }, [])
  return useMemo(() => [
    { group: '移る', label: '記事の一覧', run: () => (location.hash = 'articles') },
    { group: '移る', label: '問いの一覧', run: () => (location.hash = '') },
    { group: '移る', label: 'しまった問い', run: () => (location.hash = 'archive') },
    { group: '移る', label: 'ゴミ箱', run: () => (location.hash = 'trash') },
    ...(items ?? []).filter((x) => x.id !== now).map((x) => ({ group: '記事', label: x.title, run: () => (location.hash = `${x.id}/read`) })),
    ...[...others].sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt)).filter((o) => o.id !== now).map((o) => ({ group: o.archivedAt ? 'しまった問い' : now ? 'ほかの問い' : '問い', label: o.title, run: () => (location.hash = o.id) })),
  ], [items, others, now])
}

function DeskPalette({ doc }: { doc: Inquiry }) {
  const view = get().view
  const plan = view === 'plan'
  const board = boarding()
  const rest = unwritten(doc)
  const others = useOthers(doc.id)

  const all = useMemo<Cmd[]>(
    () => [
      ...(view === 'read' ? [{ group: '操作', label: '編集する', hint: 'E', run: swapRead }] : []),
      ...(view === 'article' && doc.article ? [{ group: '操作', label: '読むための表示にする', hint: 'E', run: swapRead }] : []),
      ...(doc.article ? DESTS.map((d, i) => ({ group: '操作', label: `${DEST_NAME[d]}に書き出す`, hint: i ? undefined : 'X', run: () => openOut(d) })) : []),
      ...(view === 'read' || view === 'out' ? [] : view === 'article'
        ? doc.article ? [
            { group: '操作', label: 'ブロックを足す', hint: '/', run: () => { set({ look: null }); addAt(doc.article!.parts.length) } },
            { group: '操作', label: '記事全体をAIと直す', run: () => askWhole() },
            ...(hasSources(doc.article) ? [] : [{ group: '操作', label: '末尾に出典の一覧を足す', run: () => putSources() }]),
            { group: '操作', label: doc.article.hideCites ? '文中に番号を出す' : '文中の番号を隠し、末尾の一覧だけにする', run: () => showCites(!!doc.article!.hideCites) },
          ] : []
        : [{ group: '操作', label: 'メモを書く', hint: 'N', run: () => newMemo() }]),
      ...(rest.length ? [{ group: '操作', label: `${rest.length}章を清書する`, run: () => void writeChapters(rest.map((c) => c.id)) }] : []),
      ...(view === 'article' || view === 'read' || view === 'out' ? [] : [plan
        ? { group: '操作', label: '章を足す', hint: 'Q', run: () => newChapter() }
        : { group: '操作', label: '問いを足す', hint: 'Q', run: () => newQuestion() }]),
      ...VIEWS.filter((v) => v !== view && !(view === 'read' && v === 'article')).map((v) => ({ group: '操作', label: `${VIEW_NAME[v]}に移る`, hint: v === VIEWS[(VIEWS.indexOf(view) + 1) % 3] ? 'S' : '⇧S', run: () => setView(v) })),
      ...(plan
        ? [
            { group: '操作', label: '筋をAIに提案してもらう', run: () => void askPlan('outlines') },
            ...(doc.plan?.chapters.length ? [{ group: '操作', label: '章立てと結論をAIに見てもらう', run: () => void askPlan('notes') }] : []),
          ]
        : []),
      { group: '操作', label: '資料を足す', hint: 'R', run: () => set({ panel: 'add' }) },
      { group: '操作', label: 'AIに聞く', hint: 'A', run: () => { setView('desk'); document.getElementById('ask')?.focus() } },
      { group: '操作', label: 'AIと新しい会話を始める', hint: 'C', run: () => { setView('desk'); newTalk() } },
      ...talksOf(doc).map((t) => ({ group: '会話', label: t.name, run: () => { setView('desk'); showTalk(t.id) } })),
      ...(view === 'read' ? [] : [{ group: '操作', label: '前提を直す', hint: 'P', run: () => { if (board) openBoard(null); requestAnimationFrame(() => dispatchEvent(new Event('edit-premises'))) } }]),
      ...(board ? [
        { group: '操作', label: '章の流れを出す', hint: 'F', run: () => set({ flow: true }) },
        { group: '操作', label: '板をつながりに合わせて整える', run: tidy },
        { group: '操作', label: '板の全体を見る', hint: '⇧1', run: () => look() },
        { group: '操作', label: 'すべての問いに戻る', run: () => openBoard(null) },
      ] : []),
      { group: '操作', label: '大きな問いを見直す', run: () => set({ panel: 'review' }) },
      { group: '操作', label: '手がかりの棚を見る', run: () => { setView('desk'); set({ rail: 'leads', reader: null }) } },
      { group: '操作', label: '使い方を見る', run: () => { location.hash = 'guide' } },
      { group: '操作', label: '取り消す', hint: `${mod}Z`, run: undo },
      { group: '操作', label: 'やり直す', hint: `⇧${mod}Z`, run: redo },
      { group: '操作', label: 'この机のゴミ箱を見る', run: () => set({ panel: 'bin' }) },
      { group: '操作', label: 'この問いをしまう', run: () => void archive([doc.id]) },
      { group: '操作', label: 'この問いを消す…', run: () => void askDelete(doc.id) },
      { group: '操作', label: 'キー操作の一覧', hint: '?', run: () => set({ panel: 'help' }) },
      ...doc.questions.map((x) => ({
        group: '問い', label: x.text,
        run: () => {
          if (board) return openBoard(x.id)
          setView('desk')
          document.querySelector(`[data-col="${x.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
        },
      })),
      ...doc.questions.map((x) => ({ group: '板', label: `「${x.text}」を板で深める`, run: () => openBoard(x.id) })),
      ...(doc.plan?.chapters ?? []).map((x) => ({
        group: '章', label: x.title || '名前のない章',
        run: () => {
          setView('plan', { focus: conclusionKey(x.id), selected: [] })
          reveal(conclusionKey(x.id))
        },
      })),
      ...Object.values(doc.cards).map((c) => ({
        group: '材料', label: c.text || c.source?.title || '写真',
        run: () => {
          if (board) {
            const on = cardsOn(doc, board).includes(c.id) ? board : doc.questions.find((x) => doc.columns[x.id].includes(c.id))?.id
            openBoard(on ?? null)
          }
          if (view === 'article' || view === 'read' || view === 'out') setView('desk')
          set({ focus: c.id, selected: [c.id] })
          requestAnimationFrame(() => reveal(c.id))
        },
      })),
      ...doc.resources.map((r) => ({ group: '資料', label: r.title, run: () => openResource(r.id) })),
      ...others,
    ],
    [doc, others, view],
  )
  return <Finder label="操作、材料、記事を探す" all={all} />
}

function Finder({ all, label }: { all: Cmd[]; label: string }) {
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const words = fold(q).split(/\s+/).filter(Boolean)
  const hits = (words.length ? all.filter((c) => { const f = fold(c.label); return words.every((w) => f.includes(w)) }) : all.filter((c) => c.group !== '材料')).slice(0, 40)
  const at = Math.min(i, Math.max(0, hits.length - 1))
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [at, q])
  const go = (c?: Cmd) => {
    if (!c) return
    close()
    requestAnimationFrame(() => c.run())
  }
  return (
    <Dialog label="探して動かす" close={close} className="palette">
      <input
        autoFocus
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={hits[at] ? `cmd-${at}` : undefined}
        aria-label={label}
        placeholder={label}
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setI(0)
        }}
        onKeyDown={(e) => {
          if (composing(e)) return
          if (e.key === 'ArrowDown') { e.preventDefault(); setI((at + 1) % (hits.length || 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setI((at - 1 + hits.length) % (hits.length || 1)) }
          if (e.key === 'Enter') { e.preventDefault(); go(hits[at]) }
          if (e.key === 'Escape') { e.preventDefault(); close() }
        }}
      />
      <ul id="palette-list" role="listbox" ref={list}>
        {hits.map((c, k) => (
          <li key={k} id={`cmd-${k}`} role="option" aria-selected={k === at} onPointerMove={() => k !== at && setI(k)} onClick={() => go(c)}>
            <span className="group">{k === 0 || hits[k - 1].group !== c.group ? c.group : ''}</span>
            <span className="label">{c.label}</span>
            {c.hint && <kbd>{c.hint}</kbd>}
          </li>
        ))}
        {!hits.length && <li className="hint">見つかりません</li>}
      </ul>
    </Dialog>
  )
}

const KEYS: [string, [string, string][]][] = [
  ['机で', [
    ['↑ ↓ ← →', '材料を移る'],
    ['⌥ + ↑ ↓ ← →', '材料を動かす'],
    ['1 〜 9', 'その番号の問いへ移す'],
    ['0', '未整理へ移す'],
    ['Space', '材料を選ぶ、外す'],
    ['⇧ + ↑ ↓ ← →', '続けて選ぶ'],
    ['Enter', '材料を書き直す'],
    ['W', '考察の元の材料を開く、閉じる'],
    ['T', '事実、見解、メモを切り替える'],
    ['O', '原文を開く'],
    ['⌫', '材料を消す'],
    ['Q', '問いを足す'],
    ['C', 'AIと新しい会話を始める'],
  ]],
  ['問いの板で', [
    ['N', '選んだ材料から考察を書く'],
    ['L', '線でつなぐ。二枚選んでいればすぐつながる'],
    ['ドラッグ', '空いた所から囲んで選ぶ'],
    ['⇧ + クリック', '続けて選ぶ、外す。線も選べる'],
    ['Space + ドラッグ', '板を動かす。二本指のスクロールでも動く'],
    ['⌘ + スクロール', '拡大、縮小する。二本指のつまむ動きでもできる'],
    ['⌥ + ドラッグ', '写しを作って置く。⌘Dでも複製できる'],
    ['⌫', '選んだ材料か線を消す'],
    ['Enter', '材料や、線の一言を書く'],
    ['↑ ↓ ← →', '選んだ材料を動かす。⇧で大きく動かす'],
    ['Tab、⌥ + 矢印', '次の材料、その向きの材料へ移る'],
    ['⌘A', 'すべて選ぶ'],
    ['⇧1、⇧2', '全体を見る、選んだ所を見る'],
    ['⌘+、⌘−、⌘0', '拡大、縮小、100%'],
    ['F', '章の流れを出す、しまう'],
    ['Esc', '選択を外す、つなぐのをやめる'],
  ]],
  ['表で整理する時', [
    ['↑ ↓ ← →', '空いたマスも含めて、1マスずつ移る'],
    ['Home、End', '行の端へ飛ぶ。⌘を足すと表の端へ'],
    ['Enter', '材料を書き直す、空いたマスに書く'],
    ['Tab、⇧Tab', '書いている時、決めて隣のマスへ'],
    ['⌥ + ← → ↑ ↓', '材料を隣のマスへ動かす'],
    ['⌘V', '表計算の表を、行、列、マスに分けて貼る'],
  ]],
  ['資料を読む時', [
    ['J、K', '次の段落、前の段落を選ぶ'],
    ['1 〜 9、0', '選んだ箇所をその問いへ置く'],
    ['⇧ + 1 〜 5', '選んだ箇所を、確かめることの材料にする'],
    ['T', '事実と見解を切り替える'],
    ['A', '選んだ箇所についてAIに聞く'],
    ['Esc', '選択を外す、資料を閉じる'],
  ]],
  ['組み立てる時', [
    ['↑ ↓', '材料と結論の欄を移る'],
    ['⌥ + ↑ ↓', '材料を動かす。結論の欄では章を動かす'],
    ['1 〜 9、0', 'その番号の章へ移す、戻す'],
    ['Enter', '材料や結論を書く'],
    ['Q', '章を足す'],
  ]],
  ['記事で書く時', [
    ['/', '表、画像、図などを足す'],
    ['Enter', '次の段落へ。⇧を足すと改行'],
    ['## と空白', '見出しにする。> は引用、``` はコード'],
    ['⌘B', '選んだ文字を太字にする'],
    ['⌥ + ↑ ↓', 'ブロックを動かす'],
    ['⌘D', 'ブロックを複製する'],
    ['Tab', '表で、次のマスへ'],
    ['Esc', '書くのをやめ、ブロックを選ぶ'],
  ]],
  ['記事でブロックを選んだ時', [
    ['↑ ↓', 'ブロックを移る'],
    ['Enter', '中を書く'],
    ['A', 'AIへの頼みを書く'],
    ['O', '押した番号の原文を開く'],
    ['⌫', 'ブロックを消す'],
    ['Esc の後に A', '記事全体への頼みを書く'],
    ['X', '書き出す'],
  ]],
  ['問いと記事の一覧で', [
    ['↑ ↓ ← →', '項目を移る'],
    ['Enter', '開く。入力欄では、記事に聞く'],
    ['/', '入力欄へ移る'],
    ['S', '問いと記事を切り替える'],
    ['Space', '問いを選ぶ。⇧を足すと続けて選ぶ'],
    ['E', '問いをしまう、一覧に戻す'],
    ['⌫', '問いを消す（消す前に確かめる）'],
    ['Esc', '入力を消して一覧に戻る'],
  ]],
  ['記事を読む時', [
    ['E', '読むと編集を切り替える'],
    ['O', '押した番号の原文を開く'],
    ['X', '書き出す'],
    ['Esc', '根拠を閉じる、一覧に戻る'],
  ]],
  ['書き出す時', [
    ['1 〜 4', 'HTML、Markdown、note、Xを切り替える'],
    ['C', '次にコピーするものへ進む'],
    ['↑ ↓', '投稿を移る'],
    ['⌥ + ↑ ↓', '投稿を動かす'],
    ['⌘Enter', 'カーソルの所で投稿を分ける'],
    ['Esc', '書くのをやめる、記事に戻る'],
  ]],
  ['どこでも', [
    ['S、⇧S', '次の画面、前の画面へ移る'],
    ['N', 'メモを書く'],
    ['R', '資料を足す'],
    ['A', '選んだ材料についてAIに聞く'],
    ['P', '前提を直す'],
    ['⌘V', 'URL、文、画像をそのまま取り込む'],
    ['⌘K', '探して動かす'],
    ['⌘Z、⇧⌘Z', '取り消す、やり直す'],
    ['← →', '境目にいる時、幅を変える'],
  ]],
]

export function Help() {
  return (
    <Dialog label="キー操作の一覧" close={close} className="help">
      <header>
        <h2>キー操作</h2>
        <button type="button" className="btn" autoFocus onClick={close}>閉じる</button>
      </header>
      <div className="help-cols">
        {KEYS.map(([t, rows]) => (
          <section key={t}>
            <h3>{t}</h3>
            <dl>
              {rows.map(([k, d]) => (
                <div key={k + d}>
                  <dt><kbd>{mac ? k : k.replace(/⌘/g, 'Ctrl ').replace(/⌥/g, 'Alt')}</kbd></dt>
                  <dd>{d}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}

export function Add() {
  // 貼り付けた長い文を、閉じただけで失わないようにする。
  const [text, setText, sent] = useDraft(`add:${get().doc!.id}`)
  const file = useRef<HTMLInputElement>(null)
  const book = useRef<HTMLInputElement>(null)
  const t = text.trim()
  const kind = isUrl(t) ? 'url' : /^(~[\\/]|\/|[A-Za-z]:[\\/]|\\\\)[^\n]*$/.test(t) ? 'path' : 'text'
  const go = () => {
    if (!t) return
    sent()
    close()
    if (kind === 'url') void importUrl(t)
    else if (kind === 'path') void importLocal(t)
    else void importText(t.split('\n')[0].slice(0, 40), t)
  }
  return (
    <Dialog label="資料を足す" close={close} className="add">
      <h2>資料を足す</h2>
      <p className="meta">机の上にドロップしても、{mod}Vで貼り付けても取り込めます。</p>
      <textarea
        autoFocus
        className="field"
        rows={4}
        aria-label="URL、文章、ファイルの場所"
        placeholder="URL、文章、ファイルやフォルダの場所のどれでも"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (composing(e)) return
          if (e.key === 'Enter' && (kind !== 'text' || e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            go()
          }
        }}
      />
      <div className="acts">
        <button type="button" className="btn" onClick={() => file.current?.click()}>PDFや写真を選ぶ</button>
        <button type="button" className="btn" onClick={() => book.current?.click()}>本の写真から写す</button>
        {mac && <button type="button" className="btn" onClick={() => { close(); void pickLocal('folder') }}>フォルダを選ぶ</button>}
        <button type="button" className="btn primary" disabled={!t} onClick={go}>{{ url: 'ページを取り込む', path: 'この場所を資料にする', text: '文章を取り込む' }[kind]}</button>
      </div>
      <input ref={book} type="file" accept="image/*,.heic,.heif" multiple hidden aria-label="本の写真" onChange={(e) => { const f = [...(e.target.files ?? [])]; close(); if (f.length) void importBook(f) }} />
      <input ref={file} type="file" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; close(); void importFiles(f) }} />
    </Dialog>
  )
}

export function ToastView() {
  const t = useS((s) => s.toast)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {t && (
        <div key={t.id} className={`toast ${t.tone ?? ''}`} onPointerEnter={() => holdToast(true)} onPointerLeave={() => holdToast(false)} onFocus={() => holdToast(true)} onBlur={() => holdToast(false)}>
          <span>{t.text}</span>
          {t.act && <button type="button" onClick={() => { set({ toast: null }); t.act!.run() }}>{t.act.label}</button>}
          {t.undo && (
            <button type="button" onClick={() => { set({ toast: null }); t.undo!() }}>
              取り消す
            </button>
          )}
        </div>
      )}
    </div>
  )
}
