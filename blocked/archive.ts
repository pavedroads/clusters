// One text file out of an archive of Flux (tar and gzip). Nothing is written to a disk.
import { gunzipSync } from 'node:zlib'

export function fileOf(packed: Uint8Array, name: string): string | undefined {
  const all = gunzipSync(packed, { maxOutputLength: 10_000_000 })
  for (let at = 0; at + 512 <= all.length;) {
    const field = (from: number, size: number) => all.toString('utf8', at + from, at + from + size).split('\0')[0]!
    const size = parseInt(field(124, 12).trim() || '0', 8), here = field(0, 100).replace(/^\.\//, '')
    if (!here) return undefined
    if (here === name && field(156, 1) === '0') return all.toString('utf8', at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
  }
  return undefined
}
