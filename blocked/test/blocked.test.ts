// The program alone, without a cluster. How Kubernetes itself refuses a blocked image is tried in ../../test/blocked.test.ts.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileOf, filesOf } from '../archive.ts'
import { type Lines, read } from '../list.ts'
import { figures, partnersOnMain, type Pod, round, type World } from '../round.ts'

const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64)
const HEAD = '# Images that start nowhere. One digest and one run record on a line:\n# - sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef # R-1093\n'
const pod = (name: string, image: string, more: Partial<Pod['status']> = {}, namespace = 'dp-pavedroads-payouts-production-0a1b2c3d'): Pod => ({ metadata: { namespace, name }, spec: { containers: [{ name: 'main', image }] }, status: { phase: 'Running', ...more } })
/** A cluster with a list, and a main that says `text`. */
const play = async (here: Lines, text: string | Error, pods: Pod[] = []) => {
  const added: Lines[] = []
  const world: World = { main: async () => { if (text instanceof Error) throw text; return text }, here: async () => here, add: async lines => { added.push(lines) }, pods: async () => pods }
  return { look: await round(world), added }
}

test('Daniel blocks an image: the new line comes in, and the old ones stay', async () => {
  const { look, added } = await play({ [A]: 'R-1093' }, `${HEAD}- sha256:${A} # R-1093\n- sha256:${B} # R-1101\n`)
  assert.deepEqual(added, [{ [B]: 'R-1101' }])
  assert.deepEqual(look.lines, { [A]: 'R-1093', [B]: 'R-1101' })
  assert.equal(look.trouble, undefined)
})

test('a list that says the same changes nothing', async () => assert.deepEqual((await play({ [A]: 'R-1093' }, `${HEAD}- sha256:${A} # R-1093\n`)).added, []))
test('a list on main without a line, as on the first day, is no trouble', async () => { const { look, added } = await play({}, HEAD); assert.deepEqual([added, look.trouble], [[], undefined]) })

test('a list that can not be fetched, is empty or broken changes nothing, and is reported', async () => {
  for (const [text, what] of [
    [new Error('fetch failed'), 'not-fetched'], ['', 'not-readable'], ['\n\n', 'not-readable'],
    [`${HEAD}- sha256:${B} # R-1101\n- sha256:0123 # R-1102\n`, 'not-readable'], [`${HEAD}- ${B} # R-1101\n`, 'not-readable'], [`${HEAD}- sha256:${B.toUpperCase()} # R-1101\n`, 'not-readable'],
    [`${HEAD}- sha256:${B}`.slice(0, -9), 'not-readable'], ['<!doctype html><title>502</title>', 'not-readable'], ['404: Not Found', 'not-readable'], [`{"blocked": ["sha256:${B}"]}`, 'not-readable'],
  ] as const) {
    const { look, added } = await play({ [A]: 'R-1093' }, text)
    assert.deepEqual([added, look.lines, look.trouble?.what], [[], { [A]: 'R-1093' }, what], String(text))
    assert.match(figures(look), new RegExp(`pave_blocked_trouble\\{trouble="${what}"\\} 1`))
  }
})

test('a shorter list takes no line away, is reported, and still brings what is new', async () => {
  const { look, added } = await play({ [A]: 'R-1093', [B]: 'R-1101' }, `${HEAD}- sha256:${C} # R-1110\n`)
  assert.deepEqual(added, [{ [C]: 'R-1110' }])
  assert.deepEqual(look.lines, { [A]: 'R-1093', [B]: 'R-1101', [C]: 'R-1110' })
  assert.equal(look.trouble?.what, 'only-here')
  assert.ok([A, B].every(image => look.trouble!.says.includes(`sha256:${image}`)) && !look.trouble!.says.includes(C))
  assert.equal((await play({ [A]: 'R-1093' }, HEAD)).look.trouble?.what, 'only-here', 'also when no line is left on main')
})

