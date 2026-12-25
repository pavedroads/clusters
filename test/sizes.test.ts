// sizes.list: does everything fit into the machine?
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { problems, read, taken } from '../check-sizes.ts'

const list = readFileSync(new URL('../sizes.list', import.meta.url), 'utf8')

test('the list fits into the machine', () => {
  assert.deepEqual(problems(read(list)), [])
  assert.equal(read(list).limit, 22528)
})

test('Room for more lines: 1 GB more for the store of lines is refused, and the largest pieces are named', () => {
  const more = read(list.replace(/^(cap platform\s+)(\d+)/m, (_, name, mib) => name + (Number(mib) + 1024)))
  const said = problems(more).join('\n')
  assert.match(said, /may take 25088 MiB\. The machine has 22528, and they share 1536\. Take 1024 MiB away/)
  assert.match(said, /largest pieces: .*OpenSearch, 512 heap in platform \(1170\)/)
})

test('Every place is full to its own limit: the machine is too small for all of them at once, and the list is refused', () => {
  const sizes = read(list), full = [...sizes.caps].map(([place, cap]) => `${place} ${cap - taken(sizes, place)} one more program`).join('\n'), said = problems(read(`${list}\n${full}\n`)).join('\n')
  assert.match(said, /Together the programs need 24064 MiB, and the machine has 22528\. Take 1536 MiB away/)
  assert.doesNotMatch(said, /may take/, 'each place on its own has room enough')
})

test('the scripts read the same: with 1 MiB more, or without the line "shared", nothing is made', t => {
  const home = mkdtempSync(join(tmpdir(), 'fits-')), fits = /^fits\(\).*$/m.exec(readFileSync(new URL('../lib.sh', import.meta.url), 'utf8'))![0]
  t.after(() => rmSync(home, { recursive: true }))
  const says = (text: string) => { writeFileSync(join(home, 'sizes.list'), text); return spawnSync('bash', ['-c', `${fits}\nfits`], { cwd: home, encoding: 'utf8' }) }
  assert.deepEqual([says(list).status, says(list).stdout], [0, ''])
  assert.match(says(list.replace(/^(cap stores\s+)512/m, '$1513')).stdout, /24065 MiB, the machine has 22528, and the places share 1536/)
  assert.equal(says(list.replace(/^shared.*$/m, '')).status, 1)
})

test('a piece that does not fit into its cluster is refused', () => {
  const sizes = read(list + '\nstores 9999 something large\n')
  assert.match(problems(sizes).join('\n'), /"stores" needs \d+ MiB and may take 512/)
  assert.equal(taken(sizes, 'stores') > 9999, true)
})

test('a line that nobody can read is an error', () => assert.throws(() => read('platform lots Prometheus'), /line 1/))

test('the list and the clusters name the same places', () => {
  const of = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
  const places = [...read(list).caps.keys()]
  for (const cluster of ['platform', 'nonprod', 'production']) {
    for (const [, cap] of of(`k3d/${cluster}.yaml`).matchAll(/\$\{?CAP_([A-Z0-9_]+)/g)) assert.ok(places.includes(cap.toLowerCase().replaceAll('_', '-')), `${cluster}: ${cap} is not in sizes.list`)
  }
})
