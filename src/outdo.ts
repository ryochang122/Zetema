/** 書き出しの操作。コピー、保存、AIへの頼みごと。元の記事には書き込まない。 */
import { useEffect, useState } from 'react'
import type { Body, Dest, Inquiry, Post } from '../shared/types'
import { api } from './api'
import { day } from './ArticleView'
import { marker, toHtml, toMarkdown, toPaste, type Shot } from './outform'
import { altOf, cutPosts, DEST_NAME, fileName, outgoing, outOf, pictured, setPosts, signOf, signOut, viewOf, type View } from './out'
import { uid } from './model'
import { stamp } from './recast'
import { clothes, dataUrl, inlined, shoot, type Pic } from './shoot'
import { commit, fail, get, request, set, setAdvice, toast, undo } from './state'
import { zip } from './zip'

// 画像 -------------------------------------------------------------------

export type Pics = Map<string, Pic[] | string>
const bodies = (v: View) => (v.dest === 'html' ? [] : v.live.filter((b) => pictured(v.dest, b.body)))
/** その先で画像にするものを、順に作る。できた分から見せる。 */
export function usePics(v: View): { pics: Pics; making: number } {
  const list = bodies(v)
  const sign = list.map((b) => `${b.key}:${stamp(JSON.stringify([b.body.html, b.body.rows, b.body.code, b.body.imageId, b.body.look]))}`).join()
  const [got, setGot] = useState<{ sign: string; pics: Pics }>({ sign: '', pics: new Map() })
  useEffect(() => {
    let live = true
    void (async () => {
      const pics: Pics = new Map()
      for (const b of list) {
        try {
          pics.set(b.key, await shoot(b.body))
        } catch (e) {
          pics.set(b.key, e instanceof Error && e.name === 'Error' ? e.message || '画像にできませんでした' : '画像にできませんでした')
        }
        if (!live) return
        setGot({ sign, pics: new Map(pics) })
      }
      if (!list.length) setGot({ sign, pics })
    })()
    return () => void (live = false)
  }, [sign])
  return { pics: got.pics, making: got.sign === sign ? list.filter((b) => !got.pics.has(b.key)).length : list.length }
}

export interface Shown extends Shot { at: number; pic: Pic; id: string; body: Body }
/** 番号の付いた画像。番号は、本文の印と画面とファイルの名前で同じになる。 */
export function shotsOf(v: View, pics: Pics): Shown[] {
  let n = 0
  return v.live.filter((b) => pictured(v.dest, b.body)).flatMap((b) => {
    const got = pics.get(b.key)
    if (!Array.isArray(got)) return []
    return got.map((pic, i): Shown => {
      n++
      const ext = pic.blob.type === 'image/jpeg' ? 'jpg' : 'png'
      const name = v.dest === 'md' ? `images/${String(n).padStart(2, '0')}.${ext}` : `画像${n}.${ext}`
      return { key: b.key, id: `${b.key}#${i}`, at: n, pic, name, body: b.body, alt: `${altOf(b.body)}${got.length > 1 ? `（${i + 1}/${got.length}）` : ''}` }
    })
  })
}

// 済んだ印 ----------------------------------------------------------------

export const isSent = (d: Inquiry, dest: Dest, id: string) => !!d.sent?.[dest]?.includes(id)
function markSent(dest: Dest, id: string) {
  const d = get().doc!
  if (isSent(d, dest, id)) return
  // 済んだ印は本人の文ではないので、取り消しの対象にしない。
  setAdvice({}, { sent: { ...d.sent, [dest]: [...(d.sent?.[dest] ?? []), id].slice(-300) } })
}
export function clearSent(dest: Dest) {
  const { [dest]: _, ...sent } = get().doc!.sent ?? {}
  setAdvice({}, { sent })
}

// コピー -----------------------------------------------------------------