test('what runs goes on, and Security hears its name: by the file of the pod, and by what the node really fetched', async () => {
  const list = `${HEAD}- sha256:${A} # R-1093\n`
  const { look } = await play({ [A]: 'R-1093' }, list, [
    pod('payouts-api-6b9f7c5d8-abcde', `store.pavedroads.internal/pavedroads/payouts@sha256:${A}`),
    pod('nats-0', 'docker.io/library/nats:2.15.4-alpine', { containerStatuses: [{ name: 'main', image: 'docker.io/library/nats:2.15.4-alpine', imageID: `docker.io/library/nats@sha256:${A}` }] }, 'data'),
    { ...pod('helper', `s/x@sha256:${B}`), spec: { containers: [{ name: 'main', image: `s/x@sha256:${B}` }], initContainers: [{ name: 'first', image: `s/y@sha256:${A}` }] } },
    pod('ended', `s/x@sha256:${A}`, { phase: 'Succeeded' }), pod('fine', `s/x@sha256:${B}`), pod('no-digest', 's/x:latest'),
  ])
  assert.deepEqual(look.runs.map(run => `${run.namespace}/${run.pod}`), ['dp-pavedroads-payouts-production-0a1b2c3d/payouts-api-6b9f7c5d8-abcde', 'data/nats-0', 'dp-pavedroads-payouts-production-0a1b2c3d/helper'])
  assert.match(figures(look), new RegExp(`pave_blocked_image_runs\\{namespace="data",pod="nats-0",image="sha256:${A}",record="R-1093"\\} 1`))
})

test('an image that is blocked while it runs is named in the same round', async () => {
  const { look } = await play({}, `${HEAD}- sha256:${A} # R-1093\n`, [pod('payouts-api-6b9f7c5d8-abcde', `s/payouts@sha256:${A}`)])
  assert.equal(look.runs.length, 1)
})

test('reads the list as people and Pave write it', () => {
  assert.deepEqual(read(`[]\n${HEAD}- sha256:${A} # R-1093\r\n\n- "sha256:${B}"   # R-1101 and more\n- sha256:${C}\n`), { [A]: 'R-1093', [B]: 'R-1101', [C]: '' })
})

test('Security closes a partner: the cluster closes it too, and an empty folder closes nothing by accident', () => {
  const bank = 'openTo: {payouts: {sends: [amount]}}\n', closed = 'openTo: {}\n', main = (more: Record<string, string>) => new Map(Object.entries({ 'blocked.yaml': HEAD, ...more }))
  const here = { 'bank.yaml': bank, 'card-processor.yaml': bank }
  assert.equal(partnersOnMain(main({ 'partners/bank.yaml': bank, 'partners/card-processor.yaml': bank }), here), undefined, 'the same files: nothing is written')
  assert.deepEqual(partnersOnMain(main({ 'partners/bank.yaml': closed, 'partners/card-processor.yaml': bank }), here), { 'bank.yaml': closed })
  assert.deepEqual(partnersOnMain(main({ 'partners/bank.yaml': bank, 'partners/courier.yaml': bank, 'partners/README.md': 'x', 'partners/old/bank.yaml': closed }), here), { 'courier.yaml': bank, 'card-processor.yaml': null })
  assert.throws(() => partnersOnMain(main({}), here), /no partner file on main, so the partners here stay as they were/)
})

test('the cluster lets it change the partner files, and no other thing there', () => {
  const file = (name: string) => readFileSync(join(import.meta.dirname, '../../programs', name), 'utf8')
  assert.match(file('blocked.yaml'), /ignore: \|\n    \/\*\n    !\/blocked\.yaml\n    !\/partners\/\n/)
  const [role, binding] = file('outward.yaml').split('\n---\n').filter(part => /^kind: Role(Binding)?$/m.test(part))
  assert.match(role!, /\{apiGroups: \[""\], resources: \[configmaps\], resourceNames: \[partners\], verbs: \[get, patch\]\}/)
  assert.equal(role!.match(/apiGroups/g)!.length, 1)
  assert.match(binding!, /\{kind: ServiceAccount, name: blocked, namespace: flux-system\}/)
})

test('finds the one file in an archive, and nothing in one without it', () => {
  const folder = mkdtempSync(join(tmpdir(), 'blocked-'))
  try {
    for (const name of ['other.yaml', 'blocked.yaml']) writeFileSync(join(folder, name), `# ${name}\n${'x'.repeat(700)}\n`)
    assert.match(fileOf(execFileSync('tar', ['-czf', '-', '-C', folder, 'other.yaml', 'blocked.yaml']), 'blocked.yaml')!, /^# blocked\.yaml\nx{700}\n$/)
    assert.equal(fileOf(execFileSync('tar', ['-czf', '-', '-C', folder, 'other.yaml']), 'blocked.yaml'), undefined)
    mkdirSync(join(folder, 'partners')); writeFileSync(join(folder, 'partners/bank.yaml'), 'kind: Partner\n')
    assert.deepEqual([...filesOf(execFileSync('tar', ['-czf', '-', '-C', folder, 'blocked.yaml', 'partners'])).keys()], ['blocked.yaml', 'partners/bank.yaml'])
  } finally { rmSync(folder, { recursive: true }) }
})
