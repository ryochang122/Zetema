import { execFile } from 'node:child_process'
import { open, readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, sep } from 'node:path'
import { ImportError } from './web'

const SKIP = new Set(['node_modules', 'dist', 'build', 'target', 'vendor', '__pycache__'])
const MAX_FILE = 1024 * 1024
const MAX_ENTRIES = 3000

export async function resolveLocal(input: string): Promise<{ path: string; type: 'file' | 'folder'; title: string }> {
  const p = input.trim().replace(/^~(?=$|[\\/])/, homedir())
  let path: string
  try {
    path = await realpath(p)
  } catch {
    throw new ImportError('その場所には何も見つかりませんでした')
  }
  const s = await stat(path)
  return { path, type: s.isDirectory() ? 'folder' : 'file', title: basename(path) }
}

export async function tree(root: string): Promise<{ files: string[]; truncated: boolean }> {
  const files: string[] = []
  const queue = [root]
  while (queue.length && files.length < MAX_ENTRIES) {
    const dir = queue.shift()!
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue
      if (e.isDirectory()) queue.push(join(dir, e.name))
      else if (e.isFile()) files.push(relative(root, join(dir, e.name)))
    }
  }
  return { files: files.slice(0, MAX_ENTRIES).sort(), truncated: files.length >= MAX_ENTRIES }
}

/** 登録したフォルダの外は、リンクをたどっても読ませない。 */
async function inside(root: string, file?: string): Promise<string> {
  const path = await realpath(file ? join(root, file) : root).catch(() => {
    throw new ImportError('ファイルが見つかりません。移動したか、消された可能性があります')
  })
  if (path !== root && !path.startsWith(root + sep)) throw new ImportError('登録したフォルダの外は読めません')
  if (relative(root, path).split(sep).some((s) => s.startsWith('.'))) throw new ImportError('隠しファイルは読みません')
  return path
}

/** 中身を読まずに、書き換わったかどうかの目印だけを取る。見つからない時はundefined */
export async function markLocal(root: string, file?: string): Promise<string | undefined> {
  try {
    await stat(file ? join(root, file) : root)
  } catch {
    return undefined
  }
  const s = await stat(await inside(root, file))
  return `${s.mtimeMs}.${s.size}`
}

/** 読むだけで、書き込みはしない。 */
export async function readLocal(root: string, file?: string): Promise<string> {
  const path = await inside(root, file)
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    if (size > MAX_FILE) throw new ImportError('1MBを超えるファイルは開けません')
    const buf = await handle.readFile()
    if (buf.subarray(0, 8000).includes(0)) throw new ImportError('文字のファイルではないため、開けません')
    return buf.toString('utf8')
  } finally {
    await handle.close()
  }
}

/** macOSの選択画面を出す。取り消した時はnull。 */
export function pick(kind: 'file' | 'folder'): Promise<string | null> {
  if (process.platform !== 'darwin') throw new ImportError('この環境では選択画面を出せません。場所を入力してください')
  const script = `POSIX path of (choose ${kind} with prompt "資料にする${kind === 'folder' ? 'フォルダ' : 'ファイル'}を選んでください")`
  return new Promise((resolve) => {
    execFile('osascript', ['-e', 'activate', '-e', script], (err, out) => resolve(err ? null : out.trim().replace(/(.)\/$/, '$1')))
  })
}
