// Adds up sizes.list and refuses a list that does not fit.   node check-sizes.ts [FILE]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export type Piece = { place: string, mib: number, what: string }
/** `shared`: how much more the places may take together than the machine has. */
export type Sizes = { limit: number, shared: number, caps: Map<string, number>, pieces: Piece[] }

const sum = (numbers: Iterable<number>): number => [...numbers].reduce((a, b) => a + b, 0)
export const taken = (sizes: Sizes, place?: string): number => sum(sizes.pieces.filter(p => !place || p.place === place).map(p => p.mib))

export function read(text: string): Sizes {
  const sizes: Sizes = { limit: 0, shared: 0, caps: new Map(), pieces: [] }
  for (const [at, raw] of text.split('\n').entries()) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const hit = /^(limit|shared|cap\s+([a-z0-9-]+)|([a-z0-9-]+))\s+(\d+)(?:\s+(.*))?$/.exec(line)
    if (!hit) throw new Error(`sizes.list, line ${at + 1}: write a place, a number and what it is.`)
    const mib = Number(hit[4])
    if (hit[1] === 'limit' || hit[1] === 'shared') sizes[hit[1]] = mib
    else if (hit[2]) sizes.caps.set(hit[2], mib)
    else sizes.pieces.push({ place: hit[3], mib, what: (hit[5] ?? '').split(/\s{2,}/)[0] })
  }
  return sizes
}

export function problems(sizes: Sizes): string[] {
  const found: string[] = []
  const all = sum(sizes.caps.values()), need = taken(sizes), { limit, shared } = sizes
  if (!limit) found.push('There is no line "limit".')
  if (all > limit + shared) found.push(`Together the places may take ${all} MiB. The machine has ${limit}${shared ? `, and they share ${shared}` : ''}. Take ${all - limit - shared} MiB away somewhere.`)
  if (need > limit) found.push(`Together the programs need ${need} MiB, and the machine has ${limit}. Take ${need - limit} MiB away somewhere.`)
  for (const place of new Set(sizes.pieces.map(p => p.place))) {
    const cap = sizes.caps.get(place)
    if (cap === undefined) found.push(`"${place}" has no line "cap ${place}".`)
    else if (taken(sizes, place) > cap) found.push(`"${place}" needs ${taken(sizes, place)} MiB and may take ${cap}.`)
  }
  if (found.length) found.push('The largest pieces: ' + [...sizes.pieces].sort((a, b) => b.mib - a.mib).slice(0, 5).map(p => `${p.what} in ${p.place} (${p.mib})`).join(', ') + '.')
  return found
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sizes = read(readFileSync(process.argv[2] ?? fileURLToPath(new URL('./sizes.list', import.meta.url)), 'utf8'))
  for (const [place, cap] of sizes.caps) console.log(`${place.padEnd(14)}${String(taken(sizes, place)).padStart(6)} of ${String(cap).padStart(5)} MiB`)
  console.log(`${'together'.padEnd(14)}${String(taken(sizes)).padStart(6)} of ${String(sizes.limit).padStart(5)} MiB`)
  const wrong = problems(sizes)
  for (const line of wrong) console.error(line)
  process.exitCode = wrong.length ? 1 : 0
}