export async function copy(what: { text?: string; html?: string; image?: Blob }, said: string, dest?: Dest, id?: string) {
  const item: Record<string, Blob | Promise<Blob>> = {}
  if (what.html !== undefined) item['text/html'] = new Blob([what.html], { type: 'text/html' })
  if (what.text !== undefined) item['text/plain'] = new Blob([what.text], { type: 'text/plain' })
  if (what.image) item['image/png'] = what.image.type === 'image/png' ? what.image : asPng(what.image)
  try {
    await navigator.clipboard.write([new ClipboardItem(item)])
    if (dest && id) markSent(dest, id)
    toast(said)
    return true
  } catch {
    toast('コピーできませんでした。この画面を前に出して、もう一度押してください', { tone: 'error' })
    return false
  }
}
/** コピーできる画像はPNGだけなので、写真も直す。 */
async function asPng(b: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(b)
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = bmp.height
  c.getContext('2d')!.drawImage(bmp, 0, 0)
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error('画像にできませんでした'))), 'image/png'))
}

// 順番 -------------------------------------------------------------------

export interface Task { id: string; name: string; group: 'title' | 'body' | 'image' | 'post'; run: () => Promise<unknown>; post?: string; shot?: string }
/** 上から順に貼るもの。中身が変わると、済んだ印は外れる。 */
export function tasksOf(d: Inquiry, v: View, shots: Shown[]): Task[] {
  const out = outOf(d, v.dest)
  const image = (s: Shown, where: string, post?: string): Task => ({
    id: `img:${post ?? ''}${s.id}:${stamp(JSON.stringify(s.body))}`, name: `画像${s.at}`, group: 'image', post, shot: s.id, run: () => copy({ image: s.pic.blob }, where, v.dest, `img:${post ?? ''}${s.id}:${stamp(JSON.stringify(s.body))}`),
  })
  if (v.dest === 'x' && out.form !== 'long') {
    return (out.posts ?? []).flatMap((p, i) => {
      const id = `post:${p.id}:${stamp(p.text)}`
      const mine = p.images.flatMap((x) => shots.find((s) => s.id === x) ?? [])
      return [
        ...(p.text.trim() ? [{ id, name: `${i + 1}件目の文`, group: 'post' as const, post: p.id, run: () => copy({ text: p.text }, `${i + 1}件目の文をコピーしました。${mine.length ? '貼ったら、次は画像です' : 'Xの投稿欄に貼ります'}`, 'x', id) }] : []),
        ...mine.map((s) => ({ ...image(s, `${i + 1}件目の画像をコピーしました。同じ投稿欄に貼ります`, p.id), name: `${i + 1}件目の画像${mine.length > 1 ? `（${mine.indexOf(s) + 1}/${mine.length}）` : ''}` })),
      ]
    })
  }
  const paste = toPaste(v, shots)
  const [title, body] = [`title:${stamp(v.title.text)}`, `body:${stamp(paste.html)}`]
  return [
    { id: title, name: '題名', group: 'title', run: () => copy({ text: v.title.text }, `題名をコピーしました。${DEST_NAME[v.dest]}の題名の欄に貼ります`, v.dest, title) },
    { id: body, name: '本文', group: 'body', run: () => copy(paste, `本文をコピーしました。${DEST_NAME[v.dest]}の本文に貼ります${shots.length ? '。次は画像です' : ''}`, v.dest, body) },
    ...shots.map((s) => image(s, `画像${s.at}をコピーしました。本文の${marker(s.at)}の所に貼り、印を消します`)),
  ]
}

// 保存 -------------------------------------------------------------------

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
const size = (n: number) => (n > 1e6 ? `${(n / 1e6).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1000))}KB`)
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
/** 作っている間に別の机へ移っても、頼んだ記事のまま保存する。 */
async function making(job: () => Promise<void>) {
  if (get().busy.includes('out')) return
  set({ busy: [...get().busy, 'out'] })
  try {
    await job()
  } catch (e) {
    fail(e instanceof DOMException ? new Error('書き出せませんでした。もう一度試してください') : e)
  } finally {
    set({ busy: get().busy.filter((x) => x !== 'out') })
  }
}

