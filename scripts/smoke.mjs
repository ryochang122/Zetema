// npm start と同じ入口から起動し、画面と保存が動くかを、一時の保存先で確かめる。
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = process.env.PORT ?? '4798'
const url = `http://localhost:${PORT}`
const dir = mkdtempSync(join(tmpdir(), 'zetema-smoke-'))
const app = spawn(process.execPath, [fileURLToPath(new URL('start.mjs', import.meta.url))], { stdio: 'inherit', env: { ...process.env, PORT, DATA_DIR: dir, NO_OPEN: '1' } })
const ask = (path, init) => fetch(url + path, init).then(async (r) => { if (!r.ok) throw new Error(`${path} ${r.status}`); return r.text() })
let code = 1
try {
  let html = ''
  for (let i = 0; i < 240 && !html && app.exitCode === null; i++) {
    html = await ask('/').catch(() => '')
    if (!html) await new Promise((r) => setTimeout(r, 250))
  }
  if (!html.includes('<title>Zetema</title>')) throw new Error('画面が返りません')
  await ask(/src="([^"]+\.js)"/.exec(html)[1])
  await ask('/api/inquiries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: '試しの問い' }) })
  if (!(await ask('/api/inquiries')).includes('試しの問い')) throw new Error('問いが保存されていません')
  console.log('起動、画面、保存を確かめました')
  code = 0
} catch (e) {
  console.error(e)
}
app.once('exit', () => { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(code) })
// Windowsでは、起動した子までまとめて止める。
if (app.exitCode !== null) process.exit(code)
else if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F'])
else app.kill('SIGTERM')
