// sizes.list: does everything fit into the machine?
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { problems, read, taken } from '../check-sizes.ts'

const list = readFileSync(new URL('../sizes.list', import.meta.url), 'utf8')

test('the list fits into the machine', () => {
  assert.deepEqual(problems(read(list)), [])
  assert.equal(read(list).limit, 20480)
})

test('Room for more lines: 1 GB more for the store of lines is refused, and the largest pieces are named', () => {
  const more = read(list.replace(/^(cap platform\s+)(\d+)/m, (_, name, mib) => name + (Number(mib) + 1024)))
  const said = problems(more).join('\n')
  assert.match(said, /21504 MiB, and the machine has 20480/)
  assert.match(said, /largest pieces: .*OpenSearch, 512 heap in platform \(1170\)/)
})

test('a piece that does not fit into its cluster is refused', () => {
  const sizes = read(list + '\nstores 9999 something large\n')
  assert.match(problems(sizes).join('\n'), /"stores" needs \d+ MiB and may take 640/)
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
