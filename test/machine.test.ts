// machine/: the two virtual machines and the walls around them, as far as a file can show it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { read } from '../check-sizes.ts'
import { text } from './files.ts'
import { parse } from 'yaml'

const compose = parse(text('machine/compose.yaml'), { merge: true }) as { services: Record<string, any> }

test('the machine of the clusters has the memory that sizes.list shares out', () => {
  assert.equal(Number(compose.services.clusters.environment.MEMORY), read(text('sizes.list')).limit)
})

test('One door, on the computer itself: no port is open to another computer', () => {
  const ports = Object.values(compose.services).flatMap(one => one.ports ?? []) as string[]
  assert.ok(ports.length > 0)
  for (const port of ports) assert.match(port, /^(127\.0\.0\.1|\[::1\]):/)
})

test('no container of ours has more rights than it needs, or sees a file of the computer that it could change', () => {
  for (const [name, one] of Object.entries(compose.services)) {
    assert.notEqual(one.privileged, true, name)
    assert.deepEqual(one.cap_drop, ['ALL'], name)
    assert.equal(one.read_only, true, name)
    assert.ok((one.security_opt ?? []).includes('no-new-privileges:true'), name)
    for (const volume of (one.volumes ?? []) as string[]) if (/^[./~$]/.test(volume)) assert.match(volume, /:ro$/, `${name}: ${volume}`)
  }
})

test('"machine up" a second time starts nothing again: no two containers build an image of the same name', () => {
  // Compose writes the name of the container into the image. On 25 December 2026 three containers built one name, and each "machine up" was a restart of both machines, by chance.
  const names = Object.entries(compose.services).filter(([, one]) => one.build).map(([name, one]) => one.image ?? `pavedroads-${name}`) as string[]
  assert.ok(names.length > 1)
  assert.deepEqual(names, [...new Set(names)])
})

test('both looks at the door know its own refusal from an answer behind it, and ask as a browser does', () => {
  const refusal = /return status 421 content-type text\/plain string "([^"]+)"/.exec(text('machine/door.cfg'))![1]
  for (const file of ['machine/check', 'machine/check-inside']) {
    const asks = text(file).split('\n').find(line => line.startsWith('asks()'))!
    assert.ok(asks.includes(`"${refusal}"*`), `${file} waits for the words of the door`)
    assert.ok(asks.includes('.pavedroads.localhost:7080"'), `${file} names the port, as every browser does`)
    assert.doesNotMatch(text(file), /== 421|\|421\)/, `${file}: a page behind the door says 421 too`)
  }
})
