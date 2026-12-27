// npm run dev の入口。画面の組み立てとサーバーを一緒に動かし、コードが変わったら作り直す。
import { spawn } from 'node:child_process'
import { readdirSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { build } from 'vite'
import { openUrl } from './open.mjs'

const port = Number(process.env.PORT ?? 4780)
const url = `http://localhost:${port}`

const used = await new Promise((done) => {
  const s = connect(port, '127.0.0.1')
  s.on('connect', () => (s.destroy(), done(true)))
  s.on('error', () => done(false))
})
if (used) {
  console.error(`\n  ${port}番はすでに使われています。アプリが起動済みなら ${url} を開いてください。\n  別の番号で動かすなら、環境変数 PORT で指定してください。\n`)
  process.exit(1)
}

let server
let stopping = false
const stop = (code) => {
  if (stopping) return
  stopping = true
  if (!server || server.exitCode !== null || server.signalCode) process.exit(code)
  server.once('exit', () => process.exit(code))
  server.kill('SIGTERM')
}
process.on('SIGINT', () => stop(130))
process.on('SIGTERM', () => stop(143))
process.on('SIGHUP', () => stop(129))

// ブラウザを開くのは最初の1回だけ。サーバーの再起動では開かない。
async function openOnce() {
  if (process.env.NO_OPEN) return
  for (let i = 0; i < 60 && !stopping; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return openUrl(url)
    await new Promise((r) => setTimeout(r, 250))
  }
}

function startServer() {
  // 見張るのは読み込んだコードだけなので、data/ に書き込んでも再起動しない。
  server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'watch', '--clear-screen=false', 'server/main.ts'], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, NO_OPEN: '1' },
  })
  server.on('exit', (code) => stop(code ?? 1))
  void openOnce()
}

// 組み立てに失敗しても、前の画面を消さない。古い部品は、起動して最初に組み立てられた時だけ片付ける。
let made = new Set()
const note = { name: 'note-files', writeBundle: (_, bundle) => { made = new Set(Object.keys(bundle)) } }
const sweep = () => { for (const f of readdirSync('dist/assets')) if (!made.has(`assets/${f}`)) rmSync(`dist/assets/${f}`) }

const watcher = await build({ logLevel: 'warn', plugins: [note], build: { watch: {}, emptyOutDir: false } })
let failed = false
watcher.on('event', (e) => {
  if (e.code === 'START') failed = false
  if (e.code === 'ERROR') {
    failed = true
    console.error(`\n画面を組み立てられませんでした。${server ? '前の画面のまま動いています。' : ''}直すと自動でやり直します。\n${e.error?.message ?? ''}`)
  }
  if (e.code === 'END' && !failed) {
    if (server) console.log('画面を組み立て直しました。ブラウザを再読み込みしてください。')
    else {
      sweep()
      startServer()
    }
  }
})
