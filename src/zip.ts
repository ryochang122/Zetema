/** 圧縮しないZIP。画像はもともと縮めてあるので、まとめるだけにして、部品を増やさない。 */
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff
  for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
export function zip(files: { name: string; data: Uint8Array }[], now = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder()
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const head = (sig: number, central: boolean, name: Uint8Array, data: Uint8Array, crc: number, at: number) => {
    const b = new Uint8Array((central ? 46 : 30) + name.length)
    const v = new DataView(b.buffer)
    let o = 0
    const u16 = (x: number) => (v.setUint16(o, x, true), (o += 2))
    const u32 = (x: number) => (v.setUint32(o, x, true), (o += 4))
    u32(sig)
    if (central) u16(20)
    // 0x0800は、名前がUTF-8だと示す印
    u16(20), u16(0x0800), u16(0), u16(time), u16(day), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0)
    if (central) u16(0), u16(0), u16(0), u32(0), u32(at)
    b.set(name, o)
    return b
  }
  const body: Uint8Array[] = []
  const list: Uint8Array[] = []
  let at = 0
  for (const f of files) {
    const name = enc.encode(f.name.normalize('NFC'))
    const crc = crc32(f.data)
    const h = head(0x04034b50, false, name, f.data, crc, 0)
    list.push(head(0x02014b50, true, name, f.data, crc, at))
    body.push(h, f.data)
    at += h.length + f.data.length
  }
  const size = list.reduce((n, x) => n + x.length, 0)
  const end = new Uint8Array(22)
  const v = new DataView(end.buffer)
  v.setUint32(0, 0x06054b50, true)
  v.setUint16(8, files.length, true)
  v.setUint16(10, files.length, true)
  v.setUint32(12, size, true)
  v.setUint32(16, at, true)
  const all = [...body, ...list, end]
  const out = new Uint8Array(all.reduce((n, x) => n + x.length, 0))
  let o = 0
  for (const x of all) out.set(x, o), (o += x.length)
  return out
}
