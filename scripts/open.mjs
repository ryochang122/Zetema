import { execFile } from 'node:child_process'

/** 普段のブラウザで開く。開けない環境では、何もしない。 */
export function openUrl(url) {
  const bin = { darwin: 'open', win32: 'explorer.exe' }[process.platform] ?? 'xdg-open'
  execFile(bin, [url], () => {})
}