export async function buildHtml(d: Inquiry, v: View): Promise<string> {
  const inside = new Map<string, { html?: string; img?: string }>()
  for (const { key, body } of v.live) {
    if (body.type === 'figure') inside.set(key, { html: await inlined(body.html ?? '', body.look) })
    if (body.type === 'image') inside.set(key, { img: await dataUrl((await shoot(body))[0].blob) })
  }
  const bare = toHtml(v, { vars: '', faces: '', inside }, day(d.article!.checkedAt))
  const wear = await clothes(new DOMParser().parseFromString(bare, 'text/html').documentElement.textContent + [...inside.values()].map((x) => x.html?.replace(/<[^>]*>/g, '') ?? '').join(''))
  return toHtml(v, { ...wear, inside }, day(d.article!.checkedAt))
}
export const saveHtml = (d: Inquiry, v: View) => making(async () => {
  const blob = new Blob([await buildHtml(d, v)], { type: 'text/html' })
  const name = `${fileName(v.title.text)}.html`
  download(blob, name)
  toast(`「${name}」（${size(blob.size)}）を、ブラウザのダウンロード先に保存しました`)
})
export const saveMarkdown = (v: View, shots: Shown[]) => making(async () => {
  const name = fileName(v.title.text)
  const md = toMarkdown(v, shots)
  if (!shots.length) {
    download(new Blob([md], { type: 'text/markdown' }), `${name}.md`)
    return toast(`「${name}.md」を、ブラウザのダウンロード先に保存しました`)
  }
  const files = [{ name: `${name}/${name}.md`, data: new TextEncoder().encode(md) }]
  for (const s of shots) files.push({ name: `${name}/${s.name}`, data: await bytes(s.pic.blob) })
  download(new Blob([zip(files)], { type: 'application/zip' }), `${name}.zip`)
  toast(`「${name}.zip」を保存しました。開くと、文章と画像${shots.length}枚が1つのフォルダに入っています`)
})
export const saveImages = (v: View, shots: Shown[]) => making(async () => {
  const name = `${fileName(v.title.text)} 画像`
  const files = []
  for (const s of shots) files.push({ name: `${name}/${s.name}`, data: await bytes(s.pic.blob) })
  download(new Blob([zip(files)], { type: 'application/zip' }), `${name}.zip`)
  toast(`画像${shots.length}枚を「${name}.zip」にまとめて保存しました`)
})

// AI ---------------------------------------------------------------------

export const LOOKING = 'out:look'
export const CUTTING = 'out:posts'
/** 本人が押した時だけ、今の書き出し用の文を読んでもらう。 */
export function askLook(dest: Dest) {
  const v = viewOf(get().doc!, dest)
  const sign = signOut(get().doc!, v)
  void request(LOOKING, (signal) => api.out({ kind: 'look', blocks: outgoing(get().doc!, v) }, signal), (got) => {
    setAdvice({ looked: { ...get().doc!.advice?.looked, [dest]: { at: new Date().toISOString(), sign, finds: got.finds ?? [] } } })
  })
}

const replacePosts = (posts: Post[], said: string) => {
  const had = !!outOf(get().doc!, 'x').posts
  commit(setPosts(get().doc!, posts))
  toast(had ? `${said}。前の分け方には取り消しで戻れます` : said, had ? { undo } : {})
}
export function cutByHand(pics: Pics) {
  const d = get().doc!
  const posts = cutPosts(d, viewOf(d, 'x'), (key) => { const got = pics.get(key); return Array.isArray(got) ? got.length : 0 })
  replacePosts(posts, `段落から${posts.length}件に分けました`)
}
export function askPosts(pics: Pics) {
  const d = get().doc!
  const v = viewOf(d, 'x')
  const base = Object.fromEntries(outgoing(setPosts(d, undefined), v).map((b) => [b.key, signOf(d, b.key)]))
  void request(CUTTING, (signal) => api.out({
    kind: 'posts', blocks: outgoing(setPosts(d, undefined), v).filter((b) => b.type !== 'src'),
    images: v.live.filter((b) => Array.isArray(pics.get(b.key))).map((b) => ({ key: b.key, alt: altOf(b.body) })),
  }, signal), (got) => {
    const now = get().doc!
    const tail = cutPosts(now, viewOf(now, 'x')).filter((p) => 'sources' in p.from)
    const posts = (got.posts ?? []).map((p): Post => ({
      id: uid(), text: p.text, from: Object.fromEntries(p.blocks.map((k) => [k, base[k] ?? ''])),
      images: p.images.flatMap((k) => { const list = pics.get(k); return Array.isArray(list) ? list.map((_, i) => `${k}#${i}`) : [] }).slice(0, 4),
    }))
    replacePosts([...posts, ...tail], `AIの案で${posts.length + tail.length}件に分けました`)
  })
}
