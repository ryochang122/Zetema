// npm start の入口。画面がまだないか古い時だけ組み立ててから、アプリを起動する。
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const stop = (text) => {
  console.error(`\n${text}\n`)
  process.exit(1)
}
const [major, minor] = process.versions.node.split('.').map(Number)
if (!(major > 22 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19))) stop(`Node.jsが古いため動きません（今は${process.versions.node}）。20.19以上の20、または22.12以上に更新してください。`)
if (!existsSync('node_modules/tsx') || !existsSync('node_modules/vite')) stop('必要な部品が入っていません。先に npm ci を実行してください。')

const newest = (path) => {
  const s = statSync(path)
  return s.isDirectory() ? Math.max(s.mtimeMs, ...readdirSync(path).map((x) => newest(join(path, x)))) : s.mtimeMs
}
const made = existsSync('dist/index.html') ? statSync('dist/index.html').mtimeMs : 0
if (['src', 'shared', 'index.html', 'vite.config.ts', 'package-lock.json'].some((x) => newest(x) > made)) {
  console.log('画面を組み立てています。初回と、更新した後だけ時間がかかります。')
  const { build } = await import('vite')
  await build({ logLevel: 'error' })
}
const server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/main.ts'], { stdio: 'inherit' })
// control + C は子にも届く。子が片付けて終わるのを待つ。
for (const s of ['SIGINT', 'SIGHUP']) process.on(s, () => {})
process.on('SIGTERM', () => server.kill('SIGTERM'))
server.on('exit', (code) => process.exit(code ?? 0))
