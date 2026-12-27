import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app'
import { openUrl } from '../scripts/open.mjs'
import { Store } from './store'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.PORT ?? 4780)
const store = new Store(process.env.DATA_DIR ?? join(root, 'data'))
await store.init()

const app = createApp(store, port)
app.use('*', serveStatic({ root: relative(process.cwd(), join(root, 'dist')) || '.' }))

const url = `http://localhost:${port}`
const openBrowser = () => { if (!process.env.NO_OPEN) openUrl(url) }
const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`\n  ${url} で開いています。終える時は、このウィンドウで control + C を押してください。\n`)
  openBrowser()
})
server.on('error', async (e: NodeJS.ErrnoException) => {
  if (e.code !== 'EADDRINUSE') throw e
  // 同じ番号を、ほかのアプリが使っていることもある。
  const ours = await fetch(url).then((r) => r.text(), () => '').then((t) => t.includes('<title>Zetema</title>'))
  if (ours) {
    console.log('すでに起動しているので、ブラウザで開きます。')
    openBrowser()
  } else console.error(`${port}番は、ほかのアプリが使っています。環境変数 PORT で、別の番号を指定してください。`)
  process.exit(ours ? 0 : 1)
})
